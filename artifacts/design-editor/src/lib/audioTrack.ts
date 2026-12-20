/**
 * The project's optional audio track (Animation Phase 4A): one module-level
 * store, read by the Timeline UI, the preview voice, the Video export and the
 * page manager's save / load hooks.
 *
 * The store never touches the canvas. The encoded file is kept as the data URL
 * it is saved with, so saving never re-encodes anything; the decoded
 * `AudioBuffer` and the waveform peaks are derived from it for playback.
 */
import {
  AUDIO_MAX_BYTES,
  audioMimeFor,
  clampOffset,
  clampVolume,
  dataUrlToBytes,
  isSupportedAudioFile,
  type StoredAudio,
} from '@/lib/audioStored';
import { getAudioContext } from '@/lib/audioContext';

export type AudioStatus = 'decoding' | 'ready' | 'error';

export interface AudioTrack {
  name: string;
  mime: string;
  /** 0 – 1 */
  volume: number;
  /** Seconds; audio position = timeline time + startOffset. */
  startOffset: number;
  muted: boolean;
  duration: number;
  /** The encoded file, as saved. */
  dataUrl: string;
  buffer: AudioBuffer | null;
  /** 0 – 1 amplitude envelope for the waveform preview. */
  peaks: Float32Array | null;
  status: AudioStatus;
}

type Listener = () => void;

/** ~80 envelope points per second keeps a 3 s timeline window crisp without a big array. */
const PEAKS_PER_SECOND = 80;

/** Reduces the decoded audio to a small envelope the Timeline can paint cheaply. */
export function computePeaks(
  buffer: AudioBuffer,
  buckets = Math.min(40_000, Math.max(600, Math.ceil(buffer.duration * PEAKS_PER_SECOND))),
): Float32Array {
  const peaks = new Float32Array(buckets);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
  const per = buffer.length / buckets;
  const stride = Math.max(1, Math.floor(per / 48));
  let top = 0;
  for (let b = 0; b < buckets; b += 1) {
    const from = Math.floor(b * per);
    const to = Math.min(buffer.length, Math.floor((b + 1) * per));
    let max = 0;
    for (const data of channels) {
      for (let i = from; i < to; i += stride) {
        const v = Math.abs(data[i]);
        if (v > max) max = v;
      }
    }
    peaks[b] = max;
    if (max > top) top = max;
  }
  // Quiet recordings still get a readable shape.
  if (top > 0 && top < 0.9) for (let b = 0; b < buckets; b += 1) peaks[b] = Math.min(1, peaks[b] / top * 0.95);
  return peaks;
}

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  if (!ctx) throw new Error('Audio is not available on this device.');
  // decodeAudioData detaches the buffer it is given.
  return ctx.decodeAudioData(bytes);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The audio file could not be read.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

class AudioTrackStore {
  private track: AudioTrack | null = null;
  private readonly listeners = new Set<Listener>();
  private readonly editListeners = new Set<Listener>();
  /** Guards async decodes: a newer load / restore / remove wins. */
  private token = 0;
  /** `performance.now()` of the last user edit; lets the player ignore it as a layer edit. */
  lastEditAt = -Infinity;

  /* external store (useSyncExternalStore) */
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  unsubscribe = (listener: Listener): void => {
    this.listeners.delete(listener);
  };

  getSnapshot = (): AudioTrack | null => this.track;

  /** Fires only for edits the person made (not for a project load), so it can mark the project changed. */
  subscribeEdits = (listener: Listener): (() => void) => {
    this.editListeners.add(listener);
    return () => { this.editListeners.delete(listener); };
  };

  private emit() {
    this.listeners.forEach((listener) => listener());
  }

  private emitEdit() {
    this.lastEditAt = performance.now();
    this.emit();
    this.editListeners.forEach((listener) => listener());
  }

