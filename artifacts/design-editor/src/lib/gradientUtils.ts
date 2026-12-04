/**
 * Shared, dependency-free gradient helpers.
 *
 * Every gradient surface in Spiexel (Color Studio, Canvas Background dialog,
 * the stop bar, the live preview, Fabric object fills, the canvas background
 * and the Angular pattern renderer) goes through these helpers so they all
 * agree on:
 *   - stop ordering / clamping  (stops are ALWAYS sorted by offset, 0..1)
 *   - colour interpolation      (alpha-weighted "premultiplied" sRGB blend)
 *   - dense stop expansion      (CSS and canvas gradients render identically)
 */
import { parseColor, formatRgba } from '@/components/editor/colorUtils';

export interface GradientStop { offset: number; color: string }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Offsets closer than this are considered the same position. */
const EPS = 1e-6;

/** Target spacing (in offset units) of the helper stops used for smoothing. */
const SMOOTH_STEP = 1 / 48;

export const DEFAULT_GRADIENT_STOPS: GradientStop[] = [
  { offset: 0, color: '#00F5FF' },
  { offset: 1, color: '#7B2FFF' },
];

/* ─── Sanitising / ordering ─── */

/**
 * Returns a new, valid, offset-sorted stop list (0..1, finite, ≥ 2 stops).
 * Sorting is stable so stops that share an offset keep their relative order
 * (needed for intentional hard edges).
 */
export function normalizeStops(stops: readonly GradientStop[] | null | undefined): GradientStop[] {
  const clean = (stops ?? [])
    .filter((stop) => stop && Number.isFinite(stop.offset) && typeof stop.color === 'string' && stop.color.length > 0)
    .map((stop, index) => ({ offset: clamp(stop.offset, 0, 1), color: stop.color, index }))
    .sort((a, b) => (a.offset - b.offset) || (a.index - b.index))
    .map(({ offset, color }) => ({ offset, color }));
  if (clean.length >= 2) return clean;
  if (clean.length === 1) {
    return [{ offset: 0, color: clean[0].color }, { offset: 1, color: clean[0].color }];
  }
  return DEFAULT_GRADIENT_STOPS.map((stop) => ({ ...stop }));
}

/** True when the stops are already valid and ordered (cheap guard). */
export function stopsAreNormalized(stops: readonly GradientStop[]): boolean {
  if (stops.length < 2) return false;
  for (let i = 0; i < stops.length; i += 1) {
    const stop = stops[i];
    if (!Number.isFinite(stop.offset) || stop.offset < 0 || stop.offset > 1) return false;
    if (i > 0 && stop.offset < stops[i - 1].offset) return false;
  }
  return true;
}

export interface StopEditResult {
  stops: GradientStop[];
  /** Index of the stop the edit was about, in the NEW (sorted) array. */
  index: number;
}

/**
 * Moves one stop to `offset`. The list is re-sorted immediately so dragging a
 * stop past its neighbours never leaves the array out of order, and the
 * returned index follows the dragged stop to its new position.
 */
export function moveStop(stops: readonly GradientStop[], index: number, offset: number): StopEditResult {
  if (!stops[index]) return { stops: stops.map((stop) => ({ ...stop })), index: 0 };
  const previous = stops[index].offset;
  const nextOffset = clamp(offset, 0, 1);
  const tagged = stops.map((stop, i) => ({
    offset: i === index ? nextOffset : stop.offset,
    color: stop.color,
    moved: i === index,
    order: i,
  }));
  // On an exact tie the dragged stop lands on the side it came from, so it
  // never "jumps over" a neighbour it has merely touched.
  const movedRight = nextOffset >= previous;
  tagged.sort((a, b) => {
    if (Math.abs(a.offset - b.offset) > EPS) return a.offset - b.offset;
    if (a.moved !== b.moved) return a.moved ? (movedRight ? 1 : -1) : (movedRight ? -1 : 1);
    return a.order - b.order;
  });
  return {
    stops: tagged.map(({ offset: o, color }) => ({ offset: o, color })),
    index: Math.max(0, tagged.findIndex((stop) => stop.moved)),
  };
}

/** Inserts a stop at `offset`, coloured by the current gradient at that spot. */
export function insertStop(stops: readonly GradientStop[], offset: number, color?: string): StopEditResult {
  const position = clamp(offset, 0, 1);
  const stopColor = color ?? sampleStopColor(stops, position);
  const tagged = [
    ...stops.map((stop, order) => ({ ...stop, added: false, order })),
    { offset: position, color: stopColor, added: true, order: stops.length },
  ];
  tagged.sort((a, b) => (a.offset - b.offset) || (a.order - b.order));
  return {
    stops: tagged.map(({ offset: o, color: c }) => ({ offset: o, color: c })),
    index: Math.max(0, tagged.findIndex((stop) => stop.added)),
  };
}

/** Removes a stop (never below two). Returns the index that should stay selected. */
export function removeStop(stops: readonly GradientStop[], index: number): StopEditResult {
  if (stops.length <= 2 || !stops[index]) {
    return { stops: stops.map((stop) => ({ ...stop })), index: clamp(index, 0, stops.length - 1) };
  }
  const next = stops.filter((_stop, i) => i !== index).map((stop) => ({ ...stop }));
  return { stops: next, index: Math.min(index, next.length - 1) };
}

/** Mirrors the gradient. The selected stop follows its colour to the new slot. */
export function flipStops(stops: readonly GradientStop[], selected: number): StopEditResult {
  const next = stops
    .map((stop) => ({ offset: 1 - stop.offset, color: stop.color }))
    .reverse(); // reversing keeps equal-offset hard edges in the right order
  return { stops: next, index: clamp(stops.length - 1 - selected, 0, stops.length - 1) };
}

