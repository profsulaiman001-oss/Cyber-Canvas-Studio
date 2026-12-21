/**
 * Rich text animation math (Animation Phase 5A).
 *
 * Pure geometry and timing, no canvas and no Fabric: lib/textFxRender.ts reads
 * a text layer's glyph boxes into the plain shapes below, this file turns them
 * into reveal units and works out how each unit looks at a given moment, and
 * the renderer paints that. Nothing here can change a layer.
 *
 * All coordinates are the layer's own local, centre-origin pixels (the same
 * space Fabric draws a text layer in), so the result follows the layer's
 * position, scale and rotation for free.
 */
import {
  applyEasing,
  type TextFxState,
  type TextUnit,
} from '@/lib/animation';

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One grapheme: `left` is where its box starts, `advance` how far the pen moves, `width` the glyph itself. */
export interface TextGlyph {
  ch: string;
  left: number;
  advance: number;
  width: number;
}

export interface TextLineGeometry {
  /** Top of the line band. */
  top: number;
  height: number;
  glyphs: TextGlyph[];
}

export interface TextGeometry {
  lines: TextLineGeometry[];
  /** The layer's visible box (including stroke and curved growth) before padding. */
  box: Rect;
  /** Extra room around `box` for shadows, strokes and 3D depth. */
  pad: number;
  /** About one em in local px; effect distances are fractions of it. */
  refSize: number;
}

/** A piece of text that animates as one: a character, a word or a line. */
export interface TextUnitBox {
  index: number;
  line: number;
  /**
   * The slice of the layer that belongs to this unit. Slices of all units tile
   * the padded region exactly, so a fully revealed layer is pixel-identical to
   * the resting one (shadows and strokes belong to the nearest unit).
   */
  slice: Rect;
  /** The unit's line band across its slice (the invisible mask line of Word slide up). */
  band: Rect;
  /** The glyphs' own horizontal extent; used to place the typewriter cursor. */
  realX0: number;
  realX1: number;
  /** Scaling anchor. */
  cx: number;
  cy: number;
}

