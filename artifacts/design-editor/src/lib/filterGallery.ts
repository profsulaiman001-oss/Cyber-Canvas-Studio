/** Offline Filter Gallery: pure ImageData kernels wrapped as a serializable Fabric filter. */
import { Canvas2dFilterBackend, FabricImage, classRegistry, filters, getFilterBackend, setFilterBackend } from 'fabric';

export type Params = [number, number, number]; // each 0..100
export interface GalleryFilter { id: string; name: string; category: string; labels: [string, string, string]; defaults: Params }

const def = (category: string, id: string, name: string, labels: string, defaults: Params): GalleryFilter =>
  ({ category, id, name, labels: labels.split(',') as GalleryFilter['labels'], defaults });

export const GALLERY: GalleryFilter[] = [
  def('Distort', 'glass', 'Glass', 'Distortion,Smoothness,Frost / Blur', [40, 50, 25]),
  def('Distort', 'diffuseGlow', 'Diffuse Glow', 'Glow,Spread,Grain', [55, 50, 20]),
  def('Distort', 'ocean', 'Ocean Ripple', 'Distortion,Ripple size,Turbulence', [40, 45, 30]),
  def('Artistic', 'cutout', 'Cutout', 'Flatness,Smoothness,Color boost', [60, 35, 20]),
  def('Artistic', 'posterEdges', 'Poster Edges', 'Edge strength,Edge detail,Posterization', [55, 50, 45]),
  def('Artistic', 'dryBrush', 'Dry Brush', 'Brush size,Detail,Texture', [40, 55, 30]),
  def('Artistic', 'watercolor', 'Watercolor', 'Wash,Detail,Edge darkening', [55, 50, 40]),
  def('Artistic', 'grain', 'Film Grain', 'Grain,Grain size,Contrast', [45, 20, 35]),
  def('Brush Strokes', 'accented', 'Accented Edges', 'Edge strength,Smoothness,Brightness', [55, 30, 70]),
  def('Brush Strokes', 'angled', 'Angled Strokes', 'Stroke length,Sharpness,Direction', [50, 40, 25]),
  def('Brush Strokes', 'crosshatch', 'Crosshatch', 'Stroke length,Sharpness,Strength', [50, 40, 55]),
  def('Brush Strokes', 'ink', 'Ink Outlines', 'Ink amount,Line detail,Color wash', [60, 45, 65]),
  def('Stylize', 'neon', 'Neon Glow', 'Glow,Glow size,Hue', [65, 40, 52]),
  def('Stylize', 'plastic', 'Plastic Wrap', 'Highlight,Smoothness,Relief', [60, 45, 50]),
  def('Stylize', 'halftone', 'Halftone', 'Dot size,Contrast,Color amount', [35, 50, 60]),
  def('Distort', 'pinch', 'Pinch', 'Strength,Radius,Softness', [55, 60, 30]),
  def('Distort', 'swirl', 'Swirl', 'Twist,Radius,Direction', [50, 60, 20]),
  def('Distort', 'chromatic', 'Chromatic Shift', 'Offset,Angle,Radial', [45, 0, 30]),
  def('Artistic', 'oil', 'Oil Paint', 'Brush size,Detail,Shine', [55, 45, 45]),
  def('Artistic', 'gouache', 'Gouache', 'Paint size,Matte,Paper', [45, 50, 35]),
  def('Artistic', 'comic', 'Comic Ink', 'Ink,Flat color,Dot shading', [60, 55, 45]),
  def('Brush Strokes', 'hatchFine', 'Hatch Fine', 'Spacing,Density,Color', [30, 60, 35]),
  def('Brush Strokes', 'stipple', 'Stipple', 'Dot size,Density,Color', [25, 60, 30]),
  def('Stylize', 'solarize', 'Solarize', 'Threshold,Amount,Contrast', [50, 100, 25]),
  def('Stylize', 'emboss', 'Edge Emboss', 'Depth,Direction,Color', [55, 40, 15]),
  def('Color/Mood', 'vintage', 'Vintage Film', 'Sepia,Fade,Grain', [60, 45, 30]),
  def('Color/Mood', 'noir', 'Noir Contrast', 'Contrast,Grain,Vignette', [65, 20, 50]),
];

