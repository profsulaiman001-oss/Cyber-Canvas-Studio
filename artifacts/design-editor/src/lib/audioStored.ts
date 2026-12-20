/**
 * Audio track persistence format (Animation Phase 4A). Pure data helpers: no
 * React, no Web Audio, no storage, so utils/spxProject.ts can use them safely.
 *
 * One optional audio track belongs to the whole project. It rides inside the
 * ordinary canvas JSON under `spxAudio` (the same way `spxUnits` / `spxDuration`
 * do), so auto-save, document tabs and Home / Recents all carry it without
 * knowing about it. Projects without audio never get the key, so they serialize
 * exactly as before. In a `.spx` archive the file itself lives in
 * `assets/audio/` and only the metadata goes in project.json (see spxProject.ts).
 */
import { PAGE_DURATION_MAX } from '@/lib/animation';

export const AUDIO_KEY = 'spxAudio';
/** Largest audio file accepted. It is embedded in the project, so keep it phone-friendly. */
export const AUDIO_MAX_BYTES = 20 * 1024 * 1024;
/** A negative offset delays the audio; a positive one skips into it. */
export const AUDIO_OFFSET_MIN = -PAGE_DURATION_MAX;
export const AUDIO_OFFSET_MAX = 600;
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'ogg'] as const;
export type AudioExtension = (typeof AUDIO_EXTENSIONS)[number];
/** Value for `<input type="file" accept>`: extensions plus the MIME types Android / iOS report. */
export const AUDIO_ACCEPT =
  '.mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg';

const MIME_BY_EXT: Record<AudioExtension, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

export interface StoredAudio {
  v: 1;
  name: string;
  mime: string;
  /** 0 – 1 */
  volume: number;
  /** Seconds. Audio position = timeline time + startOffset. */
  startOffset: number;
  muted: boolean;
  /** Length of the audio in seconds. */
  duration: number;
  /** The audio file as a `data:audio/...;base64,` URL. */
  data: string;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export const clampVolume = (v: number) => clamp(num(v, 1), 0, 1);
export const clampOffset = (s: number) => Math.round(clamp(num(s, 0), AUDIO_OFFSET_MIN, AUDIO_OFFSET_MAX) * 100) / 100;

export function audioExtensionOf(name: string): AudioExtension | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return (AUDIO_EXTENSIONS as readonly string[]).includes(ext ?? '') ? (ext as AudioExtension) : null;
}

/** A stable `audio/*` MIME type: the file's own when it is one, else derived from its extension. */
export function audioMimeFor(name: string, reported?: string): string {
  const ext = audioExtensionOf(name);
  if (ext) return MIME_BY_EXT[ext];
  return reported && /^audio\/[\w.+-]+$/i.test(reported) ? reported.toLowerCase() : 'audio/mpeg';
}

export function audioExtensionForMime(mime: string, name = ''): AudioExtension {
  const fromName = audioExtensionOf(name);
  if (fromName) return fromName;
  if (/wav/i.test(mime)) return 'wav';
  if (/mp4|m4a|aac/i.test(mime)) return 'm4a';
  if (/ogg|opus/i.test(mime)) return 'ogg';
  return 'mp3';
}

/** True for a file the picker may accept (by extension, or by an `audio/*` type with no useful name). */
export function isSupportedAudioFile(file: { name: string; type: string }): boolean {
  return audioExtensionOf(file.name) !== null || /^audio\/(mpeg|mp3|wav|x-wav|wave|mp4|x-m4a|m4a|ogg)$/i.test(file.type);
}

/** Validates a `spxAudio` block. Null when absent or unusable (the project then opens without audio). */
export function readStoredAudio(json: unknown): StoredAudio | null {
  if (!isRecord(json)) return null;
  const raw = json[AUDIO_KEY];
  if (!isRecord(raw) || typeof raw.data !== 'string' || !/^data:audio\//i.test(raw.data)) return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 200) : 'Audio';
  return {
    v: 1,
    name,
    mime: typeof raw.mime === 'string' && /^audio\//i.test(raw.mime) ? raw.mime : audioMimeFor(name),
    volume: clampVolume(num(raw.volume, 1)),
    startOffset: clampOffset(num(raw.startOffset, 0)),
    muted: raw.muted === true,
    duration: Math.max(0, num(raw.duration, 0)),
    data: raw.data,
  };
}

/** The canvas JSON without its `spxAudio` block (what Fabric should load / what an archive's canvas holds). */
export function stripStoredAudio<T>(json: T): T {
  if (!isRecord(json) || !(AUDIO_KEY in json)) return json;
  const { [AUDIO_KEY]: _omit, ...rest } = json as Json;
  void _omit;
  return rest as T;
}

/** Adds the block only when there is a track, so projects without audio serialize as before. */
export function attachStoredAudio<T extends Json>(json: T, audio: StoredAudio | null): T {
  if (!audio) return stripStoredAudio(json);
  return { ...json, [AUDIO_KEY]: audio };
}

/** Decodes a base64 data URL into bytes (for `decodeAudioData`). */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
