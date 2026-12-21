/**
 * Offline GIF & video export (Animation Phase 2).
 *
 * Frames are produced by the very same evaluation the live preview uses
 * (`applyAnimationAtTime` in animationPlayer.ts), which covers the Phase 1
 * presets and the Phase 3 keyframes alike, at t = frameIndex / fps. Each frame is rendered
 * synchronously: the offsets are applied, the artboard is drawn to an offscreen
 * canvas, and the layers are put straight back in a `finally`. A layer's resting
 * left / top / angle / scale / opacity is therefore never changed outside that
 * one synchronous call, whether the export finishes, fails or is cancelled.
 *
 * - GIF:   frames at t = frameIndex / fps, encoded fully offline by the
 *          vendored gifenc encoder.
 * - Video: the offscreen canvas is recorded with `captureStream` + `MediaRecorder`
 *          (MP4 when the device can record it, WebM otherwise). Recording runs in
 *          real time, so frames are picked by elapsed time to keep the speed right.
 *          With an unmuted project audio track (Phase 4A) the track is routed through
 *          a `MediaStreamAudioDestinationNode` and its audio track is recorded together
 *          with the canvas video track. Without one, the recording is video-only as before.
 */
import type { Canvas, FabricObject } from 'fabric';
import {
  applyAnimationAtTime,
  getAnimationLength,
  hasAnimatedLayers,
  isAnimatableLayer,
  restoreRestStates,
} from '@/lib/animationPlayer';
import type { EvalContext } from '@/lib/animation';
import { audioTrackStore } from '@/lib/audioTrack';
import { createExportAudio, type ExportAudio } from '@/lib/audioEngine';

export type AnimationExportKind = 'gif' | 'video';
export type AnimationFps = 15 | 24 | 30;
export const ANIMATION_FPS_OPTIONS: readonly AnimationFps[] = [15, 24, 30];
export const DEFAULT_GIF_FPS: AnimationFps = 15;
export const DEFAULT_VIDEO_FPS: AnimationFps = 30;

/** Animated exports stay inside what phones and WebViews can encode / record. */
export const ANIM_MAX_SIDE_PX = 4096;
export const ANIM_MAX_AREA_PX = 8_400_000;

export type AnimationExportPhase = 'render' | 'finalize';

export interface AnimationExportProgress {
  phase: AnimationExportPhase;
  /** Frames finished so far. */
  done: number;
  total: number;
}

/** The slice of the canvas controller the export needs. */
export interface AnimationExportHost {
  getCanvas: () => Canvas | null;
  /**
   * Runs `render` against the live canvas with the viewport locked to the
   * artboard and selection cleared, then restores the editor view (the same
   * frame the static exports use).
   */
  runExportSession: <T>(transparent: boolean, render: (canvas: Canvas) => T) => T | null;
}

export interface AnimationExportOptions {
  kind: AnimationExportKind;
  host: AnimationExportHost;
  designSize: { width: number; height: number };
  pageDuration: number;
  fps: AnimationFps;
  /** Output pixels per design pixel (1 or 2). */
  scale: number;
  /** GIF only: loop forever (otherwise it plays once). */
  loop: boolean;
  /** Video only: mix the project's audio track into the file (ignored when it is muted or missing). */
  includeAudio?: boolean;
  signal: AbortSignal;
  /** All Pages export: frames come from this offscreen deck instead of the live canvas. */
  deck?: { duration: number; frame: (t: number) => HTMLCanvasElement };
  onProgress: (progress: AnimationExportProgress) => void;
}

export interface AnimationExportResult {
  blob: Blob;
  ext: 'gif' | 'mp4' | 'webm';
  frames: number;
  duration: number;
  /** Video only: the file carries the project's audio track. */
  hasAudio?: boolean;
}

/* ── Timing ─────────────────────────────────────────────────────────── */
export interface AnimationTiming {
  hasAnimation: boolean;
  /** Effective playback length (page duration, extended so an In animation is not cut off). */
  duration: number;
  /** True when `duration` is longer than the page duration. */
  extended: boolean;
  frames: number;
}

export function getAnimationTiming(canvas: Canvas | null, pageDuration: number, fps: number): AnimationTiming {
  const layers = canvas ? canvas.getObjects().filter(isAnimatableLayer) : [];
  const hasAnimation = hasAnimatedLayers(layers);
  const duration = hasAnimation ? getAnimationLength(layers, pageDuration) : pageDuration;
  return {
    hasAnimation,
    duration,
    extended: duration > pageDuration + 1e-6,
    frames: frameCount(duration, fps),
  };
}

function frameCount(duration: number, fps: number): number {
  return Math.max(2, Math.round(duration * fps));
}

