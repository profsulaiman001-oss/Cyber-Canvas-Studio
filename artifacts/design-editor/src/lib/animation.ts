/**
 * Layer motion presets (Animation Phase 1).
 *
 * Animation settings are plain, optional JSON stored on a layer as
 * `animation` and on a page as `duration`, so every existing project and
 * `.spx` file opens exactly as before. Nothing here ever touches a layer's real
 * position, scale, rotation or opacity: `evaluateAnimation` only returns
 * temporary visual offsets for the preview player (see animationPlayer.ts).
 */

export type AnimationEasing = 'easeOut' | 'easeInOut' | 'linear' | 'spring';
export type InPreset =
  | 'none' | 'fadeIn' | 'pop' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'zoomIn' | 'rotateIn';
export type LoopPreset = 'none' | 'pulse' | 'float' | 'spin' | 'wiggle' | 'bounce';
export type OutPreset = 'none' | 'fadeOut' | 'slideOut' | 'zoomOut';
export type AnimationSection = 'in' | 'loop' | 'out';

export interface InAnimation {
  preset: InPreset;
  duration: number;
  delay: number;
  easing: AnimationEasing;
  /** 10 - 100 (percent). */
  intensity: number;
}

export interface LoopAnimation {
  preset: LoopPreset;
  /** Length of one cycle in seconds. */
  duration: number;
  intensity: number;
}

export interface OutAnimation {
  preset: OutPreset;
  duration: number;
  /** Seconds the exit finishes BEFORE the end of the page (higher = exits earlier). */
  delay: number;
  easing: AnimationEasing;
  intensity: number;
}

export interface LayerAnimation {
  in?: InAnimation;
  loop?: LoopAnimation;
  out?: OutAnimation;
}

export type SectionConfig<S extends AnimationSection> =
  S extends 'in' ? InAnimation : S extends 'loop' ? LoopAnimation : OutAnimation;

/* ── Limits & defaults ─────────────────────────────────────────────── */
export const DEFAULT_PAGE_DURATION = 3;
export const PAGE_DURATION_MIN = 1;
export const PAGE_DURATION_MAX = 15;
export const ANIM_DURATION_MIN = 0.2;
export const ANIM_DURATION_MAX = 5;
export const ANIM_DELAY_MIN = 0;
export const ANIM_DELAY_MAX = 4;
export const ANIM_INTENSITY_MIN = 10;
export const ANIM_INTENSITY_MAX = 100;
export const STAGGER_STEP = 0.15;

export const SECTION_LABELS: Record<AnimationSection, string> = { in: 'In', loop: 'Loop', out: 'Out' };

export const IN_PRESETS: { id: InPreset; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fadeIn', label: 'Fade in' },
  { id: 'pop', label: 'Pop' },
  { id: 'slideUp', label: 'Slide up' },
  { id: 'slideDown', label: 'Slide down' },
  { id: 'slideLeft', label: 'Slide left' },
  { id: 'slideRight', label: 'Slide right' },
  { id: 'zoomIn', label: 'Zoom in' },
  { id: 'rotateIn', label: 'Rotate in' },
];

export const LOOP_PRESETS: { id: LoopPreset; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'float', label: 'Float' },
  { id: 'spin', label: 'Spin' },
  { id: 'wiggle', label: 'Wiggle' },
  { id: 'bounce', label: 'Bounce' },
];

export const OUT_PRESETS: { id: OutPreset; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fadeOut', label: 'Fade out' },
  { id: 'slideOut', label: 'Slide out' },
  { id: 'zoomOut', label: 'Zoom out' },
];

export const EASINGS: { id: AnimationEasing; label: string }[] = [
  { id: 'easeOut', label: 'Ease out' },
  { id: 'easeInOut', label: 'Ease in-out' },
  { id: 'linear', label: 'Linear' },
  { id: 'spring', label: 'Spring' },
];

