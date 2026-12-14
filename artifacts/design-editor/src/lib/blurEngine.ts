/**
 * Pure, offline pixel math for the Blur tool (Blur Brush + Focus / Lens Blur).
 *
 * All colour maths runs on PREMULTIPLIED RGBA so transparent edges never get
 * dark / light fringes. Nothing here touches Fabric or React.
 */

/** Largest bitmap (in pixels) the Blur tool will work on. */
export const MAX_BLUR_TOOL_PIXELS = 12_000_000;

/** Preview of Focus blur is computed on a proxy of at most this many pixels. */
export const FOCUS_PREVIEW_PIXELS = 1_600_000;

/** Number of progressive blur levels used for the depth-of-field falloff. */
export const FOCUS_LEVELS = 3;

const make = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });

/* ───────────────────────────── premultiply ───────────────────────────── */

export function premultiplyInPlace(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 255) continue;
    if (a === 0) { d[i] = d[i + 1] = d[i + 2] = 0; continue; }
    const f = a / 255;
    d[i] = d[i] * f + 0.5;
    d[i + 1] = d[i + 1] * f + 0.5;
    d[i + 2] = d[i + 2] * f + 0.5;
  }
}

export function unpremultiplyInPlace(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 255 || a === 0) continue;
    const f = 255 / a;
    d[i] = d[i] * f + 0.5;
    d[i + 1] = d[i + 1] * f + 0.5;
    d[i + 2] = d[i + 2] * f + 0.5;
  }
}

/* ───────────────────────────── gaussian blur ───────────────────────────── */

/** Box radii whose 3 successive passes approximate a Gaussian of `sigma`. */
function boxRadii(sigma: number, n: number): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return Array.from({ length: n }, (_, i) => ((i < m ? wl : wu) - 1) / 2);
}

function boxH(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, rIn: number): void {
  const r = Math.min(rIn, (w - 1) >> 1);
  if (r < 1) { dst.set(src); return; }
  const inv = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let c = 0; c < 4; c++) {
      let ti = row + c;
      let li = ti;
      let ri = ti + r * 4;
      const fv = src[ti];
      const lv = src[row + (w - 1) * 4 + c];
      let val = (r + 1) * fv;
      for (let j = 0; j < r; j++) val += src[ti + j * 4];
      for (let j = 0; j <= r; j++) { val += src[ri] - fv; dst[ti] = val * inv; ri += 4; ti += 4; }
      for (let j = r + 1; j < w - r; j++) { val += src[ri] - src[li]; dst[ti] = val * inv; li += 4; ri += 4; ti += 4; }
      for (let j = w - r; j < w; j++) { val += lv - src[li]; dst[ti] = val * inv; li += 4; ti += 4; }
    }
  }
}

function boxV(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, rIn: number): void {
  const r = Math.min(rIn, (h - 1) >> 1);
  if (r < 1) { dst.set(src); return; }
  const inv = 1 / (r + r + 1);
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 4; c++) {
      const col = x * 4 + c;
      let ti = col;
      let li = ti;
      let ri = ti + r * stride;
      const fv = src[ti];
      const lv = src[col + (h - 1) * stride];
      let val = (r + 1) * fv;
      for (let j = 0; j < r; j++) val += src[ti + j * stride];
      for (let j = 0; j <= r; j++) { val += src[ri] - fv; dst[ti] = val * inv; ri += stride; ti += stride; }
      for (let j = r + 1; j < h - r; j++) { val += src[ri] - src[li]; dst[ti] = val * inv; li += stride; ri += stride; ti += stride; }
      for (let j = h - r; j < h; j++) { val += lv - src[li]; dst[ti] = val * inv; li += stride; ti += stride; }
    }
  }
}

/** Gaussian-like blur (3 separable box passes) of premultiplied RGBA. Returns a new buffer. */
export function gaussianBlurPremult(src: Uint8ClampedArray, w: number, h: number, sigma: number): Uint8ClampedArray {
  const a = new Uint8ClampedArray(src);
  if (sigma < 0.45) return a;
  const b = new Uint8ClampedArray(src.length);
  for (const r of boxRadii(sigma, 3)) {
    if (r < 1) continue;
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}

/* ───────────────────────────── pixel I/O ───────────────────────────── */

/** ImageData over an existing buffer (typed-array generics differ between TS versions). */
export const toImageData = (data: Uint8ClampedArray, w: number, h: number): ImageData =>
  new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, w, h);

type Source = HTMLImageElement | HTMLCanvasElement;

