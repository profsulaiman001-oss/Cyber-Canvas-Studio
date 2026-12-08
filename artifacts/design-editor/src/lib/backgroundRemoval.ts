/**
 * Pure, offline background-removal engine (no DOM, no network), so it runs in a
 * Web Worker and, as a fallback, on the main thread.
 *
 * Pipeline: background palette (image border or tapped colours) -> perceptual
 * (OKLab) distance map -> border-connected flood fill -> edge shrink -> soft
 * alpha -> inward feather -> fringe colour (spill) suppression.
 */

export type BgRemoveMode = 'auto' | 'tap';

export interface BgRemoveParams {
  mode: BgRemoveMode;
  /** 0–100 colour match threshold. */
  sensitivity: number;
  /** 0–100 edge softness. */
  feather: number;
  /** 0–100 edge shrink + spill suppression. */
  refine: number;
}

/** A tapped background point, in working-bitmap pixels. */
export interface BgSample { x: number; y: number }

export interface BgRemoveResult {
  /** RGBA; only alpha matters (255 = keep, 0 = background). */
  mask: Uint8ClampedArray;
  /** RGBA overlay with decontaminated edge colours. */
  edge: Uint8ClampedArray;
  /** 0–1 share of previously visible pixels that are now (mostly) removed. */
  removed: number;
}

const CLEAR_ALPHA = 8;
const MAX_CLUSTERS = 24;
const CLUSTER_RADIUS = 0.08;

type Lab = [number, number, number];

const LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function toLab(r: number, g: number, b: number): Lab {
  const lr = LINEAR[r], lg = LINEAR[g], lb = LINEAR[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const smooth = (t: number) => {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return k * k * (3 - 2 * k);
};

/** Dominant colours of the image border. */
function borderPalette(data: Uint8ClampedArray, width: number, height: number): Lab[] {
  const clusters: { sum: Lab; n: number; sides: number[] }[] = [];
  const sideTotals = [0, 0, 0, 0];
  let total = 0;
  const add = (x: number, y: number, side: number) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < CLEAR_ALPHA) return;
    const lab = toLab(data[i], data[i + 1], data[i + 2]);
    total++;
    sideTotals[side]++;
    let best = -1;
    let bestD = Infinity;
    for (let c = 0; c < clusters.length; c++) {
      const { sum, n } = clusters[c];
      const d = Math.hypot(lab[0] - sum[0] / n, lab[1] - sum[1] / n, lab[2] - sum[2] / n);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (best < 0 || (bestD > CLUSTER_RADIUS && clusters.length < MAX_CLUSTERS)) {
      best = clusters.push({ sum: [0, 0, 0], n: 0, sides: [0, 0, 0, 0] }) - 1;
    }
    const target = clusters[best];
    target.sum[0] += lab[0];
    target.sum[1] += lab[1];
    target.sum[2] += lab[2];
    target.n++;
    target.sides[side]++;
  };
  for (let x = 0; x < width; x++) { add(x, 0, 0); add(x, height - 1, 1); }
  for (let y = 1; y < height - 1; y++) { add(0, y, 2); add(width - 1, y, 3); }

  clusters.sort((a, b) => b.n - a.n);
  // A colour that only shows on one side is usually the subject leaving the
  // frame (shoulders, a product base), so it is not treated as background.
  return clusters
    .filter((c, index) => index === 0
      || (c.n / total >= 0.06
        && c.sides.filter((n, side) => n > sideTotals[side] * 0.05).length >= 2))
    .map((c): Lab => [c.sum[0] / c.n, c.sum[1] / c.n, c.sum[2] / c.n]);
}

/** Separable box blur with clamped edges. */
function boxBlur(src: Uint8ClampedArray, width: number, height: number, radius: number): Uint8ClampedArray {
  const tmp = new Uint8ClampedArray(src.length);
  const out = new Uint8ClampedArray(src.length);
  const size = radius * 2 + 1;
  const pass = (from: Uint8ClampedArray, to: Uint8ClampedArray, lines: number, len: number, lineStep: number, step: number) => {
    for (let l = 0; l < lines; l++) {
      const start = l * lineStep;
      const at = (i: number) => from[start + (i < 0 ? 0 : i >= len ? len - 1 : i) * step];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < len; i++) {
        to[start + i * step] = sum / size;
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
  };
  pass(src, tmp, height, width, width, 1);
  pass(tmp, out, width, height, 1, width);
  return out;
}

/**
 * BFS rings outward from the removed region into kept pixels. Returns the ring
 * number (1..depth) per pixel, 0 elsewhere. The image frame is not an edge.
 */
function ringsFromRemoved(removed: Uint8Array, width: number, height: number, depth: number): Uint8Array {
  const rings = new Uint8Array(removed.length);
  let frontier: number[] = [];
  for (let p = 0; p < removed.length; p++) if (removed[p]) frontier.push(p);
  for (let ring = 1; ring <= depth && frontier.length; ring++) {
    const next: number[] = [];
    const visit = (q: number) => {
      if (!removed[q] && !rings[q]) { rings[q] = ring; next.push(q); }
    };
    for (const p of frontier) {
      const x = p % width;
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < removed.length - width) visit(p + width);
    }
    frontier = next;
  }
  return rings;
}

export function createBackgroundRemover(data: Uint8ClampedArray, width: number, height: number) {
  const total = width * height;
  let paletteKey = '';
  let distances: Float32Array | null = null;
  let autoPalette: Lab[] | null = null;

  /** Per-pixel distance to the nearest background colour; cached while sliders move. */
  const distanceMap = (params: BgRemoveParams, samples: BgSample[]): Float32Array => {
    const key = params.mode === 'auto' ? 'auto' : samples.map((s) => `${s.x},${s.y}`).join(';');
    if (distances && key === paletteKey) return distances;
    const palette = params.mode === 'auto'
      ? (autoPalette ??= borderPalette(data, width, height))
      : samples.map((s) => {
          const i = (s.y * width + s.x) * 4;
          return toLab(data[i], data[i + 1], data[i + 2]);
        });
    const map = new Float32Array(total);
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      const [L, a, b] = toLab(data[i], data[i + 1], data[i + 2]);
      let best = 10;
      for (const c of palette) {
        const d = (L - c[0]) ** 2 + (a - c[1]) ** 2 + (b - c[2]) ** 2;
        if (d < best) best = d;
      }
      map[p] = Math.sqrt(best);
    }
    distances = map;
    paletteKey = key;
    return map;
  };

  return function run(params: BgRemoveParams, samples: BgSample[]): BgRemoveResult {
    const mask = new Uint8ClampedArray(total * 4);
    const edge = new Uint8ClampedArray(total * 4);
    // Tap mode with nothing sampled yet: leave the image untouched.
    if (params.mode === 'tap' && samples.length === 0) {
      for (let p = 0; p < total; p++) mask[p * 4 + 3] = 255;
      return { mask, edge, removed: 0 };
    }

    const dist = distanceMap(params, samples);
    const threshold = 0.01 + (params.sensitivity / 100) * 0.35;

    // 1. Flood fill from the border (plus any tapped points).
    const removed = new Uint8Array(total);
    const stack = new Int32Array(total);
    let top = 0;
    const visit = (p: number) => {
      if (removed[p]) return;
      if (data[p * 4 + 3] >= CLEAR_ALPHA && dist[p] > threshold) return;
      removed[p] = 1;
      stack[top++] = p;
    };
    for (let x = 0; x < width; x++) { visit(x); visit(total - width + x); }
    for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
    if (params.mode === 'tap') for (const s of samples) visit(s.y * width + s.x);
    while (top > 0) {
      const p = stack[--top];
      const x = p % width;
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < total - width) visit(p + width);
    }

    // 2. Edge refine: shrink the subject by up to 3px.
    const shrink = Math.round((params.refine / 100) * 3);
    if (shrink > 0) {
      const rings = ringsFromRemoved(removed, width, height, shrink);
      for (let p = 0; p < total; p++) if (rings[p]) removed[p] = 1;
    }

    // 3. Anti-aliased alpha along the cut.
    const alpha = new Uint8ClampedArray(total);
    const edgeRing = ringsFromRemoved(removed, width, height, 1);
    for (let p = 0; p < total; p++) {
      if (removed[p]) continue;
      alpha[p] = edgeRing[p] && dist[p] < threshold * 1.6
        ? 64 + 191 * smooth((dist[p] - threshold) / (threshold * 0.6))
        : 255;
    }

    // 4. Feather inward only, so no background halo comes back.
    const radius = Math.round((params.feather / 100) * Math.max(width, height) * 0.008);
    const blurred = radius > 0 ? boxBlur(boxBlur(alpha, width, height, radius), width, height, radius) : null;

    // 5. Spill suppression: pull fringe colours towards the nearby interior.
    if (params.refine > 0) {
      const band = shrink + 2;
      const reach = band + 2;
      const rings = ringsFromRemoved(removed, width, height, band);
      const strength = params.refine / 100;
      for (let p = 0; p < total; p++) {
        if (!rings[p]) continue;
        const w = strength * (1 - smooth((dist[p] - threshold) / (threshold * 2)));
        if (w <= 0.01) continue;
        const x = p % width;
        const y = (p - x) / width;
        let r = 0, g = 0, b = 0, n = 0;
        for (let ny = Math.max(0, y - reach); ny <= Math.min(height - 1, y + reach); ny++) {
          for (let nx = Math.max(0, x - reach); nx <= Math.min(width - 1, x + reach); nx++) {
            const q = ny * width + nx;
            if (removed[q] || rings[q]) continue;
            r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2]; n++;
          }
        }
        if (!n) continue;
        const i = p * 4;
        edge[i] = data[i] + (r / n - data[i]) * w;
        edge[i + 1] = data[i + 1] + (g / n - data[i + 1]) * w;
        edge[i + 2] = data[i + 2] + (b / n - data[i + 2]) * w;
        edge[i + 3] = 255;
      }
    }

    let visible = 0;
    let gone = 0;
    for (let p = 0; p < total; p++) {
      const value = blurred ? Math.min(alpha[p], blurred[p]) : alpha[p];
      mask[p * 4 + 3] = value;
      if (data[p * 4 + 3] >= CLEAR_ALPHA) {
        visible++;
        if (value < 128) gone++;
      }
    }
    return { mask, edge, removed: visible ? gone / visible : 0 };
  };
}