export const PRESETS_BY_SECTION: Record<AnimationSection, { id: string; label: string }[]> = {
  in: IN_PRESETS,
  loop: LOOP_PRESETS,
  out: OUT_PRESETS,
};

export function presetLabel(section: AnimationSection, preset: string): string {
  return PRESETS_BY_SECTION[section].find((p) => p.id === preset)?.label ?? 'None';
}

/** Picking Pop switches to the springy curve it is designed for. */
export function defaultEasingFor(preset: string): AnimationEasing {
  return preset === 'pop' ? 'spring' : 'easeOut';
}

export function defaultSection<S extends AnimationSection>(section: S): SectionConfig<S> {
  if (section === 'in') return { preset: 'none', duration: 0.8, delay: 0, easing: 'easeOut', intensity: 100 } as SectionConfig<S>;
  if (section === 'loop') return { preset: 'none', duration: 1.5, intensity: 60 } as SectionConfig<S>;
  return { preset: 'none', duration: 0.8, delay: 0, easing: 'easeOut', intensity: 100 } as SectionConfig<S>;
}

/* ── Reading / writing the optional `animation` property ───────────── */
type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

const EASING_IDS = EASINGS.map((e) => e.id);

function readIn(raw: unknown): InAnimation | undefined {
  if (!isRecord(raw)) return undefined;
  const d = defaultSection('in');
  return {
    preset: oneOf(raw.preset, IN_PRESETS.map((p) => p.id), 'none'),
    duration: num(raw.duration, d.duration, ANIM_DURATION_MIN, ANIM_DURATION_MAX),
    delay: num(raw.delay, d.delay, ANIM_DELAY_MIN, ANIM_DELAY_MAX),
    easing: oneOf(raw.easing, EASING_IDS, d.easing),
    intensity: num(raw.intensity, d.intensity, ANIM_INTENSITY_MIN, ANIM_INTENSITY_MAX),
  };
}

function readLoop(raw: unknown): LoopAnimation | undefined {
  if (!isRecord(raw)) return undefined;
  const d = defaultSection('loop');
  return {
    preset: oneOf(raw.preset, LOOP_PRESETS.map((p) => p.id), 'none'),
    duration: num(raw.duration, d.duration, ANIM_DURATION_MIN, ANIM_DURATION_MAX),
    intensity: num(raw.intensity, d.intensity, ANIM_INTENSITY_MIN, ANIM_INTENSITY_MAX),
  };
}

function readOut(raw: unknown): OutAnimation | undefined {
  if (!isRecord(raw)) return undefined;
  const d = defaultSection('out');
  return {
    preset: oneOf(raw.preset, OUT_PRESETS.map((p) => p.id), 'none'),
    duration: num(raw.duration, d.duration, ANIM_DURATION_MIN, ANIM_DURATION_MAX),
    delay: num(raw.delay, d.delay, ANIM_DELAY_MIN, ANIM_DELAY_MAX),
    easing: oneOf(raw.easing, EASING_IDS, d.easing),
    intensity: num(raw.intensity, d.intensity, ANIM_INTENSITY_MIN, ANIM_INTENSITY_MAX),
  };
}

/** Defensive read: a layer without (or with a damaged) `animation` yields `{}`. */
export function normalizeAnimation(raw: unknown): LayerAnimation {
  if (!isRecord(raw)) return {};
  const out: LayerAnimation = {};
  const inCfg = readIn(raw.in);
  const loopCfg = readLoop(raw.loop);
  const outCfg = readOut(raw.out);
  if (inCfg) out.in = inCfg;
  if (loopCfg) out.loop = loopCfg;
  if (outCfg) out.out = outCfg;
  return out;
}

export function readLayerAnimation(obj: unknown): LayerAnimation {
  return normalizeAnimation(isRecord(obj) ? obj.animation : undefined);
}