/** Reads a source into straight-alpha ImageData at (w, h), scaling if needed. */
export function readPixels(source: Source, w: number, h: number): ImageData {
  const c = make(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * Blurred copy (premultiplied) of `source` at (w, h). Very large bitmaps are
 * blurred at a reduced size and scaled back, which is visually identical for a
 * blur and several times faster on phones.
 */
export function blurredPremult(source: Source, w: number, h: number, sigma: number): Uint8ClampedArray {
  const pixels = w * h;
  let f = 1;
  if (pixels > 2_400_000) {
    f = Math.max(1, Math.min(Math.ceil(Math.sqrt(pixels / 2_000_000)), Math.floor(sigma / 1.5)));
  }
  if (f <= 1) {
    const d = readPixels(source, w, h);
    premultiplyInPlace(d.data);
    return gaussianBlurPremult(d.data, w, h, sigma);
  }
  const sw = Math.max(1, Math.round(w / f));
  const sh = Math.max(1, Math.round(h / f));
  const small = readPixels(source, sw, sh);
  premultiplyInPlace(small.data);
  const blurred = gaussianBlurPremult(small.data, sw, sh, sigma * (sw / w));
  unpremultiplyInPlace(blurred);
  const sc = make(sw, sh);
  sc.getContext('2d')!.putImageData(toImageData(blurred, sw, sh), 0, 0);
  const big = readPixels(sc, w, h);
  premultiplyInPlace(big.data);
  return big.data;
}

/* ───────────────────────────── focus geometry ───────────────────────────── */

export type FocusShape = 'radial' | 'linear';

/**
 * Focus geometry in the image's *displayed region*: centre is 0..1 of the
 * region, `size` is the sharp radius (radial) or sharp half-band (linear) as a
 * fraction of the region's shorter side, `angle` is degrees (linear only).
 */
export interface FocusGeometry {
  cx: number;
  cy: number;
  size: number;
  angle: number;
}

export const DEFAULT_FOCUS: Record<FocusShape, FocusGeometry> = {
  radial: { cx: 0.5, cy: 0.5, size: 0.22, angle: 0 },
  linear: { cx: 0.5, cy: 0.5, size: 0.12, angle: 0 },
};

/** Longest transition (fraction of the shorter side) reached at Feather 100%. */
export const MAX_TRANSITION = 0.5;
export const MIN_SIZE = 0.02;
export const MAX_SIZE = 0.8;

export const transitionOf = (featherPct: number): number => (featherPct / 100) * MAX_TRANSITION;

export interface RegionMap {
  /** Full element bitmap size. */
  width: number;
  height: number;
  /** Displayed region inside the bitmap (native Fabric crop). */
  cropX: number;
  cropY: number;
  regionW: number;
  regionH: number;
}

/**
 * 0..255 "how blurred" map for a (bw × bh) rendition of the element.
 * 255 = fully blurred, 0 = sharp.
 */
export function buildAmountMap(
  map: RegionMap,
  bw: number,
  bh: number,
  shape: FocusShape,
  geom: FocusGeometry,
  featherPct: number,
  invert: boolean,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(bw * bh);
  const sx = map.width / bw;
  const sy = map.height / bh;
  const base = Math.max(1, Math.min(map.regionW, map.regionH));
  const cx = geom.cx * map.regionW;
  const cy = geom.cy * map.regionH;
  const d0 = geom.size;
  const span = Math.max(transitionOf(featherPct), 0.004);
  const inv = 1 / span;
  const rad = (geom.angle * Math.PI) / 180;
  const nx = -Math.sin(rad);
  const ny = Math.cos(rad);
  for (let j = 0; j < bh; j++) {
    const dy = (j + 0.5) * sy - map.cropY - cy;
    for (let i = 0; i < bw; i++) {
      const dx = (i + 0.5) * sx - map.cropX - cx;
      const d = (shape === 'radial' ? Math.sqrt(dx * dx + dy * dy) : Math.abs(dx * nx + dy * ny)) / base;
      let t = (d - d0) * inv;
      t = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
      out[j * bw + i] = (invert ? 1 - t : t) * 255;
    }
  }
  return out;
}

/**
 * Blends blur level `k` (1-based) into `out`, both premultiplied. With levels
 * applied in order 1..n, a pixel with amount t ends up as the piecewise-linear
 * interpolation between the sharp pixel and the strongest blur.
 */
export function applyLevel(
  out: Uint8ClampedArray,
  level: Uint8ClampedArray,
  amount: Uint8ClampedArray,
  k: number,
  levels: number = FOCUS_LEVELS,
): void {
  const scale = levels / 255;
  for (let p = 0, q = 0; p < amount.length; p++, q += 4) {
    const a = amount[p] * scale - (k - 1);
    if (a <= 0) continue;
    if (a >= 1) {
      out[q] = level[q]; out[q + 1] = level[q + 1]; out[q + 2] = level[q + 2]; out[q + 3] = level[q + 3];
    } else {
      const ia = 1 - a;
      out[q] = out[q] * ia + level[q] * a;
      out[q + 1] = out[q + 1] * ia + level[q + 1] * a;
      out[q + 2] = out[q + 2] * ia + level[q + 2] * a;
      out[q + 3] = out[q + 3] * ia + level[q + 3] * a;
    }
  }
}

/* ───────────────────────────── brush stamping ───────────────────────────── */

export interface StampParams {
  /** Stamp centre in bitmap px. */
  x: number;
  y: number;
  /** Brush radius in bitmap px. */
  radius: number;
  /** Gaussian sigma in bitmap px. */
  sigma: number;
  /** 0..1 blend amount of one stamp at its centre. */
  alpha: number;
  /** 0..1 (0 = fully feathered, 1 = hard round). */
  hardness: number;
}

const PATCH_CAP = 128;

/**
 * Softens a round patch of `ctx` in place. The patch is blurred at a capped
 * working size (so a 150 px brush on a big photo stays fast) and composited
 * back through a radial hardness mask. Returns the dirty rect, or null.
 */
export function stampBlur(
  ctx: CanvasRenderingContext2D,
  p: StampParams,
  scratch: { small: HTMLCanvasElement; patch: HTMLCanvasElement; mask: HTMLCanvasElement },
): { x: number; y: number; w: number; h: number } | null {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const pad = Math.ceil(p.sigma * 3);
  const x0 = Math.max(0, Math.floor(p.x - p.radius - pad));
  const y0 = Math.max(0, Math.floor(p.y - p.radius - pad));
  const x1 = Math.min(W, Math.ceil(p.x + p.radius + pad));
  const y1 = Math.min(H, Math.ceil(p.y + p.radius + pad));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 1 || h < 1) return null;

  const f = Math.max(1, Math.ceil(Math.max(w, h) / PATCH_CAP));
  const sw = Math.max(1, Math.round(w / f));
  const sh = Math.max(1, Math.round(h / f));

  const { small, patch, mask } = scratch;
  if (mask.width !== w || mask.height !== h) { mask.width = w; mask.height = h; }
  if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
  if (patch.width !== w || patch.height !== h) { patch.width = w; patch.height = h; }
  const sctx = small.getContext('2d', { willReadFrequently: true })!;
  const pctx = patch.getContext('2d')!;

  // 1. read + blur the patch (premultiplied maths, small working size)
  sctx.globalCompositeOperation = 'copy';
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(ctx.canvas, x0, y0, w, h, 0, 0, sw, sh);
  const img = sctx.getImageData(0, 0, sw, sh);
  premultiplyInPlace(img.data);
  const blurred = gaussianBlurPremult(img.data, sw, sh, p.sigma / f);
  unpremultiplyInPlace(blurred);
  sctx.putImageData(toImageData(blurred, sw, sh), 0, 0);

  // 2. scale back up, then keep only the round, feathered footprint
  pctx.globalCompositeOperation = 'copy';
  pctx.imageSmoothingEnabled = true;
  pctx.drawImage(small, 0, 0, sw, sh, 0, 0, w, h);
  const cx = p.x - x0;
  const cy = p.y - y0;
  const g = pctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, p.radius));
  const hard = Math.min(p.hardness, 0.97);
  g.addColorStop(0, `rgba(0,0,0,${p.alpha})`);
  g.addColorStop(hard, `rgba(0,0,0,${p.alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  const mctx = mask.getContext('2d')!;
  mctx.globalCompositeOperation = 'copy';
  mctx.fillStyle = g;
  mctx.fillRect(0, 0, w, h);
  pctx.globalCompositeOperation = 'destination-in';
  pctx.drawImage(mask, 0, 0);
  pctx.globalCompositeOperation = 'source-over';

  // 3. layer = layer * (1 - m) + blurred * m  (exact in premultiplied space)
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask, x0, y0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(patch, x0, y0);
  ctx.globalCompositeOperation = 'source-over';
  return { x: x0, y: y0, w, h };
}