export interface TextFxLayout {
  /** The padded region everything is drawn inside. */
  region: Rect;
  units: TextUnitBox[];
  refSize: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const isSpace = (ch: string) => /^\s+$/.test(ch);

export function padRect(box: Rect, pad: number): Rect {
  return { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad };
}

interface GlyphGroup {
  first: TextGlyph;
  last: TextGlyph;
}

/** Splits one line into the groups that animate together for `by`. Spaces never form a group. */
function groupLine(glyphs: readonly TextGlyph[], by: TextUnit): GlyphGroup[] {
  const groups: GlyphGroup[] = [];
  if (by === 'char') {
    for (const g of glyphs) if (!isSpace(g.ch)) groups.push({ first: g, last: g });
    return groups;
  }
  if (by === 'line') {
    const visible = glyphs.filter((g) => !isSpace(g.ch));
    if (visible.length > 0) groups.push({ first: visible[0], last: visible[visible.length - 1] });
    return groups;
  }
  let current: GlyphGroup | null = null;
  for (const g of glyphs) {
    if (isSpace(g.ch)) {
      current = null;
      continue;
    }
    if (current) current.last = g;
    else {
      current = { first: g, last: g };
      groups.push(current);
    }
  }
  return groups;
}

/** Builds the reveal units of a layer, in reading order. */
export function buildTextFxLayout(geo: TextGeometry, by: TextUnit | null): TextFxLayout {
  const region = padRect(geo.box, geo.pad);
  const unitBy: TextUnit = by ?? 'line';
  const units: TextUnitBox[] = [];
  const lastLine = geo.lines.length - 1;

  geo.lines.forEach((line, li) => {
    const groups = groupLine(line.glyphs, unitBy);
    if (groups.length === 0) return;
    const bandTop = line.top;
    const bandBottom = line.top + line.height;
    const sliceY0 = li === 0 ? region.y0 : bandTop;
    const sliceY1 = li === lastLine ? region.y1 : bandBottom;
    groups.forEach((group, gi) => {
      const advStart = group.first.left;
      const advEnd = group.last.left + group.last.advance;
      const prev = gi > 0 ? groups[gi - 1] : null;
      const next = gi < groups.length - 1 ? groups[gi + 1] : null;
      const x0 = prev ? (prev.last.left + prev.last.advance + advStart) / 2 : region.x0;
      const x1 = next ? (advEnd + next.first.left) / 2 : region.x1;
      const realX0 = group.first.left;
      const realX1 = group.last.left + Math.max(group.last.width, 0);
      units.push({
        index: units.length,
        line: li,
        slice: { x0, y0: sliceY0, x1, y1: sliceY1 },
        band: { x0, y0: bandTop, x1, y1: bandBottom },
        realX0,
        realX1,
        cx: (realX0 + realX1) / 2,
        cy: (bandTop + bandBottom) / 2,
      });
    });
  });
  return { region, units, refSize: geo.refSize };
}

/** A single unit covering the whole padded box: the fallback when glyph boxes cannot be read. */
export function wholeLayout(box: Rect, pad: number, refSize: number): TextFxLayout {
  const region = padRect(box, pad);
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  return {
    region,
    refSize,
    units: [{
      index: 0,
      line: 0,
      slice: region,
      band: { x0: region.x0, y0: box.y0, x1: region.x1, y1: box.y1 },
      realX0: box.x0,
      realX1: box.x1,
      cx,
      cy,
    }],
  };
}

/* ── Timing of the unit-by-unit effects ─────────────────────────────── */
/** Share of the whole duration one unit's own motion takes; the rest is the stagger across all units. */
export function unitFraction(preset: TextFxState['preset']): number {
  switch (preset) {
    case 'wordFade': return 0.5;
    case 'wordPop': return 0.45;
    case 'wordSlideUp': return 0.5;
    case 'charCascade': return 0.35;
    default: return 1;
  }
}

/** Raw 0 - 1 progress of unit `i` of `n` while the whole effect is at `progress`. */
export function unitProgress(i: number, n: number, progress: number, preset: TextFxState['preset']): number {
  const f = n <= 1 ? 1 : unitFraction(preset);
  const step = n > 1 ? (1 - f) / (n - 1) : 0;
  return clamp01((progress - i * step) / f);
}

export interface UnitFxState {
  /** Not on screen yet. */
  hidden: boolean;
  /** Finished: drawn exactly as at rest. */
  neutral: boolean;
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  /** Clipped to its line band (Word slide up). */
  mask: boolean;
  /** 0 - 1: how far the mask may grow beyond the band, so shadows are not cut at the very end. */
  maskRamp: number;
}

const HIDDEN: UnitFxState = { hidden: true, neutral: false, alpha: 0, dx: 0, dy: 0, scale: 1, mask: false, maskRamp: 0 };
const NEUTRAL: UnitFxState = { hidden: false, neutral: true, alpha: 1, dx: 0, dy: 0, scale: 1, mask: false, maskRamp: 1 };

/** How one unit looks for Word fade, Word pop, Word slide up and Char cascade. */
export function unitFxState(fx: TextFxState, unit: TextUnitBox, i: number, n: number): UnitFxState {
  const raw = unitProgress(i, n, fx.progress, fx.preset);
  if (raw <= 0) return HIDDEN;
  if (raw >= 1) return NEUTRAL;
  const e = applyEasing(fx.easing, raw);
  const eClamped = clamp01(e);
  const I = fx.intensity;
  const bandHeight = Math.max(1, unit.band.y1 - unit.band.y0);
  switch (fx.preset) {
    case 'wordFade':
      return { ...NEUTRAL, neutral: false, alpha: eClamped, maskRamp: 0 };
    case 'wordPop':
      return {
        ...NEUTRAL,
        neutral: false,
        alpha: clamp01(raw * 4),
        // The spring easing overshoots 1, which gives the subtle pop past full size.
        scale: Math.max(0.05, 1 - 0.65 * I * (1 - e)),
        maskRamp: 0,
      };
    case 'wordSlideUp':
      return {
        ...NEUTRAL,
        neutral: false,
        dy: bandHeight * (0.35 + 0.65 * I) * (1 - eClamped),
        mask: true,
        maskRamp: clamp01((eClamped - 0.6) / 0.4),
      };
    case 'charCascade':
      return {
        ...NEUTRAL,
        neutral: false,
        alpha: clamp01(e * 1.4),
        dy: -bandHeight * 0.7 * I * (1 - eClamped),
        scale: 1 - 0.18 * I * (1 - eClamped),
        maskRamp: 0,
      };
    default:
      return NEUTRAL;
  }
}

/** How many of `n` typewriter units are on screen. */
export function typewriterCount(fx: TextFxState, n: number): number {
  return Math.min(n, Math.max(0, Math.floor(clamp01(fx.eased) * (n + 1))));
}

/** Blinking cursor: on for a bit more than half of every 0.55 s. */
export function cursorVisible(time: number): boolean {
  const cycle = 0.55;
  return (Math.max(0, time) % cycle) / cycle < 0.62;
}

/* ── Glitch in ──────────────────────────────────────────────────────── */
/** Deterministic noise in 0 - 1, so a frame looks the same in the preview and in an export. */
export function hash01(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7 + 1.234) * 43758.5453123;
  return v - Math.floor(v);
}

export const GLITCH_BANDS = 4;
export const GLITCH_FPS = 24;

export interface GlitchFrame {
  /** Opacity of the whole layer, with the odd dropped frame. */
  alpha: number;
  /** Horizontal shift of each horizontal band, local px. */
  bandShift: number[];
  /** Offset of the red / cyan ghosts, local px. */
  splitX: number;
  splitY: number;
  /** Opacity of the ghosts. */
  ghostAlpha: number;
}

/**
 * One frame of the glitch. It is quick and subtle: a few thin bands slide
 * sideways and two colour ghosts split, all shrinking to nothing as the effect
 * locks into place.
 */
export function glitchFrame(fx: TextFxState, refSize: number): GlitchFrame {
  const lock = clamp01(fx.eased);
  const frame = Math.floor(fx.time * GLITCH_FPS);
  const calm = Math.pow(1 - lock, 1.5);
  const amp = refSize * 0.16 * fx.intensity * calm;
  const bandShift: number[] = [];
  for (let b = 0; b < GLITCH_BANDS; b += 1) {
    const jump = hash01(frame, b + 1) > 0.35 ? 1 : 0.25;
    bandShift.push((hash01(frame, b + 17) - 0.5) * 2 * amp * jump);
  }
  const dropped = hash01(frame, 7) < 0.22 * (1 - lock);
  const alpha = clamp01((0.35 + 0.65 * clamp01(lock * 1.6)) * (dropped ? 0.65 : 1));
  const sign = hash01(frame, 99) > 0.5 ? 1 : -1;
  return {
    alpha,
    bandShift,
    splitX: sign * amp * 0.55,
    splitY: (hash01(frame, 41) - 0.5) * amp * 0.3,
    ghostAlpha: 0.55 * calm,
  };
}