/** Output pixel size; video encoders want even dimensions. */
export function getOutputSize(
  design: { width: number; height: number },
  scale: number,
  kind: AnimationExportKind,
): { width: number; height: number } {
  const snap = (v: number) => {
    const n = Math.max(2, Math.round(v * scale));
    return kind === 'video' ? n + (n % 2) : n;
  };
  return { width: snap(design.width), height: snap(design.height) };
}

export function isOutputTooLarge(size: { width: number; height: number }): boolean {
  return size.width > ANIM_MAX_SIDE_PX || size.height > ANIM_MAX_SIDE_PX || size.width * size.height > ANIM_MAX_AREA_PX;
}

/* ── Video support ──────────────────────────────────────────────────── */
export interface VideoSupport {
  mime: string;
  ext: 'mp4' | 'webm';
  /** Short readable name of the container + codec for the format badge. */
  label: string;
}

/** Checked in this order: MP4 first, then WebM VP9, then WebM VP8 / generic WebM. */
const VIDEO_CANDIDATES: ReadonlyArray<VideoSupport> = [
  { mime: 'video/mp4;codecs=avc1', ext: 'mp4', label: 'MP4 · H.264' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM · VP9' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM · VP8' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' },
];

/**
 * Recorder types that name an audio codec too, tried (for the container that was
 * already chosen) when audio is muxed. Falls back to the plain video type.
 */
const AUDIO_CANDIDATES: ReadonlyArray<{ mime: string; ext: 'mp4' | 'webm' }> = [
  { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
];

function pickRecorderMime(support: VideoSupport, withAudio: boolean): string {
  if (!withAudio) return support.mime;
  for (const candidate of AUDIO_CANDIDATES) {
    if (candidate.ext !== support.ext) continue;
    try {
      if (MediaRecorder.isTypeSupported(candidate.mime)) return candidate.mime;
    } catch {
      // Try the next candidate.
    }
  }
  return support.mime;
}

/** The audio that goes into this export, or null for the unchanged video-only path. */
function audioForExport(options: AnimationExportOptions): ExportAudio | null {
  if (!options.includeAudio) return null;
  const track = audioTrackStore.getSnapshot();
  if (!track || !track.buffer || track.muted || track.volume <= 0) return null;
  return createExportAudio(track);
}

export type VideoSupportResult =
  | { supported: true; support: VideoSupport }
  | { supported: false; reason: string };

let cachedVideoSupport: VideoSupportResult | null = null;

/** Detects at runtime what this device's MediaRecorder can save. */
export function detectVideoSupport(): VideoSupportResult {
  if (cachedVideoSupport) return cachedVideoSupport;
  cachedVideoSupport = probeVideoSupport();
  return cachedVideoSupport;
}

function probeVideoSupport(): VideoSupportResult {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { supported: false, reason: 'Video recording is not available on this device. Export a GIF instead.' };
  }
  if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return { supported: false, reason: 'This device cannot record canvas video. Export a GIF instead.' };
  }
  for (const candidate of VIDEO_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mime)) return { supported: true, support: candidate };
    } catch {
      // Try the next candidate.
    }
  }
  return { supported: false, reason: 'No supported video format was found on this device. Export a GIF instead.' };
}

/* ── Helpers ────────────────────────────────────────────────────────── */
function abortError(): Error {
  const err = new Error('Export canceled');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}

function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw abortError();
}

/** Lets React paint the progress bar and handle a Cancel tap between batches. */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(fallback);
      resolve();
    });
  });
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function releaseCanvas(el: HTMLCanvasElement) {
  // Mobile browsers cap total canvas memory; free the backing store right away.
  el.width = 1;
  el.height = 1;
}

function createFlatCanvas(width: number, height: number) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  const ctx = el.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('A drawing surface could not be created on this device');
  return { el, ctx };
}

interface FrameRenderer {
  layers: FabricObject[];
  evalCtx: EvalContext;
  multiplier: number;
  width: number;
  height: number;
}

/**
 * Renders frame `t` of the page into a fresh canvas. Must be called inside an
 * export session. The layers are moved and restored within this one synchronous
 * call, so a thrown error cannot leave them displaced either.
 */
function renderFrameElement(canvas: Canvas, r: FrameRenderer, t: number): HTMLCanvasElement {
  const states = applyAnimationAtTime(r.layers, t, r.evalCtx);
  try {
    return canvas.toCanvasElement(r.multiplier, { left: 0, top: 0, width: r.width, height: r.height });
  } finally {
    restoreRestStates(states);
  }
}

/** Draws a rendered frame flattened on white (GIF / video have no alpha). */
function paintFlat(ctx: CanvasRenderingContext2D, frame: HTMLCanvasElement, outW: number, outH: number) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(frame, 0, 0, outW, outH);
}

