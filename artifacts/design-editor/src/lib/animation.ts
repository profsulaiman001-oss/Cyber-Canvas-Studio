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
export type CoreInPreset =
  | 'none' | 'fadeIn' | 'pop' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'zoomIn' | 'rotateIn';
/**
 * Rich text entrances (Animation Phase 5A). They are only offered for text layers
 * and are evaluated as a temporary render-time effect (see lib/textFx.ts and
 * lib/textFxRender.ts): the layer's text, coordinates and fonts are never touched.
 */
export type TextInPreset =
  | 'typewriter' | 'wordFade' | 'wordPop' | 'wordSlideUp' | 'charCascade' | 'blurReveal' | 'splitReveal' | 'glitchIn';
export type InPreset = CoreInPreset | TextInPreset;
/** What a text effect steps through: single characters, words or lines. */
export type TextUnit = 'char' | 'word' | 'line';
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
  /** Text presets only (Phase 5A): the unit the effect steps through. Absent = the preset's default. */
  by?: TextUnit;
  /** Typewriter only (Phase 5A): show the blinking cursor. Absent = on. */
  cursor?: boolean;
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

/**
 * One custom keyframe (Animation Phase 3). Values are ABSOLUTE design-space
 * values, captured from the layer when the keyframe was added: `x` / `y` are
 * the layer's centre point in design px, `scaleX` / `scaleY` its Fabric scale,
 * `angle` degrees and `opacity` 0 - 1. Every value is optional, so each property
 * forms its own track: it only interpolates between the keyframes that define it.
 * `easing` shapes the segment that STARTS at this keyframe.
 */
export interface Keyframe {
  id: string;
  /** Seconds from the start of the page. */
  time: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  angle?: number;
  opacity?: number;
  easing?: AnimationEasing;
}

export type KeyframeProp = 'x' | 'y' | 'scaleX' | 'scaleY' | 'angle' | 'opacity';
export const KEYFRAME_PROPS: readonly KeyframeProp[] = ['x', 'y', 'scaleX', 'scaleY', 'angle', 'opacity'];

export interface LayerAnimation {
  in?: InAnimation;
  loop?: LoopAnimation;
  out?: OutAnimation;
  /** Optional custom keyframes, sorted by time. Absent on every pre-Phase-3 layer. */
  keyframes?: Keyframe[];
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
export const KEYFRAME_MAX_COUNT = 64;
export const KEYFRAME_TIME_STEP = 0.01;
/** Keyframes closer than this are treated as the same moment. */
export const KEYFRAME_MERGE_EPSILON = 0.02;
export const DEFAULT_KEYFRAME_EASING: AnimationEasing = 'easeInOut';

export const SECTION_LABELS: Record<AnimationSection, string> = { in: 'In', loop: 'Loop', out: 'Out' };

export const IN_PRESETS: { id: CoreInPreset; label: string }[] = [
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

/** Text layer entrances (Phase 5A), shown as their own `Text` group in the Animation Studio. */
export const TEXT_IN_PRESETS: { id: TextInPreset; label: string }[] = [
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'wordFade', label: 'Word fade' },
  { id: 'wordPop', label: 'Word pop' },
  { id: 'wordSlideUp', label: 'Word slide up' },
  { id: 'charCascade', label: 'Char cascade' },
  { id: 'blurReveal', label: 'Blur reveal' },
  { id: 'splitReveal', label: 'Split reveal' },
  { id: 'glitchIn', label: 'Glitch in' },
];

/** Every entrance id that can be stored, regular and text. */
export const ALL_IN_PRESETS: { id: InPreset; label: string }[] = [...IN_PRESETS, ...TEXT_IN_PRESETS];

export const TEXT_UNITS: { id: TextUnit; label: string }[] = [
  { id: 'char', label: 'Char' },
  { id: 'word', label: 'Word' },
  { id: 'line', label: 'Line' },
];

/** Text presets that step through units, with the units they offer and the default one. */
export const TEXT_PRESET_UNITS: Partial<Record<TextInPreset, { units: readonly TextUnit[]; default: TextUnit }>> = {
  typewriter: { units: ['char', 'word', 'line'], default: 'char' },
  wordFade: { units: ['char', 'word', 'line'], default: 'word' },
  wordPop: { units: ['char', 'word', 'line'], default: 'word' },
  wordSlideUp: { units: ['char', 'word', 'line'], default: 'word' },
  charCascade: { units: ['char', 'word', 'line'], default: 'char' },
};

const TEXT_PRESET_IDS: readonly string[] = TEXT_IN_PRESETS.map((p) => p.id);

export function isTextPreset(preset: unknown): preset is TextInPreset {
  return typeof preset === 'string' && TEXT_PRESET_IDS.includes(preset);
}

/** The `By` choices of a preset, or null when it has none (whole-layer effects). */
export function textUnitsFor(preset: string): readonly TextUnit[] | null {
  return isTextPreset(preset) ? TEXT_PRESET_UNITS[preset]?.units ?? null : null;
}

export function defaultTextUnit(preset: string): TextUnit | null {
  return isTextPreset(preset) ? TEXT_PRESET_UNITS[preset]?.default ?? null : null;
}

/** True for the layers the Text preset group is offered for. */
export function isTextLayer(obj: { type?: string } | null | undefined): boolean {
  const type = String(obj?.type ?? '').toLowerCase().replace(/[-_\s]/g, '');
  return type === 'itext' || type === 'text' || type === 'textbox';
}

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
  const list = section === 'in' ? ALL_IN_PRESETS : PRESETS_BY_SECTION[section];
  return list.find((p) => p.id === preset)?.label ?? 'None';
}