export function hasActiveAnimation(anim: LayerAnimation): boolean {
  return (anim.in?.preset ?? 'none') !== 'none'
    || (anim.loop?.preset ?? 'none') !== 'none'
    || (anim.out?.preset ?? 'none') !== 'none';
}

/**
 * Store (or clear) a layer's animation. Sections set to `none` are dropped and
 * a layer with nothing left loses the property, so untouched layers keep
 * serializing exactly as before.
 */
export function writeLayerAnimation(obj: object, anim: LayerAnimation): void {
  const target = obj as AnyRecord;
  const next: LayerAnimation = {};
  if (anim.in && anim.in.preset !== 'none') next.in = anim.in;
  if (anim.loop && anim.loop.preset !== 'none') next.loop = anim.loop;
  if (anim.out && anim.out.preset !== 'none') next.out = anim.out;
  if (next.in || next.loop || next.out) target.animation = next;
  else delete target.animation;
}

export function normalizePageDuration(value: unknown): number {
  return num(value, DEFAULT_PAGE_DURATION, PAGE_DURATION_MIN, PAGE_DURATION_MAX);
}

/* ── Easing ─────────────────────────────────────────────────────────── */
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function applyEasing(easing: AnimationEasing, p: number): number {
  const x = clamp01(p);
  if (x >= 1) return 1;
  switch (easing) {
    case 'linear':
      return x;
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'spring':
      return 1 - Math.exp(-5.5 * x) * Math.cos(x * Math.PI * 3);
    case 'easeOut':
    default:
      return 1 - Math.pow(1 - x, 3);
  }
}

/* ── Evaluation ─────────────────────────────────────────────────────── */
/** Temporary visual offsets. `x`/`y` are design px, `rotation` degrees. */
export interface LayerOffsets {
  x: number;
  y: number;
  /** Multiplier on the layer's own scale, around its centre. */
  scale: number;
  rotation: number;
  /** Multiplier on the layer's own opacity. */
  opacity: number;
}

export interface EvalContext {
  /** Design (artboard) size in px; motion distances scale with it. */
  width: number;
  height: number;
  /** Page duration; exit animations are anchored to its end. */
  pageDuration: number;
}

export const NEUTRAL_OFFSETS: LayerOffsets = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

const fadeFrom = (eased: number, intensity: number) => clamp01(1 - intensity * (1 - eased));

/** Offsets for an entrance at eased progress `e` (0 = hidden state, 1 = resting). */
function inOffsets(preset: InPreset, e: number, p: number, intensity: number, unit: number): LayerOffsets {
  const dist = unit * 0.35 * intensity;
  const o = { ...NEUTRAL_OFFSETS };
  switch (preset) {
    case 'fadeIn':
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'pop':
      o.scale = Math.max(0.01, 1 - 0.7 * intensity * (1 - e));
      o.opacity = fadeFrom(clamp01(p * 3), intensity);
      break;
    case 'slideUp':
      o.y = dist * (1 - e);
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'slideDown':
      o.y = -dist * (1 - e);
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'slideLeft':
      o.x = dist * (1 - e);
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'slideRight':
      o.x = -dist * (1 - e);
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'zoomIn':
      o.scale = Math.max(0.01, 1 + 1.2 * intensity * (1 - e));
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    case 'rotateIn':
      o.rotation = -180 * intensity * (1 - e);
      o.scale = Math.max(0.01, 1 - 0.5 * intensity * (1 - e));
      o.opacity = fadeFrom(clamp01(e), intensity);
      break;
    default:
      break;
  }
  return o;
}