/** Selection handles never belong in a frame, and re-selecting once beats once per frame. */
async function withSelectionParked<T>(canvas: Canvas, run: () => Promise<T>): Promise<T> {
  const active = canvas.getActiveObject();
  if (active) canvas.discardActiveObject();
  try {
    return await run();
  } finally {
    if (active) canvas.setActiveObject(active);
    canvas.requestRenderAll();
  }
}

/** Time budget for one batch of frames before yielding to the UI. */
const BATCH_BUDGET_MS = 30;

/* ── Public entry ───────────────────────────────────────────────────── */
export async function exportAnimation(options: AnimationExportOptions): Promise<AnimationExportResult> {
  const { deck } = options;
  if (deck) {
    const size = getOutputSize(options.designSize, options.scale, options.kind);
    if (isOutputTooLarge(size)) throw new Error('This size is too large for animated export. Lower the resolution.');
    const timing = { hasAnimation: true, duration: deck.duration, extended: false, frames: frameCount(deck.duration, options.fps) };
    // The deck never touches the live canvas, so no export session is needed.
    const host = { ...options.host, runExportSession: <T,>(_t: boolean, render: (c: Canvas) => T) => render(options.host.getCanvas()!) };
    const run = { ...options, host };
    return options.kind === 'gif' ? exportGif(run, timing, size) : exportVideo(run, timing, size);
  }
  const canvas = options.host.getCanvas();
  if (!canvas) throw new Error('The canvas is not ready');
  throwIfAborted(options.signal);

  const timing = getAnimationTiming(canvas, options.pageDuration, options.fps);
  if (!timing.hasAnimation) throw new Error('Add an In, Loop or Out animation or a keyframe to a layer first');

  const outSize = getOutputSize(options.designSize, options.scale, options.kind);
  if (isOutputTooLarge(outSize)) throw new Error('This size is too large for animated export. Lower the resolution.');

  return withSelectionParked(canvas, () =>
    options.kind === 'gif' ? exportGif(options, timing, outSize) : exportVideo(options, timing, outSize),
  );
}

function makeRenderer(options: AnimationExportOptions, canvas: Canvas): FrameRenderer {
  return {
    layers: canvas.getObjects().filter(isAnimatableLayer),
    evalCtx: { width: options.designSize.width, height: options.designSize.height, pageDuration: options.pageDuration },
    multiplier: options.scale,
    width: options.designSize.width,
    height: options.designSize.height,
  };
}

/* ── GIF ────────────────────────────────────────────────────────────── */
async function exportGif(
  options: AnimationExportOptions,
  timing: AnimationTiming,
  outSize: { width: number; height: number },
): Promise<AnimationExportResult> {
  const { host, fps, signal, onProgress } = options;
  const total = timing.frames;
  const { GIFEncoder, quantize, applyPalette } = await import('@/lib/vendor/gifenc');
  throwIfAborted(signal);

  const encoder = GIFEncoder();
  const flat = createFlatCanvas(outSize.width, outSize.height);
  // GIF delays are whole 1/100 s. Spreading the rounding error keeps the total length exact.
  const stampMs = (i: number) => Math.round((i * 1000) / fps / 10) * 10;

  let next = 0;
  try {
    onProgress({ phase: 'render', done: 0, total });
    while (next < total) {
      throwIfAborted(signal);
      const ran = host.runExportSession(false, (canvas) => {
        const renderer = makeRenderer(options, canvas);
        const started = performance.now();
        do {
          throwIfAborted(signal);
          const frame = (options.deck ? options.deck.frame(next / fps) : renderFrameElement(canvas, renderer, next / fps));
          paintFlat(flat.ctx, frame, outSize.width, outSize.height);
          releaseCanvas(frame);

          const { data } = flat.ctx.getImageData(0, 0, outSize.width, outSize.height);
          const palette = quantize(data, 256);
          const index = applyPalette(data, palette);
          encoder.writeFrame(index, outSize.width, outSize.height, {
            palette,
            delay: Math.max(20, stampMs(next + 1) - stampMs(next)),
            // 0 = loop forever, -1 = play once (only read on the first frame).
            repeat: options.loop ? 0 : -1,
          });
          next += 1;
        } while (next < total && performance.now() - started < BATCH_BUDGET_MS);
        return true;
      });
      if (ran === null) throw new Error('The canvas is not ready');
      onProgress({ phase: 'render', done: next, total });
      await yieldToUi();
    }

    throwIfAborted(signal);
    onProgress({ phase: 'finalize', done: total, total });
    encoder.finish();
    const bytes = encoder.bytes();
    return {
      blob: new Blob([bytes as BlobPart], { type: 'image/gif' }),
      ext: 'gif',
      frames: total,
      duration: timing.duration,
    };
  } finally {
    releaseCanvas(flat.el);
    encoder.reset();
  }
}