/** Replaces one stop colour without touching order. */
export function setStopColor(stops: readonly GradientStop[], index: number, color: string): GradientStop[] {
  return stops.map((stop, i) => (i === index ? { ...stop, color } : { ...stop }));
}

/* ─── Colour maths (alpha-weighted so transparent stops never go grey) ─── */

interface Rgba { r: number; g: number; b: number; a: number }

function toRgba(color: string): Rgba {
  const parsed = parseColor(color);
  return { r: parsed.red, g: parsed.green, b: parsed.blue, a: parsed.alpha };
}

function blendRgba(first: Rgba, second: Rgba, t: number): Rgba {
  const alpha = first.a + (second.a - first.a) * t;
  if (alpha <= 0) {
    // Fully transparent: keep the hue of the nearer stop so edges stay clean.
    const near = t < 0.5 ? first : second;
    return { r: near.r, g: near.g, b: near.b, a: 0 };
  }
  const weightFirst = first.a * (1 - t);
  const weightSecond = second.a * t;
  const total = weightFirst + weightSecond;
  return {
    r: (first.r * weightFirst + second.r * weightSecond) / total,
    g: (first.g * weightFirst + second.g * weightSecond) / total,
    b: (first.b * weightFirst + second.b * weightSecond) / total,
    a: alpha,
  };
}

/** Colour of the gradient at `position` (0..1). */
export function sampleStopColor(stops: readonly GradientStop[], position: number): string {
  const sorted = normalizeStops(stops);
  const pos = clamp(position, 0, 1);
  if (pos <= sorted[0].offset) return sorted[0].color;
  if (pos >= sorted[sorted.length - 1].offset) return sorted[sorted.length - 1].color;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const first = sorted[i];
    const second = sorted[i + 1];
    if (pos < first.offset || pos > second.offset) continue;
    const span = second.offset - first.offset;
    if (span < EPS) return second.color;
    const mixed = blendRgba(toRgba(first.color), toRgba(second.color), (pos - first.offset) / span);
    return formatRgba({ red: mixed.r, green: mixed.g, blue: mixed.b, alpha: mixed.a });
  }
  return sorted[sorted.length - 1].color;
}

/**
 * Dense, normalized stop list for renderers.
 *
 * CSS gradients interpolate premultiplied alpha while canvas / Fabric
 * gradients interpolate straight (non-premultiplied) alpha, so a gradient that
 * touches a semi-transparent stop looks different in the preview than on the
 * canvas. Inserting helper stops that already contain the alpha-weighted
 * result makes both engines draw the same smooth ramp. Opaque segments are left
 * alone because both engines already agree there.
 */
export function smoothStops(stops: readonly GradientStop[]): GradientStop[] {
  const sorted = normalizeStops(stops);
  const result: GradientStop[] = [sorted[0]];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const first = sorted[i];
    const second = sorted[i + 1];
    const span = second.offset - first.offset;
    if (span > EPS) {
      const a = toRgba(first.color);
      const b = toRgba(second.color);
      if (a.a < 1 || b.a < 1) {
        const steps = Math.min(64, Math.max(2, Math.ceil(span / SMOOTH_STEP)));
        for (let s = 1; s < steps; s += 1) {
          const t = s / steps;
          const mixed = blendRgba(a, b, t);
          result.push({
            offset: first.offset + span * t,
            color: formatRgba({ red: mixed.r, green: mixed.g, blue: mixed.b, alpha: mixed.a }),
          });
        }
      }
    }
    result.push(second);
  }
  return result.map((stop) => ({ offset: stop.offset, color: stop.color }));
}

/** CSS colour-stop list (`red 0%, blue 100%`) built from smoothed stops. */
export function cssStopList(stops: readonly GradientStop[]): string {
  return smoothStops(stops)
    .map((stop) => `${stop.color} ${(stop.offset * 100).toFixed(2)}%`)
    .join(', ');
}

/* ─── Look-up table used by the Angular (conic) renderer ─── */

export const GRADIENT_LUT_SIZE = 2048;

/**
 * RGBA float table (4 values per entry, 0..255, straight alpha 0..255) sampled
 * from the alpha-weighted gradient. Floats are kept so the renderer can dither
 * instead of rounding, which removes visible banding on slow ramps.
 */
export function buildGradientLut(stops: readonly GradientStop[], size = GRADIENT_LUT_SIZE): Float32Array {
  const sorted = normalizeStops(stops);
  const parsed = sorted.map((stop) => toRgba(stop.color));
  const lut = new Float32Array(size * 4);
  let segment = 0;
  for (let i = 0; i < size; i += 1) {
    const position = i / (size - 1);
    while (segment < sorted.length - 2 && position > sorted[segment + 1].offset) segment += 1;
    let r: number; let g: number; let b: number; let a: number;
    if (position <= sorted[0].offset) {
      ({ r, g, b, a } = parsed[0]);
    } else if (position >= sorted[sorted.length - 1].offset) {
      ({ r, g, b, a } = parsed[parsed.length - 1]);
    } else {
      const first = sorted[segment];
      const second = sorted[segment + 1];
      const span = second.offset - first.offset;
      const t = span < EPS ? 1 : clamp((position - first.offset) / span, 0, 1);
      ({ r, g, b, a } = blendRgba(parsed[segment], parsed[segment + 1], t));
    }
    lut[i * 4] = r;
    lut[i * 4 + 1] = g;
    lut[i * 4 + 2] = b;
    lut[i * 4 + 3] = a * 255;
  }
  return lut;
}

/** Stable signature, used for cache keys and cheap equality checks. */
export function gradientSignature(stops: readonly GradientStop[]): string {
  return normalizeStops(stops)
    .map((stop) => `${stop.offset.toFixed(4)}:${stop.color}`)
    .join('|');
}
