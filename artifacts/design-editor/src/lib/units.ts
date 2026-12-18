/**
 * Document units for the artboard (px / in / mm / cm) and the DPI they are
 * measured at.
 *
 * Layer geometry ALWAYS stays in pixels. Unit + DPI only change how sizes are
 * displayed and typed (rulers, dimension readouts, inspector, Canvas Size).
 *
 * Persistence: like the multi-page block (`spxPages`, see lib/pages.ts) the
 * setting rides inside the ordinary canvas JSON under `spxUnits`, so auto-save,
 * Recents, desktop tabs, backups and `.spx` all carry it without extra wiring.
 * It is only written when it differs from the default, so a plain px design
 * serializes byte-for-byte like before. `.spx` additionally records `unit` and
 * `dpi` as top-level manifest fields (see utils/spxProject.ts).
 */

export type CanvasUnit = 'px' | 'in' | 'mm' | 'cm';

export const CANVAS_UNITS: readonly CanvasUnit[] = ['px', 'in', 'mm', 'cm'];
export const DPI_OPTIONS = [72, 150, 300] as const;
export const DEFAULT_UNIT: CanvasUnit = 'px';
export const DEFAULT_DPI = 300;
export const UNITS_KEY = 'spxUnits';

const MIN_DPI = 1;
const MAX_DPI = 2400;

/** Units per inch. */
const UNITS_PER_INCH: Record<Exclude<CanvasUnit, 'px'>, number> = { in: 1, mm: 25.4, cm: 2.54 };

/** Decimals shown for a length in each unit. */
export const UNIT_DECIMALS: Record<CanvasUnit, number> = { px: 0, in: 3, mm: 2, cm: 3 };

/** Suggested `step` for numeric inputs in each unit. */
export const UNIT_STEP: Record<CanvasUnit, number> = { px: 1, in: 0.01, mm: 0.1, cm: 0.01 };

export interface DocumentUnits {
  unit: CanvasUnit;
  dpi: number;
}

export function isCanvasUnit(value: unknown): value is CanvasUnit {
  return value === 'px' || value === 'in' || value === 'mm' || value === 'cm';
}

export function normalizeDpi(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < MIN_DPI || n > MAX_DPI) return DEFAULT_DPI;
  return Math.round(n);
}

/** px → unit. in: px / dpi · cm: (px / dpi) * 2.54 · mm: (px / dpi) * 25.4 */
export function pxToUnit(px: number, unit: CanvasUnit, dpi: number): number {
  return unit === 'px' ? px : (px / dpi) * UNITS_PER_INCH[unit];
}

/** unit → px (inverse of pxToUnit, not rounded). */
export function unitToPx(value: number, unit: CanvasUnit, dpi: number): number {
  return unit === 'px' ? value : (value / UNITS_PER_INCH[unit]) * dpi;
}

/** A length in px as display text in `unit` (no unit suffix, trailing zeros trimmed). */
export function formatLength(px: number, unit: CanvasUnit, dpi: number, pxDecimals = UNIT_DECIMALS.px): string {
  const decimals = unit === 'px' ? pxDecimals : UNIT_DECIMALS[unit];
  const value = pxToUnit(px, unit, dpi);
  const text = String(parseFloat(value.toFixed(decimals)));
  return text === '-0' ? '0' : text;
}

export function formatLengthWithUnit(px: number, unit: CanvasUnit, dpi: number): string {
  return `${formatLength(px, unit, dpi)} ${unit}`;
}

/** "21 × 29.7 cm" style readout for an artboard. */
export function formatSize(widthPx: number, heightPx: number, unit: CanvasUnit, dpi: number): string {
  return `${formatLength(widthPx, unit, dpi)} × ${formatLength(heightPx, unit, dpi)} ${unit}`;
}

/* ───────────────────────────── persistence ───────────────────────────── */

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDefaultUnits(units: DocumentUnits): boolean {
  return units.unit === DEFAULT_UNIT && units.dpi === DEFAULT_DPI;
}

/** Validate the `spxUnits` block of a canvas JSON. Null when absent or unusable. */
export function readStoredUnits(json: unknown): DocumentUnits | null {
  if (!isRecord(json)) return null;
  const raw = json[UNITS_KEY];
  if (!isRecord(raw)) return null;
  return {
    unit: isCanvasUnit(raw.unit) ? raw.unit : DEFAULT_UNIT,
    dpi: normalizeDpi(raw.dpi),
  };
}

/** The canvas JSON without its `spxUnits` block (what Fabric should load). */
export function stripStoredUnits<T>(json: T): T {
  if (!isRecord(json) || !(UNITS_KEY in json)) return json;
  const { [UNITS_KEY]: _omit, ...rest } = json as Json;
  void _omit;
  return rest as T;
}

/** Adds the block when it differs from the default; otherwise returns the JSON untouched. */
export function attachStoredUnits<T extends Json>(json: T, units: DocumentUnits): T {
  if (isDefaultUnits(units)) return stripStoredUnits(json);
  return { ...json, [UNITS_KEY]: { unit: units.unit, dpi: normalizeDpi(units.dpi) } };
}

/* ───────────────────────────── rulers ───────────────────────────── */