/* ── Video ──────────────────────────────────────────────────────────── */
function pickBitrate(width: number, height: number, fps: number): number {
  // About 0.12 bits per pixel per frame, kept inside a range every encoder accepts.
  return Math.round(Math.min(40_000_000, Math.max(2_000_000, width * height * fps * 0.12)));
}

async function exportVideo(
  options: AnimationExportOptions,
  timing: AnimationTiming,
  outSize: { width: number; height: number },
): Promise<AnimationExportResult> {
  const { host, fps, signal, onProgress } = options;
  const detected = detectVideoSupport();
  if (!detected.supported) throw new Error(detected.reason);
  const { support } = detected;
  const total = timing.frames;

  const flat = createFlatCanvas(outSize.width, outSize.height);
  const chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hiddenError: Error | null = null;
  let exportAudio: ExportAudio | null = null;
  let recordStream: MediaStream | null = null;

  // Timers are throttled in a background tab, which would corrupt a real-time recording.
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hiddenError = new Error('Keep Spiexel open in the foreground while the video is recorded.');
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const cleanup = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    document.removeEventListener('visibilitychange', onVisibility);
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* already stopped */ }
    }
    stream?.getTracks().forEach((track) => track.stop());
    recordStream?.getTracks().forEach((track) => track.stop());
    exportAudio?.dispose();
    releaseCanvas(flat.el);
  };

  try {
    stream = flat.el.captureStream(fps);
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    const videoBitsPerSecond = pickBitrate(outSize.width, outSize.height, fps);
    exportAudio = audioForExport(options);
    if (exportAudio) {
      try {
        recordStream = new MediaStream([...stream.getVideoTracks(), exportAudio.track]);
        recorder = new MediaRecorder(recordStream, {
          mimeType: pickRecorderMime(support, true),
          videoBitsPerSecond,
          audioBitsPerSecond: 128_000,
        });
      } catch {
        // This device cannot record audio with the video: keep the video-only export.
        exportAudio.dispose();
        exportAudio = null;
        recordStream = null;
        recorder = null;
      }
    }
    if (!recorder) {
      recorder = new MediaRecorder(stream, { mimeType: support.mime, videoBitsPerSecond });
    }
    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve, reject) => {
      recorder!.onstop = () => resolve();
      recorder!.onerror = (event: Event) => {
        const err = (event as Event & { error?: Error }).error;
        reject(err ?? new Error('Video recording failed'));
      };
    });
    // A late rejection (after a cancel already threw) must not surface as unhandled.
    stopped.catch(() => undefined);

    let lastDrawn = -1;
    const drawFrame = (index: number): boolean => {
      const ran = host.runExportSession(false, (canvas) => {
        const frame = (options.deck ? options.deck.frame(index / fps) : renderFrameElement(canvas, makeRenderer(options, canvas), index / fps));
        paintFlat(flat.ctx, frame, outSize.width, outSize.height);
        releaseCanvas(frame);
        return true;
      });
      if (ran === null) return false;
      track?.requestFrame?.();
      lastDrawn = index;
      onProgress({ phase: 'render', done: index + 1, total });
      return true;
    };

    // The first frame is on the canvas before recording starts, so the stream is never empty.
    onProgress({ phase: 'render', done: 0, total });
    if (!drawFrame(0)) throw new Error('The canvas is not ready');
    throwIfAborted(signal);
    if (exportAudio) await exportAudio.prepare();
    throwIfAborted(signal);
    recorder.start(250);
    // The audio begins on the same tick the clock does, so both share timeline 0.
    exportAudio?.start();
    const startedAt = performance.now();
    const endsAt = (total / fps) * 1000;

    for (;;) {
      throwIfAborted(signal);
      if (hiddenError) throw hiddenError;
      const elapsed = performance.now() - startedAt;
      if (elapsed >= endsAt) break;
      // Frame by elapsed time: a slow device drops frames instead of stretching the motion.
      const index = Math.min(total - 1, Math.floor((elapsed / 1000) * fps + 1e-6));
      if (index > lastDrawn && !drawFrame(index)) throw new Error('The canvas is not ready');
      const nextBoundary = ((lastDrawn + 1) / fps) * 1000;
      await wait(Math.max(1, Math.min(nextBoundary - (performance.now() - startedAt), endsAt - (performance.now() - startedAt))));
    }

    throwIfAborted(signal);
    onProgress({ phase: 'finalize', done: total, total });
    if (recorder.state === 'recording') {
      recorder.requestData();
      recorder.stop();
    }
    await stopped;
    throwIfAborted(signal);

    const blob = new Blob(chunks, { type: support.ext === 'mp4' ? 'video/mp4' : 'video/webm' });
    if (blob.size === 0) throw new Error('The video recorder produced an empty file');
    return { blob, ext: support.ext, frames: total, duration: timing.duration, hasAudio: exportAudio !== null };
  } finally {
    cleanup();
  }
}