type Px = Uint8ClampedArray;
const clamp = (v: number, m: number) => (v < 0 ? 0 : v > m ? m : v | 0);
const hash = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), u = (x - i) ** 2 * (3 - 2 * (x - i)), v = (y - j) ** 2 * (3 - 2 * (y - j));
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u, b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
};
const lum = (d: Px, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Remap every pixel from a displaced source coordinate. */
function warp(s: Px, w: number, h: number, f: (x: number, y: number) => [number, number]) {
  const o = new Uint8ClampedArray(s.length);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const [sx, sy] = f(x, y), j = (clamp(sy, h - 1) * w + clamp(sx, w - 1)) * 4;
    o[i] = s[j]; o[i + 1] = s[j + 1]; o[i + 2] = s[j + 2]; o[i + 3] = s[j + 3];
  }
  return o;
}

/** Separable, alpha-weighted box blur (no dark fringes on transparent edges). */
function blur(s: Px, w: number, h: number, r: number) {
  if (r < 1) return new Uint8ClampedArray(s);
  const pass = (src: Px, len: number, lines: number, step: number, stride: number) => {
    const o = new Uint8ClampedArray(src.length);
    for (let l = 0; l < lines; l++) {
      let R = 0, G = 0, B = 0, A = 0;
      const add = (k: number, sign: number) => {
        const i = l * stride + clamp(k, len - 1) * step, a = src[i + 3] * sign;
        R += src[i] * a; G += src[i + 1] * a; B += src[i + 2] * a; A += a;
      };
      for (let k = -r; k <= r; k++) add(k, 1);
      for (let k = 0; k < len; k++) {
        const i = l * stride + k * step;
        if (A > 0) { o[i] = R / A; o[i + 1] = G / A; o[i + 2] = B / A; }
        o[i + 3] = A / (2 * r + 1);
        add(k + r + 1, 1); add(k - r, -1);
      }
    }
    return o;
  };
  return pass(pass(s, w, h, 4, w * 4), h, w, w * 4, 4);
}

function sobel(s: Px, w: number, h: number) {
  const e = new Float32Array(w * h);
  const L = (x: number, y: number) => lum(s, (clamp(y, h - 1) * w + clamp(x, w - 1)) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1);
    const gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1);
    e[y * w + x] = Math.min(255, Math.hypot(gx, gy) / 2);
  }
  return e;
}

