/** Client-side retouching pixel ops. All coordinates are bitmap pixels. */
export interface Pt { x: number; y: number }

const smooth = (t: number) => t * t * (3 - 2 * t);
/** 1 inside the hard core, easing to 0 at the brush edge. */
const falloff = (d: number, r: number, hard: number) =>
  d >= r ? 0 : d <= r * hard ? 1 : smooth((r - d) / (r - r * hard));

export function spotHeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, hardness: number, strength: number) {
  const { width: W, height: H } = ctx.canvas;
  const pad = Math.ceil(r * 3.2);
  const x0 = Math.max(0, Math.floor(cx - pad)), y0 = Math.max(0, Math.floor(cy - pad));
  const w = Math.min(W, Math.ceil(cx + pad)) - x0, h = Math.min(H, Math.ceil(cy + pad)) - y0;
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(x0, y0, w, h);
  const out = img.data, src = new Uint8ClampedArray(out);
  const at = (x: number, y: number) => {
    const ix = Math.round(x) - x0, iy = Math.round(y) - y0;
    return ix < 0 || iy < 0 || ix >= w || iy >= h ? -1 : (iy * w + ix) * 4;
  };
  /** Mean colour of the outer ring around a centre; null if mostly off-image. */
  const ring = (x: number, y: number) => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const i = at(x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2);
      if (i < 0 || src[i + 3] < 8) continue;
      sum[0] += src[i]; sum[1] += src[i + 1]; sum[2] += src[i + 2]; n++;
    }
    return n < 16 ? null : sum.map((v) => v / n);
  };
  const target = ring(cx, cy);
  if (!target) return;
  let best: { dx: number; dy: number; mean: number[]; score: number } | null = null;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const dx = Math.cos(a) * r * 2.1, dy = Math.sin(a) * r * 2.1;
    const mean = ring(cx + dx, cy + dy);
    if (!mean) continue;
    const score = mean.reduce((s, v, c) => s + Math.abs(v - target[c]), 0);
    if (!best || score < best.score) best = { dx, dy, mean, score };
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + x0, py = y + y0;
      const a = falloff(Math.hypot(px - cx, py - cy), r, Math.min(0.95, hardness)) * strength;
      if (!a) continue;
      const i = (y * w + x) * 4;
      if (src[i + 3] < 8) continue;
      let j = best ? at(px + best.dx, py + best.dy) : -1;
      if (j >= 0 && src[j + 3] < 8) j = -1;
      for (let c = 0; c < 3; c++) {
        const v = j >= 0 ? src[j + c] - best!.mean[c] + target[c] : target[c];
        out[i + c] = src[i + c] + (v - src[i + c]) * a;
      }
    }
  }
  ctx.putImageData(img, x0, y0);
}

export function fixRedEye(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, darken: number, threshold = 1.35) {
  const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r));
  const w = Math.min(ctx.canvas.width, Math.ceil(cx + r)) - x0;
  const h = Math.min(ctx.canvas.height, Math.ceil(cy + r)) - y0;
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const avg = (d[i + 1] + d[i + 2]) / 2;
      if (d[i] < 50 || d[i] <= avg * threshold) continue;
      const a = falloff(Math.hypot(x + x0 - cx, y + y0 - cy), r, 0.6);
      if (!a) continue;
      const dim = 1 - darken * 0.6 * a;
      d[i] = (d[i] + (avg - d[i]) * a) * dim;
      d[i + 1] *= dim;
      d[i + 2] *= dim;
    }
  }
  ctx.putImageData(img, x0, y0);
}

export function tracePath(ctx: CanvasRenderingContext2D, pts: Pt[], dx = 0, dy = 0) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x + dx, p.y + dy) : ctx.moveTo(p.x + dx, p.y + dy)));
  ctx.closePath();
}

/**
 * Copies `base` pixels at (region + offset) into `region` of `ctx`.
 * Preview is a hard clip; the final pass feathers the edge and matches the
 * colour/brightness found along the destination boundary.
 */
export function patch(ctx: CanvasRenderingContext2D, base: HTMLCanvasElement, region: Pt[], off: Pt, final: boolean) {
  ctx.clearRect(0, 0, base.width, base.height);
  ctx.drawImage(base, 0, 0);
  if (!final) {
    ctx.save();
    tracePath(ctx, region);
    ctx.clip();
    ctx.drawImage(base, -off.x, -off.y);
    ctx.restore();
    return;
  }
  const xs = region.map((p) => p.x), ys = region.map((p) => p.y);
  const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const f = Math.max(2, Math.min(24, Math.round(span * 0.08)));
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - f)), y0 = Math.max(0, Math.floor(Math.min(...ys) - f));
  const w = Math.min(base.width, Math.ceil(Math.max(...xs) + f)) - x0;
  const h = Math.min(base.height, Math.ceil(Math.max(...ys) + f)) - y0;
  if (w <= 0 || h <= 0) return;
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  const m = layer();
  tracePath(m, region, -x0, -y0);
  m.fill();
  let mask = Float32Array.from({ length: w * h }, (_, i) => 0);
  const md = m.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) mask[i] = md[i * 4 + 3] / 255;
  // Separable box blur = soft edge (ctx.filter is missing on some WebViews).
  for (const [step, len, lines, stride] of [[1, w, h, w], [w, h, w, 1]]) {
    const next = new Float32Array(w * h);
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      const at = (k: number) => (k < 0 || k >= len ? 0 : mask[l * stride + k * step]);
      for (let k = -f; k < f; k++) sum += at(k);
      for (let k = 0; k < len; k++) {
        sum += at(k + f) - at(k - f - 1);
        next[l * stride + k * step] = sum / (f * 2 + 1);
      }
    }
    mask = next;
  }
  const s = layer();
  s.drawImage(base, -x0 - off.x, -y0 - off.y);
  const sd = s.getImageData(0, 0, w, h).data;
  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;
  const shift = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (mask[i] < 0.15 || mask[i] > 0.85 || d[i * 4 + 3] < 8 || sd[i * 4 + 3] < 8) continue;
    for (let c = 0; c < 3; c++) shift[c] += d[i * 4 + c] - sd[i * 4 + c];
    n++;
  }
  for (let i = 0; i < w * h; i++) {
    const a = mask[i], p = i * 4;
    if (!a || sd[p + 3] < 8 || d[p + 3] < 8) continue;
    for (let c = 0; c < 3; c++) d[p + c] += (sd[p + c] + (n ? shift[c] / n : 0) - d[p + c]) * a;
  }
  ctx.putImageData(img, x0, y0);
}
