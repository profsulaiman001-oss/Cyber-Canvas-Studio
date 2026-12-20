/**
 * Web Audio plumbing for Animation Phase 4A: the live preview voice and the
 * audio feed that is muxed into Video export. Native Web Audio only
 * (`AudioContext`, `AudioBufferSourceNode`, `GainNode`,
 * `MediaStreamAudioDestinationNode`); no encoder is bundled.
 *
 * Timeline mapping everywhere: audio position = timeline time + startOffset.
 * A negative resulting position means the audio starts that many seconds after
 * the timeline does.
 */
import { audioTrackStore, type AudioTrack } from '@/lib/audioTrack';
import { getAudioContext } from '@/lib/audioContext';

const FADE_IN_S = 0.008;
const FADE_OUT_S = 0.012;

interface Voice {
  source: AudioBufferSourceNode;
  fade: GainNode;
  buffer: AudioBuffer;
  startOffset: number;
}

/** Where (and after how long) a buffer should begin for a given timeline time. */
function mapToBuffer(track: AudioTrack, timelineTime: number): { position: number; delay: number } | null {
  const raw = timelineTime + track.startOffset;
  const position = Math.max(0, raw);
  const delay = raw < 0 ? -raw : 0;
  if (!track.buffer || position >= track.buffer.duration) return null;
  return { position, delay };
}

/**
 * The preview voice. `start` / `stop` are driven by the AnimationPlayer so the
 * audio always follows the same transport as the keyframes. Every voice has its
 * own short fade, so stopping or re-seeking never clicks, and a stopped voice is
 * disconnected as soon as it has faded out.
 */
export class AudioPreview {
  private master: GainNode | null = null;
  private masterCtx: AudioContext | null = null;
  private voice: Voice | null = null;
  private attached = false;
  private readonly getTime: () => number;

  constructor(getTime: () => number) {
    this.getTime = getTime;
  }

  attach() {
    if (this.attached) return;
    this.attached = true;
    audioTrackStore.subscribe(this.onStore);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onHide);
  }

  dispose() {
    this.stop();
    if (!this.attached) return;
    this.attached = false;
    audioTrackStore.unsubscribe(this.onStore);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onHide);
    try { this.master?.disconnect(); } catch { /* already gone */ }
    this.master = null;
    this.masterCtx = null;
  }

  /** A track that can actually be heard (decoded and present). */
  hasAudio = (): boolean => Boolean(audioTrackStore.getSnapshot()?.buffer);

  private ensureMaster(ctx: AudioContext, track: AudioTrack): GainNode {
    if (!this.master || this.masterCtx !== ctx) {
      try { this.master?.disconnect(); } catch { /* old context */ }
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.masterCtx = ctx;
      this.master.gain.value = track.muted ? 0 : track.volume;
    }
    return this.master;
  }

  /** Starts (or restarts) the audio for timeline position `timelineTime`. Silent when there is nothing to play. */
  start = (timelineTime: number): void => {
    const track = audioTrackStore.getSnapshot();
    this.stopVoice();
    if (!track?.buffer) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    const mapped = mapToBuffer(track, timelineTime);
    if (!mapped) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

    const master = this.ensureMaster(ctx, track);
    const source = ctx.createBufferSource();
    source.buffer = track.buffer;
    const fade = ctx.createGain();
    const when = ctx.currentTime + mapped.delay;
    fade.gain.setValueAtTime(0, when);
    fade.gain.linearRampToValueAtTime(1, when + FADE_IN_S);
    source.connect(fade);
    fade.connect(master);
    source.onended = () => {
      try { source.disconnect(); fade.disconnect(); } catch { /* already disconnected */ }
    };
    try {
      source.start(when, mapped.position);
    } catch {
      try { source.disconnect(); fade.disconnect(); } catch { /* nothing to undo */ }
      return;
    }
    this.voice = { source, fade, buffer: track.buffer, startOffset: track.startOffset };
  };

  /** Stops right away (with a ~12 ms fade so there is no click). Safe to call any time. */
  stop = (): void => {
    this.stopVoice();
  };

  private stopVoice() {
    const voice = this.voice;
    this.voice = null;
    if (!voice) return;
    const ctx = this.masterCtx;
    try {
      if (ctx) {
        const now = ctx.currentTime;
        voice.fade.gain.cancelScheduledValues(now);
        voice.fade.gain.setValueAtTime(voice.fade.gain.value, now);
        voice.fade.gain.linearRampToValueAtTime(0, now + FADE_OUT_S);
        voice.source.stop(now + FADE_OUT_S + 0.008);
      } else {
        voice.source.stop();
      }
    } catch {
      // Already stopped or never started.
      try { voice.source.disconnect(); voice.fade.disconnect(); } catch { /* nothing left */ }
    }
  }

  /** Volume / Mute apply instantly; a changed file or offset re-syncs a running voice. */
  private readonly onStore = () => {
    const track = audioTrackStore.getSnapshot();
    if (this.master && this.masterCtx) {
      this.master.gain.setTargetAtTime(track && !track.muted ? track.volume : 0, this.masterCtx.currentTime, 0.01);
    }
    const voice = this.voice;
    if (!voice) return;
    if (!track || track.buffer !== voice.buffer) {
      this.stopVoice();
    } else if (track.startOffset !== voice.startOffset) {
      this.start(this.getTime());
    }
  };

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') this.stop();
  };

  private readonly onHide = () => this.stop();
}

/* ── Video export feed ─────────────────────────────────────────────── */

export interface ExportAudio {
  /** The audio track to add next to the canvas video track. */
  track: MediaStreamTrack;
  /** Make sure the context is running (call before recording starts). */
  prepare: () => Promise<void>;
  /** Begin the audio at timeline 0. Call right after the recorder starts. */
  start: () => void;
  dispose: () => void;
}

/**
 * Routes the track through a `MediaStreamAudioDestinationNode` so its audio can
 * be recorded together with the canvas video. Nothing is connected to the
 * speakers, so the export is silent while it records. Returns null when the
 * device cannot do it, and the caller falls back to the video-only path.
 */
export function createExportAudio(track: AudioTrack): ExportAudio | null {
  const ctx = getAudioContext();
  if (!ctx || !track.buffer || typeof ctx.createMediaStreamDestination !== 'function') return null;
  let destination: MediaStreamAudioDestinationNode;
  try {
    destination = ctx.createMediaStreamDestination();
  } catch {
    return null;
  }
  const audioTrack = destination.stream.getAudioTracks()[0];
  if (!audioTrack) return null;

  const gain = ctx.createGain();
  gain.gain.value = track.muted ? 0 : track.volume;
  gain.connect(destination);
  let source: AudioBufferSourceNode | null = null;

  return {
    track: audioTrack,
    prepare: async () => {
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
    },
    start: () => {
      const mapped = mapToBuffer(track, 0);
      if (!mapped || !track.buffer) return;
      source = ctx.createBufferSource();
      source.buffer = track.buffer;
      source.connect(gain);
      source.start(ctx.currentTime + mapped.delay, mapped.position);
    },
    dispose: () => {
      try { source?.stop(); } catch { /* not started or already stopped */ }
      try { source?.disconnect(); gain.disconnect(); destination.disconnect(); } catch { /* already disconnected */ }
      destination.stream.getTracks().forEach((t) => t.stop());
      source = null;
    },
  };
}