  /** Picks up a local file. Throws a readable Error and leaves the current track alone on failure. */
  async loadFile(file: File): Promise<void> {
    if (!isSupportedAudioFile(file)) throw new Error('Choose an .mp3, .wav, .m4a or .ogg file.');
    if (file.size > AUDIO_MAX_BYTES) {
      throw new Error(`This file is larger than ${Math.round(AUDIO_MAX_BYTES / (1024 * 1024))} MB. Use a shorter or lower-bitrate version.`);
    }
    const ticket = ++this.token;
    const [bytes, dataUrl] = await Promise.all([file.arrayBuffer(), readAsDataUrl(file)]);
    let buffer: AudioBuffer;
    try {
      buffer = await decode(bytes);
    } catch {
      throw new Error('This audio file could not be read on this device. Try an .mp3 or .wav file.');
    }
    if (ticket !== this.token) return; // replaced while decoding
    const mime = audioMimeFor(file.name, file.type);
    const comma = dataUrl.indexOf(',');
    this.track = {
      name: file.name.slice(0, 200),
      mime,
      volume: 0.8,
      startOffset: 0,
      muted: false,
      duration: Math.round(buffer.duration * 100) / 100,
      // Normalise the prefix: some platforms report an empty or odd type for local files.
      dataUrl: `data:${mime};base64,${dataUrl.slice(comma + 1)}`,
      buffer,
      peaks: computePeaks(buffer),
      status: 'ready',
    };
    this.emitEdit();
  }

  /**
   * Replaces the track with what a project carries (null = no audio). Called by
   * the page manager on every document load, so a project without audio clears it.
   * The track is visible to save immediately, before it is decoded, so an
   * auto-save in between can never drop it.
   */
  restore(stored: StoredAudio | null): void {
    const ticket = ++this.token;
    if (!stored) {
      if (this.track) {
        this.track = null;
        this.emit();
      }
      return;
    }
    const meta = {
      name: stored.name,
      mime: stored.mime,
      volume: stored.volume,
      startOffset: stored.startOffset,
      muted: stored.muted,
    };
    // Same file as already loaded (a tab switch): just take the settings, no decode.
    if (this.track && this.track.dataUrl === stored.data && this.track.buffer) {
      this.track = { ...this.track, ...meta };
      this.emit();
      return;
    }
    this.track = {
      ...meta,
      duration: stored.duration,
      dataUrl: stored.data,
      buffer: null,
      peaks: null,
      status: 'decoding',
    };
    this.emit();
    void (async () => {
      try {
        const bytes = dataUrlToBytes(stored.data);
        const buffer = await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
        if (ticket !== this.token || !this.track) return;
        this.track = {
          ...this.track,
          duration: Math.round(buffer.duration * 100) / 100,
          buffer,
          peaks: computePeaks(buffer),
          status: 'ready',
        };
      } catch {
        if (ticket !== this.token || !this.track) return;
        // Keep the data so the project still saves it; the row offers Remove.
        this.track = { ...this.track, status: 'error' };
      }
      this.emit();
    })();
  }

  /** The block to save with the project, or null when there is no audio. */
  serialize(): StoredAudio | null {
    const t = this.track;
    if (!t) return null;
    return {
      v: 1,
      name: t.name,
      mime: t.mime,
      volume: t.volume,
      startOffset: t.startOffset,
      muted: t.muted,
      duration: t.duration,
      data: t.dataUrl,
    };
  }

  private patch(change: Partial<Pick<AudioTrack, 'volume' | 'startOffset' | 'muted'>>) {
    if (!this.track) return;
    const next = { ...this.track, ...change };
    if (next.volume === this.track.volume && next.startOffset === this.track.startOffset && next.muted === this.track.muted) return;
    this.track = next;
    this.emitEdit();
  }

  setVolume(volume: number) {
    this.patch({ volume: Math.round(clampVolume(volume) * 100) / 100 });
  }

  setMuted(muted: boolean) {
    this.patch({ muted });
  }

  setStartOffset(seconds: number) {
    this.patch({ startOffset: clampOffset(seconds) });
  }

  remove() {
    if (!this.track) return;
    this.token += 1;
    this.track = null;
    this.emitEdit();
  }
}

export const audioTrackStore = new AudioTrackStore();