export interface RulerTick {
  /** Position along the axis in design pixels (0 = artboard origin). */
  px: number;
  /** Label in the document unit; empty for minor ticks. */
  label: string;
  major: boolean;
  /** True for the tick at the artboard's far edge (width / height). */
  edge?: boolean;
}

const STEP_MULTIPLIERS = [1, 2, 5];

/** Approximate glyph width of a ruler label (8px type), used to keep labels from colliding. */
const RULER_CHAR_PX = 5;
const RULER_LABEL_PADDING_PX = 18;

/** Smallest "nice" step (1, 2, 5 × 10ⁿ) in `unit` that is at least `minSpacingPx` on screen. */
function niceStep(unit: CanvasUnit, dpi: number, zoom: number, minSpacingPx: number): number {
  const screenPerUnit = Math.max(1e-9, unitToPx(1, unit, dpi) * zoom);
  const minStep = minSpacingPx / screenPerUnit;
  const exponent = Math.floor(Math.log10(minStep));
  for (let e = exponent; e <= exponent + 1; e += 1) {
    for (const m of STEP_MULTIPLIERS) {
      const step = m * 10 ** e;
      if (step >= minStep) return step;
    }
  }
  return 10 ** (exponent + 1);
}

function labelDecimalsFor(step: number): number {
  return Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)));
}

/**
 * Ruler ticks for an artboard side of `lengthPx` design pixels, graduated in
 * the document unit and starting at 0 on the artboard's top-left corner.
 *
 * - Majors are labelled; minors subdivide each major by 5 (or 4 when the major
 *   is a 2 / 20 / 200 … step) when there is room.
 * - The major step adapts to the zoomed on-screen spacing *and* to the widest
 *   label that will be drawn, so a 3000 px side stays legible at any zoom.
 * - When the side is not a whole number of major steps (e.g. 1080 px with a
 *   100 px step) an `edge` tick labelled with the exact length is appended so
 *   the ruler visibly ends at the artboard's right / bottom edge.
 *
 * Only labelling is unit-aware: `px` positions stay in design pixels.
 */
export function buildRulerTicks(
  lengthPx: number,
  zoom: number,
  unit: CanvasUnit,
  dpi: number,
  minLabelSpacingPx = 56,
): RulerTick[] {
  if (!(lengthPx > 0) || !(zoom > 0)) return [];
  const lengthInUnit = pxToUnit(lengthPx, unit, dpi);
  const formatValue = (value: number, decimals: number) => {
    const text = String(parseFloat(value.toFixed(decimals)));
    return text === '-0' ? '0' : text;
  };

  // Widen the step until the widest label (incl. the end value) fits between majors.
  let step = niceStep(unit, dpi, zoom, minLabelSpacingPx);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const decimals = labelDecimalsFor(step);
    const lastMajor = Math.floor(lengthInUnit / step + 1e-9) * step;
    const widest = Math.max(
      formatValue(lastMajor, decimals).length,
      formatLength(lengthPx, unit, dpi).length,
    );
    const needed = widest * RULER_CHAR_PX + RULER_LABEL_PADDING_PX;
    if (unitToPx(step, unit, dpi) * zoom >= needed) break;
    step = niceStep(unit, dpi, zoom, Math.max(needed, minLabelSpacingPx));
  }

  const majorCount = Math.floor(lengthInUnit / step + 1e-9);
  // Safety cap for absurd zoom/size combinations.
  if (majorCount > 2000) return [];

  const labelDecimals = labelDecimalsFor(step);
  const mantissa = Math.round(step / 10 ** Math.floor(Math.log10(step) + 1e-9));
  const subdivisions = mantissa === 2 ? 4 : 5;
  const minorStep = step / subdivisions;
  const minorScreen = unitToPx(minorStep, unit, dpi) * zoom;
  const showMinor = minorScreen >= 6;

  const ticks: RulerTick[] = [];
  for (let i = 0; i <= majorCount; i += 1) {
    const value = i * step;
    ticks.push({
      px: unitToPx(value, unit, dpi),
      label: formatValue(value, labelDecimals),
      major: true,
    });
    if (showMinor) {
      for (let s = 1; s < subdivisions; s += 1) {
        const minorValue = value + s * minorStep;
        if (minorValue > lengthInUnit + 1e-9) break;
        ticks.push({ px: unitToPx(minorValue, unit, dpi), label: '', major: false });
      }
    }
  }

  // Far-edge tick so the ruler ends exactly at width / height.
  const lastMajorTick = ticks.filter((t) => t.major)[majorCount];
  if (lastMajorTick && lengthPx - lastMajorTick.px > 1e-6) {
    const endLabel = formatLength(lengthPx, unit, dpi);
    const gapScreen = (lengthPx - lastMajorTick.px) * zoom;
    const needed = (lastMajorTick.label.length + endLabel.length) * RULER_CHAR_PX + 10;
    // The last major label reads rightwards, the edge label leftwards: drop the former if they'd touch.
    if (gapScreen < needed && majorCount > 0) lastMajorTick.label = '';
    ticks.push({ px: lengthPx, label: endLabel, major: true, edge: true });
  }
  return ticks;
}