export function runFilter(img: ImageData, id: string, p: Params) {
  const { data: d, width: w, height: h } = img;
  const [a, b, c] = p.map((v) => v / 100);
  const k = Math.max(0.35, Math.max(w, h) / 600); // keeps thumbnails and full-res alike
  const rad = (v: number) => Math.round(v * k);
  const src = new Uint8ClampedArray(d);
  /** Per-pixel RGB mapper; alpha is preserved. */
  const map = (base: Px, f: (v: number, ch: number, i: number, x: number, y: number) => number) => {
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      for (let ch = 0; ch < 3; ch++) d[i + ch] = f(base[i + ch], ch, i, x, y);
      d[i + 3] = base[i + 3];
    }
  };
  const level = (v: number, n: number) => (Math.round((v / 255) * n) / n) * 255;
  const grainAt = (x: number, y: number, size = k) => hash(Math.floor(x / size), Math.floor(y / size)) - 0.5;

  switch (id) {
    case 'glass': {
      const cell = (4 + b * 28) * k, amp = a * 28 * k;
      const warped = warp(src, w, h, (x, y) => [x + (noise(x / cell, y / cell) - 0.5) * amp * 2, y + (noise(x / cell + 31, y / cell + 17) - 0.5) * amp * 2]);
      map(blur(warped, w, h, rad(c * 10)), (v, _ch, _i, x, y) => v + c * 28 + grainAt(x, y) * c * 24);
      break;
    }
    case 'diffuseGlow': {
      const soft = blur(src, w, h, rad(2 + b * 18));
      map(src, (v, ch, i, x, y) => {
        const g = (lum(soft, i) / 255) * a;
        return 255 - (255 - v) * (1 - (soft[i + ch] / 255) * g) + grainAt(x, y) * c * 90 * g;
      });
      break;
    }
    case 'ocean': {
      const len = (5 + b * 30) * k, amp = a * 16 * k;
      d.set(warp(src, w, h, (x, y) => [
        x + Math.sin(y / len + noise(x / len, y / len) * c * 8) * amp,
        y + Math.cos(x / len + noise(y / len, x / len) * c * 8) * amp,
      ]));
      break;
    }
    case 'cutout': {
      const n = Math.round(8 - a * 6), sat = 1 + c;
      const soft = blur(src, w, h, rad(1 + b * 8));
      map(soft, (v, _ch, i) => { const l = lum(soft, i); return level(l + (v - l) * sat, n); });
      break;
    }
    case 'posterEdges': {
      const e = sobel(blur(src, w, h, rad((1 - b) * 3)), w, h), n = Math.round(10 - c * 7);
      map(src, (v, _ch, i) => level(v, n) - Math.max(0, e[i / 4] - 30) * a * 2.5);
      break;
    }
    case 'pinch':
    case 'swirl': {
      const cx = w / 2, cy = h / 2, R = (Math.min(w, h) / 2) * (0.4 + b);
      d.set(warp(src, w, h, (x, y) => {
        const dx = x - cx, dy = y - cy, t = Math.hypot(dx, dy) / R;
        if (t >= 1 || t === 0) return [x, y];
        if (id === 'pinch') {
          const f = 1 + (Math.pow(t, -a * 0.65) - 1) * (1 - t * c);
          return [cx + dx * f, cy + dy * f];
        }
        const q = (c < 0.5 ? 1 : -1) * a * Math.PI * 3 * (1 - t) ** 2, cos = Math.cos(q), sin = Math.sin(q);
        return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
      }));
      break;
    }
    case 'chromatic': {
      const amp = a * 22 * k, ox = Math.cos(b * Math.PI * 2) * amp, oy = Math.sin(b * Math.PI * 2) * amp;
      map(src, (v, ch, i, x, y) => {
        if (ch === 1) return v;
        const s = ch === 0 ? 1 : -1;
        const ux = ox * (1 - c) + ((x - w / 2) / w) * amp * 3 * c, uy = oy * (1 - c) + ((y - h / 2) / h) * amp * 3 * c;
        const j = (clamp(y + s * uy, h - 1) * w + clamp(x + s * ux, w - 1)) * 4;
        return src[j + 3] ? src[j + ch] : src[i + ch];
      });
      break;
    }
    case 'gouache': {
      const soft = blur(src, w, h, rad(1 + a * 6));
      map(soft, (v, _ch, _i, x, y) => level(v, 7) * (1 - b * 0.18) + b * 30 + (noise(x / (1.5 * k), y / (1.5 * k)) - 0.5) * c * 70);
      break;
    }
    case 'comic': {
      const soft = blur(src, w, h, rad(2)), e = sobel(soft, w, h), n = Math.round(8 - b * 5), cell = 6 * k;
      map(soft, (v, _ch, i, x, y) => {
        if (e[i / 4] > 85 - a * 65) return 12;
        const dot = lum(soft, i) < 130 && Math.hypot((x % cell) - cell / 2, (y % cell) - cell / 2) < cell * 0.32;
        return level(v, n) * (dot ? 1 - c * 0.6 : 1) * 1.08;
      });
      break;
    }
    case 'hatchFine': {
      const gap = Math.max(3, (3 + a * 8) * k);
      const line = (t: number) => (((t % gap) + gap) % gap) < gap * 0.35;
      map(src, (v, _ch, i, x, y) => {
        const dark = (1 - lum(src, i) / 255) * (0.5 + b);
        const on = (dark > 0.25 && line(x + y)) || (dark > 0.55 && line(x - y)) || (dark > 0.85 && line(y));
        const tone = 250 + (v - 250) * c;
        return on ? tone * 0.3 : tone;
      });
      break;
    }
    case 'stipple': {
      const cell = Math.max(2, (2 + a * 6) * k);
      map(src, (v, ch, _i, x, y) => {
        const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
        const j = (clamp((gy + 0.5) * cell, h - 1) * w + clamp((gx + 0.5) * cell, w - 1)) * 4;
        const on = hash(gx, gy) < (1 - lum(src, j) / 255) * (0.5 + b)
          && Math.hypot(x - (gx + 0.5) * cell, y - (gy + 0.5) * cell) < cell * 0.6;
        return on ? src[j + ch] * c : 248;
      });
      break;
    }
    case 'solarize':
      map(src, (v) => {
        const s = v > 64 + a * 128 ? 255 - v : v;
        return (v + (s - v) * b - 128) * (1 + c) + 128;
      });
      break;
    case 'emboss': {
      const q = b * Math.PI * 2, step = Math.max(1, rad(1 + a * 3));
      const dx = Math.round(Math.cos(q) * step), dy = Math.round(Math.sin(q) * step);
      map(src, (v, _ch, i, x, y) => {
        const at = (s: number) => lum(src, (clamp(y + s * dy, h - 1) * w + clamp(x + s * dx, w - 1)) * 4);
        return 128 + (v - 128) * c + (at(1) - at(-1)) * (0.5 + a * 2);
      });
      break;
    }
    case 'vintage':
    case 'noir': {
      const noir = id === 'noir';
      map(src, (v, ch, i, x, y) => {
        const l = lum(src, i);
        const edge = ((x / w - 0.5) ** 2 + (y / h - 0.5) ** 2) * 2;
        if (noir) return ((l - 128) * (1 + a * 1.6) + 128 + grainAt(x, y) * b * 100) * (1 - edge * c);
        const tone = v + (l * [1.12, 0.96, 0.74][ch] - v) * a;
        return (tone * (1 - b * 0.3) + b * 50 + grainAt(x, y) * c * 90) * (1 - edge * 0.35);
      });
      break;
    }
    case 'oil':
    case 'dryBrush':
    case 'watercolor': {
      // Oil-style: take the mean of the most common luminance bucket in the neighbourhood.
      const wet = id === 'watercolor', oil = id === 'oil';
      const r = Math.max(1, rad(wet ? 2 + a * 5 : oil ? 3 + a * 6 : 1 + a * 6)), step = Math.max(1, r >> 2);
      const n = new Uint16Array(24), sum = new Float32Array(72);
      const bins = Math.round(6 + b * 17);
      const paint = new Uint8ClampedArray(src.length);
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
        n.fill(0); sum.fill(0);
        let best = 0;
        for (let dy = -r; dy <= r; dy += step) for (let dx = -r; dx <= r; dx += step) {
          const j = (clamp(y + dy, h - 1) * w + clamp(x + dx, w - 1)) * 4;
          const q = ((lum(src, j) / 256) * bins) | 0;
          n[q]++; sum[q * 3] += src[j]; sum[q * 3 + 1] += src[j + 1]; sum[q * 3 + 2] += src[j + 2];
          if (n[q] > n[best]) best = q;
        }
        for (let ch = 0; ch < 3; ch++) paint[i + ch] = sum[best * 3 + ch] / n[best];
        paint[i + 3] = src[i + 3];
      }
      const e = wet ? sobel(paint, w, h) : null;
      map(paint, (v, _ch, i, x, y) => {
        if (e) return v + 12 - e[i / 4] * c;
        if (!oil) return v + (noise(x / (2 * k), y / (7 * k)) - 0.5) * c * 80;
        const up = (clamp(y - 2, h - 1) * w + clamp(x - 2, w - 1)) * 4;
        return (v - 128) * 1.1 + 128 + (lum(paint, i) - lum(paint, up)) * c * 1.4;
      });
      break;
    }
    case 'grain':
      map(src, (v, _ch, _i, x, y) => (v - 128) * (1 + c * 0.6) + 128 + grainAt(x, y, (1 + b * 4) * k) * a * 140);
      break;
    case 'accented': {
      const e = sobel(blur(src, w, h, rad(b * 4)), w, h);
      map(src, (v, _ch, i) => v + (c * 510 - 255 - v) * Math.min(1, (e[i / 4] / 90) * a));
      break;
    }
    case 'angled':
    case 'crosshatch': {
      const len = Math.max(2, rad(3 + a * 20)), cross = id === 'crosshatch';
      const smear = (angle: number) => {
        const cos = Math.cos(angle), sin = Math.sin(angle), o = new Uint8ClampedArray(src);
        for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
          const t0 = (hash(Math.floor((x * sin - y * cos) / (2 * k)), 7) - 0.5) * len;
          let R = 0, G = 0, B = 0;
          for (let s = 0; s < 7; s++) {
            const t = t0 + (s / 6 - 0.5) * len;
            const j = (clamp(y + sin * t, h - 1) * w + clamp(x + cos * t, w - 1)) * 4;
            R += src[j]; G += src[j + 1]; B += src[j + 2];
          }
          o[i] = R / 7; o[i + 1] = G / 7; o[i + 2] = B / 7;
        }
        return o;
      };
      const one = smear(cross ? Math.PI / 4 : c * Math.PI);
      const two = cross ? smear(-Math.PI / 4) : one;
      const soft = blur(src, w, h, rad(2));
      map(one, (v, ch, i) => {
        const mix = cross ? (v + two[i + ch]) / 2 + (v - two[i + ch]) * c : v;
        return mix + (src[i + ch] - soft[i + ch]) * b * 2;
      });
      break;
    }
    case 'ink': {
      const e = sobel(src, w, h), soft = blur(src, w, h, rad(2 + b * 6));
      map(src, (v, ch, i) => {
        const dark = lum(soft, i) - lum(src, i) > 18 - b * 14 || e[i / 4] > 110 - a * 90;
        return dark ? v * (1 - a) : 245 + (soft[i + ch] - 245) * c;
      });
      break;
    }
    case 'neon': {
      const e = sobel(src, w, h);
      const edges = new Uint8ClampedArray(src.length);
      for (let i = 0; i < edges.length; i += 4) { edges[i] = edges[i + 1] = edges[i + 2] = e[i / 4]; edges[i + 3] = src[i + 3]; }
      const glow = blur(edges, w, h, rad(1 + b * 14));
      const tint = [0, 8, 4].map((n) => { const q = (n + c * 12) % 12; return 1 - Math.max(0, Math.min(q - 3, 9 - q, 1)); });
      map(src, (v, ch, i) => v * 0.18 + (glow[i] * 4 + e[i / 4]) * a * tint[ch]);
      break;
    }
    case 'plastic': {
      const hm = blur(src, w, h, rad(1 + b * 8));
      map(src, (v, _ch, _i, x, y) => {
        const at = (dx: number) => lum(hm, (clamp(y + dx, h - 1) * w + clamp(x + dx, w - 1)) * 4);
        const slope = ((at(-rad(3)) - at(rad(3))) / 255) * (1 + c * 5);
        return v + slope * 50 + Math.pow(Math.min(1, Math.abs(slope)), 2) * a * 255;
      });
      break;
    }
    case 'halftone': {
      const cell = Math.max(3, (3 + a * 14) * k), cos = Math.SQRT1_2;
      map(src, (v, ch, i, x, y) => {
        const u = (x + y) * cos, t = (y - x) * cos;
        const cu = (Math.floor(u / cell) + 0.5) * cell, ct = (Math.floor(t / cell) + 0.5) * cell;
        const j = (clamp((cu + ct) * cos, h - 1) * w + clamp((cu - ct) * cos, w - 1)) * 4;
        const ink = Math.max(0, Math.min(1, (1 - lum(src, j) / 255 - 0.5) * (1 + b) + 0.5));
        const dot = Math.hypot(u - cu, t - ct) < Math.sqrt(ink) * cell * 0.7;
        const color = src[j + ch] * c;
        return dot ? color : 255;
      });
      break;
    }
  }
}

/** Fabric filter: saved with the project, original pixels are never overwritten. */
export class SpiexelGallery extends filters.BaseFilter<'SpiexelGallery'> {
  static type = 'SpiexelGallery';
  static defaults = { effect: 'glass', params: [40, 50, 25] as Params };
  declare effect: string;
  declare params: Params;
  applyTo2d({ imageData }: { imageData: ImageData }) { runFilter(imageData, this.effect, this.params); }
  isNeutralState() { return false; }
}
classRegistry.setClass(SpiexelGallery);

// These kernels are CPU-only, so images carrying one run their whole chain on the 2D backend.
// Every other image keeps the default (WebGL) backend.
const cpu = new Canvas2dFilterBackend();
const applyAll = FabricImage.prototype.applyFilters;
FabricImage.prototype.applyFilters = function (this: FabricImage, list = this.filters || []) {
  if (!list.some((f) => f instanceof SpiexelGallery)) return applyAll.call(this, list);
  const previous = getFilterBackend();
  setFilterBackend(cpu);
  try { return applyAll.call(this, list); } finally { setFilterBackend(previous); }
};