/** Offsets for an exit at eased progress `e` (0 = resting, 1 = gone). */
function outOffsets(preset: OutPreset, e: number, intensity: number, unit: number): LayerOffsets {
  const o = { ...NEUTRAL_OFFSETS };
  switch (preset) {
    case 'fadeOut':
      o.opacity = fadeFrom(clamp01(1 - e), intensity);
      break;
    case 'slideOut':
      o.x = -unit * 0.35 * intensity * e;
      o.opacity = fadeFrom(clamp01(1 - e), intensity);
      break;
    case 'zoomOut':
      o.scale = Math.max(0.01, 1 - 0.8 * intensity * e);
      o.opacity = fadeFrom(clamp01(1 - e), intensity);
      break;
    default:
      break;
  }
  return o;
}

/** Offsets for a looping motion `t` seconds after it started. */
function loopOffsets(preset: LoopPreset, t: number, period: number, intensity: number, unit: number): LayerOffsets {
  const o = { ...NEUTRAL_OFFSETS };
  const phase = (2 * Math.PI * t) / Math.max(0.05, period);
  switch (preset) {
    case 'pulse':
      o.scale = 1 + 0.15 * intensity * Math.sin(phase);
      break;
    case 'float':
      o.y = -unit * 0.03 * intensity * Math.sin(phase);
      break;
    case 'spin':
      o.rotation = 360 * (t / Math.max(0.05, period)) * intensity;
      break;
    case 'wiggle':
      o.rotation = 12 * intensity * Math.sin(phase * 2);
      break;
    case 'bounce':
      o.y = -unit * 0.07 * intensity * Math.abs(Math.sin(phase / 2));
      break;
    default:
      break;
  }
  return o;
}

function combine(a: LayerOffsets, b: LayerOffsets): LayerOffsets {
  return {
    x: a.x + b.x,
    y: a.y + b.y,
    scale: a.scale * b.scale,
    rotation: a.rotation + b.rotation,
    opacity: a.opacity * b.opacity,
  };
}

/** Moment (seconds) an entrance finishes; 0 when the layer has none. */
export function entranceEnd(anim: LayerAnimation): number {
  return anim.in && anim.in.preset !== 'none' ? anim.in.delay + anim.in.duration : 0;
}

/** Moment (seconds) an exit begins, anchored to the end of the page. */
export function exitStart(anim: LayerAnimation, pageDuration: number): number {
  if (!anim.out || anim.out.preset === 'none') return Number.POSITIVE_INFINITY;
  return Math.max(0, pageDuration - anim.out.delay - anim.out.duration);
}

/** Visual offsets of one layer at timeline position `t` (seconds). */
export function evaluateAnimation(anim: LayerAnimation, t: number, ctx: EvalContext): LayerOffsets {
  const unit = Math.max(1, Math.min(ctx.width, ctx.height));
  let result: LayerOffsets = { ...NEUTRAL_OFFSETS };

  const entrance = anim.in;
  if (entrance && entrance.preset !== 'none') {
    const intensity = entrance.intensity / 100;
    const p = clamp01((t - entrance.delay) / Math.max(0.01, entrance.duration));
    if (p < 1) {
      // Before the delay ends the layer waits in its hidden / offset state.
      result = combine(result, inOffsets(entrance.preset, applyEasing(entrance.easing, p), p, intensity, unit));
    }
  }

  const loop = anim.loop;
  if (loop && loop.preset !== 'none') {
    const loopStart = entranceEnd(anim);
    if (t > loopStart) {
      result = combine(result, loopOffsets(loop.preset, t - loopStart, loop.duration, loop.intensity / 100, unit));
    }
  }

  const exit = anim.out;
  if (exit && exit.preset !== 'none') {
    const start = exitStart(anim, ctx.pageDuration);
    if (t >= start) {
      const p = clamp01((t - start) / Math.max(0.01, exit.duration));
      result = combine(result, outOffsets(exit.preset, applyEasing(exit.easing, p), exit.intensity / 100, unit));
    }
  }

  result.opacity = clamp01(result.opacity);
  return result;
}

export function isNeutral(o: LayerOffsets): boolean {
  return o.x === 0 && o.y === 0 && o.scale === 1 && o.rotation === 0 && o.opacity === 1;
}