/** Pop and Word pop use the springy curve they are designed for; Typewriter steps at an even pace. */
export function defaultEasingFor(preset: string): AnimationEasing {
  if (preset === 'pop' || preset === 'wordPop') return 'spring';
  if (preset === 'typewriter') return 'linear';
  return 'easeOut';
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
  const out: InAnimation = {
    preset: oneOf(raw.preset, ALL_IN_PRESETS.map((p) => p.id), 'none'),
    duration: num(raw.duration, d.duration, ANIM_DURATION_MIN, ANIM_DURATION_MAX),
    delay: num(raw.delay, d.delay, ANIM_DELAY_MIN, ANIM_DELAY_MAX),
    easing: oneOf(raw.easing, EASING_IDS, d.easing),
    intensity: num(raw.intensity, d.intensity, ANIM_INTENSITY_MIN, ANIM_INTENSITY_MAX),
  };
  // Phase 5A fields are optional and only kept where they mean something, so every older file reads exactly as before.
  const units = textUnitsFor(out.preset);
  if (units && typeof raw.by === 'string' && (units as readonly string[]).includes(raw.by)) out.by = raw.by as TextUnit;
  if (out.preset === 'typewriter' && typeof raw.cursor === 'boolean') out.cursor = raw.cursor;
  return out;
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

function optNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Defensive read of `animation.keyframes`: drops damaged entries, sorts by time, keeps ids unique. */
function readKeyframes(raw: unknown): Keyframe[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const list: Keyframe[] = [];
  raw.slice(0, KEYFRAME_MAX_COUNT).forEach((item, index) => {
    if (!isRecord(item)) return;
    const time = optNum(item.time);
    if (time === undefined) return;
    const frame: Keyframe = { id: '', time: num(time, 0, 0, PAGE_DURATION_MAX) };
    let id = typeof item.id === 'string' && item.id ? item.id : `kf_${index}`;
    while (seen.has(id)) id = `${id}_`;
    seen.add(id);
    frame.id = id;
    for (const prop of KEYFRAME_PROPS) {
      const v = optNum(item[prop]);
      if (v !== undefined) frame[prop] = prop === 'opacity' ? clamp01(v) : v;
    }
    if (typeof item.easing === 'string' && (EASING_IDS as readonly string[]).includes(item.easing)) {
      frame.easing = item.easing as AnimationEasing;
    }
    list.push(frame);
  });
  if (list.length === 0) return undefined;
  list.sort((a, b) => a.time - b.time);
  return list;
}

/** Defensive read: a layer without (or with a damaged) `animation` yields `{}`. */
export function normalizeAnimation(raw: unknown): LayerAnimation {
  if (!isRecord(raw)) return {};
  const out: LayerAnimation = {};
  const inCfg = readIn(raw.in);
  const loopCfg = readLoop(raw.loop);
  const outCfg = readOut(raw.out);
  const keyframes = readKeyframes(raw.keyframes);
  if (inCfg) out.in = inCfg;
  if (loopCfg) out.loop = loopCfg;
  if (outCfg) out.out = outCfg;
  if (keyframes) out.keyframes = keyframes;
  return out;
}

export function readLayerAnimation(obj: unknown): LayerAnimation {
  return normalizeAnimation(isRecord(obj) ? obj.animation : undefined);
}

export function hasKeyframes(anim: LayerAnimation): boolean {
  return (anim.keyframes?.length ?? 0) > 0;
}

export function hasActiveAnimation(anim: LayerAnimation): boolean {
  return (anim.in?.preset ?? 'none') !== 'none'
    || (anim.loop?.preset ?? 'none') !== 'none'
    || (anim.out?.preset ?? 'none') !== 'none'
    || hasKeyframes(anim);
}

/**
 * Store (or clear) a layer's animation. Sections set to `none` are dropped and
 * a layer with nothing left (no presets and no keyframes) loses the property, so
 * untouched layers keep serializing exactly as before.
 */
export function writeLayerAnimation(obj: object, anim: LayerAnimation): void {
  const target = obj as AnyRecord;
  const next: LayerAnimation = {};
  if (anim.in && anim.in.preset !== 'none') next.in = anim.in;
  if (anim.loop && anim.loop.preset !== 'none') next.loop = anim.loop;
  if (anim.out && anim.out.preset !== 'none') next.out = anim.out;
  if (anim.keyframes && anim.keyframes.length > 0) next.keyframes = anim.keyframes;
  if (next.in || next.loop || next.out || next.keyframes) target.animation = next;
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

/* ── Text effects (Animation Phase 5A) ──────────────────────────────── */
/**
 * What the text renderer needs to draw one frame of a text entrance. It is a
 * temporary description attached to a layer only while a frame is painted
 * (lib/animationPlayer.ts sets and clears it); the layer's text string,
 * coordinates and font properties are never read back or changed by it.
 */
export interface TextFxState {
  preset: TextInPreset;
  /** The unit the effect steps through; null for whole-layer effects. */
  by: TextUnit | null;
  /** Linear progress of the whole entrance, 0 - 1. */
  progress: number;
  /** `progress` after the entrance's easing. */
  eased: number;
  easing: AnimationEasing;
  /** 0.1 - 1. */
  intensity: number;
  /** Seconds since the entrance started (never negative); drives the cursor blink and glitch frames. */
  time: number;
  cursor: boolean;
}

/** The text effect of a layer at timeline position `t`, or null when none is on screen (not a text preset, or finished). */
export function evaluateTextFx(anim: LayerAnimation, t: number): TextFxState | null {
  const cfg = anim.in;
  if (!cfg || !isTextPreset(cfg.preset)) return null;
  const raw = (t - cfg.delay) / Math.max(0.01, cfg.duration);
  if (raw >= 1) return null;
  const progress = clamp01(raw);
  const units = textUnitsFor(cfg.preset);
  const by = units ? (cfg.by && units.includes(cfg.by) ? cfg.by : defaultTextUnit(cfg.preset)) : null;
  return {
    preset: cfg.preset,
    by,
    progress,
    eased: applyEasing(cfg.easing, progress),
    easing: cfg.easing,
    intensity: cfg.intensity / 100,
    time: Math.max(0, t - cfg.delay),
    cursor: cfg.preset === 'typewriter' ? cfg.cursor !== false : false,
  };
}

/* ── Choosing presets & the instant mini-preview (Phase 5A) ─────────── */
export interface SectionPatch {
  preset?: string;
  duration?: number;
  delay?: number;
  easing?: AnimationEasing;
  intensity?: number;
  by?: TextUnit | undefined;
  cursor?: boolean | undefined;
}

/**
 * The fields that change when `preset` is picked for a section whose current
 * settings are `current`. The Animation Studio writes it on a click and the
 * hover / tap mini-preview plays it, so a preview is exactly what a pick gives.
 * Keys set to `undefined` are removed by `applyPatch`.
 */
export function presetPatch(
  section: AnimationSection,
  current: InAnimation | LoopAnimation | OutAnimation | undefined,
  preset: string,
): SectionPatch {
  const patch: SectionPatch = { preset };
  if (section !== 'loop') {
    const easing = current && 'easing' in current ? current.easing : 'easeOut';
    const next = defaultEasingFor(preset);
    if (next !== 'easeOut') patch.easing = next;
    else if (current && defaultEasingFor(current.preset) !== 'easeOut' && easing === defaultEasingFor(current.preset)) patch.easing = next;
  }
  if (section === 'in') {
    patch.by = defaultTextUnit(preset) ?? undefined;
    patch.cursor = undefined;
    // Keep a unit the person already chose when the new preset offers it too.
    const kept = current && 'by' in current ? current.by : undefined;
    const units = textUnitsFor(preset);
    if (kept && units && units.includes(kept)) patch.by = kept;
  }
  return patch;
}

/** Merges a patch into a section config; `undefined` values delete the key. */
export function applyPatch<T extends object>(base: T, patch: SectionPatch): T {
  const merged = { ...base, ...patch } as Record<string, unknown>;
  for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
  return merged as T;
}

/** The longest a hover / tap preview of one preset runs; longer animations are shortened, not cut. */
export const MINI_PREVIEW_MAX_DURATION = 1.6;

export interface MiniPreview {
  /** A throw-away animation holding only the previewed section. It is never stored on a layer. */
  animation: LayerAnimation;
  /** Seconds the preview runs. */
  length: number;
  /** Page length to evaluate it against (an exit is anchored to the end of this). */
  pageDuration: number;
}

/** Builds the short preview of one section config, or null for `none`. */
export function buildMiniPreview(section: AnimationSection, cfg: InAnimation | LoopAnimation | OutAnimation): MiniPreview | null {
  if (cfg.preset === 'none') return null;
  if (section === 'in') {
    const duration = Math.min(cfg.duration, MINI_PREVIEW_MAX_DURATION);
    const length = duration + 0.2;
    return { animation: { in: { ...(cfg as InAnimation), duration, delay: 0 } }, length, pageDuration: length };
  }
  if (section === 'out') {
    const duration = Math.min(cfg.duration, MINI_PREVIEW_MAX_DURATION);
    const lead = 0.4;
    const length = lead + duration + 0.1;
    return { animation: { out: { ...(cfg as OutAnimation), duration, delay: 0.1 } }, length, pageDuration: length };
  }
  const duration = Math.min(cfg.duration, 1.2);
  const length = Math.min(2.4, duration * 1.75);
  return { animation: { loop: { ...(cfg as LoopAnimation), duration } }, length, pageDuration: length };
}

/* ── Keyframes (Animation Phase 3) ──────────────────────────────────── */
/** Absolute values a layer's keyframes want at one moment; only defined tracks are present. */
export type KeyframeValues = Partial<Record<KeyframeProp, number>>;

/** Moment (seconds) of the last keyframe; 0 when the layer has none. */
export function keyframeEnd(anim: LayerAnimation): number {
  const list = anim.keyframes;
  return list && list.length > 0 ? list[list.length - 1].time : 0;
}

/**
 * Interpolates every keyframe track at time `t`. Each property uses only the
 * keyframes that define it, holds its first value before them and its last
 * value after them, and eases each segment with the easing of the keyframe that
 * starts it. Returns `null` when there is nothing to apply.
 */
export function evaluateKeyframes(frames: readonly Keyframe[] | undefined, t: number): KeyframeValues | null {
  if (!frames || frames.length === 0) return null;
  let result: KeyframeValues | null = null;
  for (const prop of KEYFRAME_PROPS) {
    let before: Keyframe | null = null;
    let value: number | undefined;
    let first = true;
    for (const frame of frames) {
      const v = frame[prop];
      if (v === undefined) continue;
      if (first) {
        first = false;
        value = v;
        if (t <= frame.time) break;
        before = frame;
        continue;
      }
      // `before` is the last defined keyframe at or before t; `frame` is the next one.
      if (t < frame.time) {
        const a = before as Keyframe;
        const span = Math.max(1e-6, frame.time - a.time);
        const e = applyEasing(a.easing ?? DEFAULT_KEYFRAME_EASING, (t - a.time) / span);
        const from = a[prop] as number;
        value = from + (v - from) * e;
        before = null;
        break;
      }
      before = frame;
      value = v;
    }
    if (value === undefined) continue;
    if (!result) result = {};
    result[prop] = prop === 'opacity' ? clamp01(value) : value;
  }
  return result;
}

export function newKeyframeId(): string {
  return `kf_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const snapKeyframeTime = (t: number, max = PAGE_DURATION_MAX): number =>
  Math.min(max, Math.max(0, Math.round(t / KEYFRAME_TIME_STEP) * KEYFRAME_TIME_STEP));

/** Adds a keyframe, or refreshes the one already at that moment. Returns the new list and the frame's id. */
export function upsertKeyframe(
  frames: readonly Keyframe[] | undefined,
  frame: Omit<Keyframe, 'id'>,
): { frames: Keyframe[]; id: string } {
  const list = [...(frames ?? [])];
  const existing = list.findIndex((k) => Math.abs(k.time - frame.time) < KEYFRAME_MERGE_EPSILON);
  if (existing >= 0) {
    const merged: Keyframe = { ...list[existing], ...frame, id: list[existing].id, time: list[existing].time };
    list[existing] = merged;
    return { frames: list, id: merged.id };
  }
  if (list.length >= KEYFRAME_MAX_COUNT) return { frames: list, id: list[list.length - 1]?.id ?? '' };
  const created: Keyframe = { ...frame, id: newKeyframeId() };
  list.push(created);
  list.sort((a, b) => a.time - b.time);
  return { frames: list, id: created.id };
}

export function patchKeyframe(frames: readonly Keyframe[], id: string, patch: Partial<Omit<Keyframe, 'id'>>): Keyframe[] {
  const list = frames.map((k) => (k.id === id ? { ...k, ...patch } : k));
  list.sort((a, b) => a.time - b.time);
  return list;
}

export function removeKeyframe(frames: readonly Keyframe[], id: string): Keyframe[] {
  return frames.filter((k) => k.id !== id);
}

/** Replaces a layer's keyframes, leaving In / Loop / Out untouched. An empty list clears them. */
export function writeLayerKeyframes(obj: object, frames: readonly Keyframe[]): void {
  const existing = readLayerAnimation(obj);
  writeLayerAnimation(obj, { ...existing, keyframes: frames.length > 0 ? [...frames] : undefined });
}
