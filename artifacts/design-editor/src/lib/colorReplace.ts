/**
 * Pure, offline pixel engine for the Color Eraser & Replacer tool.
 * Works on plain RGBA buffers (ImageData.data) so it runs in the browser,
 * the PWA and the Capacitor WebView with no network or native code.
 */

export type ColorEraserMode = 'erase' | 'replace';

export interface ColorOpParams {
  mode: ColorEraserMode;
  /** 0–100 colour match threshold. */
  tolerance: number;
  /** 0–100 edge feather (0 = hard edge). */
  softness: number;
  /** true = flood-fill connected region only, false = every matching pixel. */
  contiguous: boolean;
  /** Replacement colour (replace mode), #rrggbb. */
  replacement: string;
  /** 0–100 how much of the original light/dark variation is kept (replace mode). */
  shading: number;
  /** 1–100 strength of the effect (100 = full). Optional so older callers keep working. */
  opacity?: number;
}

/** Largest bitmap (pixels) the tool will edit; protects low-memory Android WebViews. */
export const MAX_COLOR_TOOL_PIXELS = 16_000_000;

const MAX_DIST = 765; // normalisation for the weighted RGB distance

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n) || h.length < 6) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

export function isValidHex(value: string): boolean {
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

/** "Redmean" weighted distance – cheap and much closer to perception than plain RGB. */
function distance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function sampleColor(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
): { r: number; g: number; b: number; a: number } {
  const i = (y * width + x) * 4;
  return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
}

/** Thresholds in normalised distance units. */
function thresholds(tolerance: number, softness: number) {
  const t = Math.max(0, Math.min(100, tolerance)) / 100 * 0.5;
  const f = Math.max(0, Math.min(100, softness)) / 100;
  return { outer: t, inner: t * (1 - f) };
}

/**
 * Builds a 0–255 match-weight map. 255 = fully matches the target colour,
 * 0 = untouched, values in between form the feathered edge.
 */
export function buildMask(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  params: Pick<ColorOpParams, 'tolerance' | 'softness' | 'contiguous'>,
): Uint8Array {
  const total = width * height;
  const mask = new Uint8Array(total);
  const si = (seedY * width + seedX) * 4;
  const tr = src[si];
  const tg = src[si + 1];
  const tb = src[si + 2];
  const { outer, inner } = thresholds(params.tolerance, params.softness);
  const span = Math.max(outer - inner, 1e-6);

  const weightAt = (p: number): number => {
    const i = p * 4;
    if (src[i + 3] === 0) return 0;
    const d = distance(src[i], src[i + 1], src[i + 2], tr, tg, tb) / MAX_DIST;
    if (d <= inner) return 255;
    if (d >= outer) return 0;
    const k = 1 - (d - inner) / span;
    return Math.round(k * k * (3 - 2 * k) * 255); // smoothstep
  };

  if (!params.contiguous) {
    for (let p = 0; p < total; p++) mask[p] = weightAt(p);
    return mask;
  }

  // Scanline flood fill over pixels inside the outer threshold.
  const inside = (p: number): boolean => {
    const i = p * 4;
    if (src[i + 3] === 0) return false;
    return distance(src[i], src[i + 1], src[i + 2], tr, tg, tb) / MAX_DIST <= outer;
  };
  const visited = new Uint8Array(total);
  const stack: number[] = [seedX, seedY];
  while (stack.length) {
    const y = stack.pop() as number;
    const x0 = stack.pop() as number;
    let x = x0;
    const row = y * width;
    while (x >= 0 && !visited[row + x] && inside(row + x)) x--;
    x++;
    let spanUp = false;
    let spanDown = false;
    while (x < width && !visited[row + x] && inside(row + x)) {
      visited[row + x] = 1;
      mask[row + x] = weightAt(row + x);
      if (y > 0) {
        const up = (y - 1) * width + x;
        if (!spanUp && !visited[up] && inside(up)) { stack.push(x, y - 1); spanUp = true; }
        else if (spanUp && (visited[up] || !inside(up))) spanUp = false;
      }
      if (y < height - 1) {
        const dn = (y + 1) * width + x;
        if (!spanDown && !visited[dn] && inside(dn)) { stack.push(x, y + 1); spanDown = true; }
        else if (spanDown && (visited[dn] || !inside(dn))) spanDown = false;
      }
      x++;
    }
  }
  return mask;
}

/** Writes the edited pixels into `out` (same length as `src`). */
export function applyColorOp(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  params: ColorOpParams,
): void {
  out.set(src);
  const mask = buildMask(src, width, height, seedX, seedY, params);
  const total = width * height;
  const strength = Math.max(0, Math.min(100, params.opacity ?? 100)) / 100;

  if (params.mode === 'erase') {
    for (let p = 0; p < total; p++) {
      const w = mask[p] * strength;
      if (!w) continue;
      const i = p * 4 + 3;
      out[i] = Math.round(src[i] * (1 - w / 255));
    }
    return;
  }

  const [rr, rg, rb] = hexToRgb(params.replacement);
  const si = (seedY * width + seedX) * 4;
  const targetLuma = luma(src[si], src[si + 1], src[si + 2]);
  const s = Math.max(0, Math.min(100, params.shading)) / 100;
  for (let p = 0; p < total; p++) {
    const w = mask[p] * strength;
    if (!w) continue;
    const i = p * 4;
    let nr = rr;
    let ng = rg;
    let nb = rb;
    if (s > 0) {
      const l = targetLuma + (luma(src[i], src[i + 1], src[i + 2]) - targetLuma) * s;
      if (l <= targetLuma) {
        const k = targetLuma > 1 ? Math.max(0, l) / targetLuma : 1;
        nr = rr * k; ng = rg * k; nb = rb * k;
      } else {
        const k = Math.min(1, (l - targetLuma) / Math.max(255 - targetLuma, 1));
        nr = rr + (255 - rr) * k; ng = rg + (255 - rg) * k; nb = rb + (255 - rb) * k;
      }
    }
    const a = w / 255;
    out[i] = Math.round(src[i] + (nr - src[i]) * a);
    out[i + 1] = Math.round(src[i + 1] + (ng - src[i + 1]) * a);
    out[i + 2] = Math.round(src[i + 2] + (nb - src[i + 2]) * a);
  }
}
