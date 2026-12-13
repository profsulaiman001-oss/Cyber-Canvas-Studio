/**
 * Spiexel canvas background artwork presets.
 *
 * 100% offline: every preset is painted procedurally on an offscreen canvas
 * (seeded noise, gradients, vector shapes), so nothing is fetched and no image
 * files ship in the bundle. The same painter produces the small picker
 * thumbnail and the full-resolution artboard background (up to 2048px on the
 * longest side), so what you tap is exactly what you get.
 *
 * Painters only use relative units (fractions of the longest side), which keeps
 * the look identical at any size or aspect ratio. All randomness is seeded, so
 * a preset always renders the same artwork.
 */

export type CanvasBgPresetGroup = 'wedding' | 'marble' | 'studio';

export interface CanvasBgPreset {
  id: string;
  name: string;
  group: CanvasBgPresetGroup;
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

export const CANVAS_BG_PRESET_GROUPS: Array<{ id: CanvasBgPresetGroup; label: string }> = [
  { id: 'wedding', label: 'Wedding & Floral' },
  { id: 'marble', label: 'Marble & Luxury Surfaces' },
  { id: 'studio', label: 'Editorial & Studio' },
];

/** Longest side (px) bounds of the baked artboard bitmap. */
export const PRESET_MAX_LONGEST = 2048;
export const PRESET_MIN_LONGEST = 1600;

/* ─── helpers ─── */

type RGB = [number, number, number];
type Rand = () => number;

function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c: RGB, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const range = (rand: Rand, a: number, b: number) => a + (b - a) * rand();
const pick = <T,>(rand: Rand, items: T[]): T => items[Math.floor(rand() * items.length) % items.length];

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Seeded 2D value noise in [0, 1]. */
function makeNoise(seed: number): (x: number, y: number) => number {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(256);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = rand(); }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const h = (ix: number, iy: number) => vals[perm[(perm[ix & 255] + iy) & 255]];
    const a = h(xi, yi);
    const b = h(xi + 1, yi);
    const c = h(xi, yi + 1);
    const d = h(xi + 1, yi + 1);
    return lerp(lerp(a, b, xf), lerp(c, d, xf), yf);
  };
}

function fbm(noise: (x: number, y: number) => number, x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += noise(fx, fy) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fy *= 2.03;
  }
  return sum / norm;
}

/**
 * Evaluates `fn` on a low-resolution grid (longest side = `longest` px) and
 * returns it as a canvas. Coordinates handed to `fn` are in "unit space"
 * (longest side = 1), so the result is resolution independent. Drawn upscaled
 * it gives smooth organic fields (marble clouds, silk folds, concrete) at a
 * fraction of the cost of per-pixel work at full size.
 */
function field(w: number, h: number, longest: number, fn: (ux: number, uy: number) => RGB): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(w, h));
  const fw = Math.max(2, Math.round(w * scale));
  const fh = Math.max(2, Math.round(h * scale));
  const canvas = makeCanvas(fw, fh);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const image = ctx.createImageData(fw, fh);
  const data = image.data;
  const unit = Math.max(fw, fh);
  let p = 0;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const c = fn(x / unit, y / unit);
      data[p++] = c[0] < 0 ? 0 : c[0] > 255 ? 255 : c[0];
      data[p++] = c[1] < 0 ? 0 : c[1] > 255 ? 255 : c[1];
      data[p++] = c[2] < 0 ? 0 : c[2] > 255 ? 255 : c[2];
      data[p++] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function drawField(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, w: number, h: number) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  ctx.restore();
}

const NOISE_TILES = new Map<number, HTMLCanvasElement>();
function noiseTile(seed: number, size = 256): HTMLCanvasElement {
  const cached = NOISE_TILES.get(seed);
  if (cached) return cached;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(seed);
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (rand() + rand() + rand() - 1.5) * 110;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  NOISE_TILES.set(seed, canvas);
  return canvas;
}

/** Film / paper grain: a tiled noise tile blended over everything painted so far. */
function grain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  amount: number,
  seed: number,
  mode: GlobalCompositeOperation = 'overlay',
  tileScale = Math.max(0.5, Math.max(w, h) / 1600),
) {
  const pattern = ctx.createPattern(noiseTile(seed), 'repeat');
  if (!pattern) return;
  if (typeof DOMMatrix !== 'undefined' && pattern.setTransform) pattern.setTransform(new DOMMatrix().scale(tileScale));
  ctx.save();
  ctx.globalAlpha = amount;
  ctx.globalCompositeOperation = mode;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function vignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, color: RGB = [0, 0, 0]) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(1, rgba(color, strength));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: RGB, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.5, rgba(color, alpha * 0.35));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function linearFill(ctx: CanvasRenderingContext2D, w: number, h: number, angleDeg: number, stops: Array<[number, RGB, number?]>) {
  const rad = (angleDeg * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;
  const half = Math.abs((w / 2) * Math.cos(rad)) + Math.abs((h / 2) * Math.sin(rad));
  const g = ctx.createLinearGradient(cx - Math.cos(rad) * half, cy - Math.sin(rad) * half, cx + Math.cos(rad) * half, cy + Math.sin(rad) * half);
  for (const [o, c, a] of stops) g.addColorStop(o, rgba(c, a ?? 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Smooth closed organic outline through jittered radial points. */
function blobPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rand: Rand, points = 12, jitter = 0.28, stretch = 1) {
  const pts: Array<[number, number]> = [];
  const rot = rand() * Math.PI * 2;
  for (let i = 0; i < points; i++) {
    const a = rot + (i / points) * Math.PI * 2;
    const rr = r * (1 - jitter / 2 + rand() * jitter);
    pts.push([cx + Math.cos(a) * rr * stretch, cy + Math.sin(a) * rr]);
  }
  ctx.beginPath();
  const mid = (i: number): [number, number] => {
    const a = pts[i % points];
    const b = pts[(i + 1) % points];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const start = mid(points - 1);
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < points; i++) {
    const m = mid(i);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  ctx.closePath();
}

/** Layered translucent blobs with a darker pooled edge: a watercolour wash. */
function watercolor(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: RGB, alpha: number, rand: Rand, layers = 6) {
  for (let i = 0; i < layers; i++) {
    ctx.fillStyle = rgba(color, alpha * (0.45 + rand() * 0.55));
    blobPath(ctx, cx + (rand() - 0.5) * r * 0.2, cy + (rand() - 0.5) * r * 0.2, r * (0.62 + rand() * 0.38), rand, 13, 0.34);
    ctx.fill();
  }
  ctx.strokeStyle = rgba(mix(color, [0, 0, 0], 0.18), alpha * 0.7);
  ctx.lineWidth = Math.max(1, r * 0.012);
  blobPath(ctx, cx, cy, r * 0.92, rand, 15, 0.3);
  ctx.stroke();
}

/** Four-pointed glint used for stars and gold sparkles. */
function glint(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: RGB, alpha: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(size * 0.12, -size * 0.12, size, 0);
  ctx.quadraticCurveTo(size * 0.12, size * 0.12, 0, size);
  ctx.quadraticCurveTo(-size * 0.12, size * 0.12, -size, 0);
  ctx.quadraticCurveTo(-size * 0.12, -size * 0.12, 0, -size);
  ctx.fill();
  ctx.restore();
}

/* ─── shared botanical pieces ─── */

interface RosePalette { light: RGB; base: RGB; mid: RGB; deep: RGB }

function drawRose(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, pal: RosePalette, rand: Rand) {
  // Soft pooled wash under the bloom.
  watercolor(ctx, x, y, r * 1.02, pal.base, 0.2, rand, 5);
  const bg = ctx.createRadialGradient(x - r * 0.15, y - r * 0.2, r * 0.05, x, y, r);
  bg.addColorStop(0, rgba(pal.light, 0.85));
  bg.addColorStop(0.55, rgba(pal.base, 0.7));
  bg.addColorStop(1, rgba(pal.mid, 0.25));
  ctx.fillStyle = bg;
  blobPath(ctx, x, y, r * 0.92, rand, 14, 0.12);
  ctx.fill();

  // Concentric rings of crescent petals, outermost first.
  const rings = 5;
  for (let k = 0; k < rings; k++) {
    const rr = r * (0.92 - k * 0.16);
    const count = 3 + (k % 2);
    const offset = rand() * Math.PI * 2;
    for (let p = 0; p < count; p++) {
      const a0 = offset + (p / count) * Math.PI * 2;
      const span = (Math.PI * 2 / count) * (0.95 + rand() * 0.25);
      const a1 = a0 + span;
      const am = (a0 + a1) / 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
      ctx.arc(x, y, rr, a0, a1);
      ctx.quadraticCurveTo(x + Math.cos(am) * rr * 0.42, y + Math.sin(am) * rr * 0.42, x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
      const tone = mix(pal.mid, pal.deep, k / rings);
      const g = ctx.createRadialGradient(x, y, rr * 0.35, x, y, rr);
      g.addColorStop(0, rgba(tone, 0.5));
      g.addColorStop(1, rgba(pal.light, 0.5));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = rgba(pal.deep, 0.28 - k * 0.03);
      ctx.lineWidth = Math.max(1, r * 0.028);
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
  // Tight centre spiral.
  ctx.beginPath();
  for (let t = 0; t <= 1; t += 0.04) {
    const a = t * Math.PI * 5;
    const rr = r * 0.22 * (1 - t);
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = rgba(pal.deep, 0.5);
  ctx.lineWidth = Math.max(1, r * 0.03);
  ctx.stroke();
  // Wet highlight.
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.42, Math.PI * 1.05, Math.PI * 1.55);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.stroke();
}

function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, width: number, color: RGB, alpha: number, pointed: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (pointed) {
    ctx.bezierCurveTo(length * 0.25, -width, length * 0.75, -width * 0.8, length, 0);
    ctx.bezierCurveTo(length * 0.75, width * 0.8, length * 0.25, width, 0, 0);
  } else {
    ctx.bezierCurveTo(length * 0.1, -width * 1.15, length * 0.95, -width * 1.1, length, 0);
    ctx.bezierCurveTo(length * 0.95, width * 1.1, length * 0.1, width * 1.15, 0, 0);
  }
  const g = ctx.createLinearGradient(0, -width, 0, width);
  g.addColorStop(0, rgba(mix(color, [255, 255, 255], 0.3), alpha));
  g.addColorStop(0.5, rgba(mix(color, [0, 0, 0], 0.12), alpha));
  g.addColorStop(1, rgba(mix(color, [255, 255, 255], 0.2), alpha));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = rgba(mix(color, [0, 0, 0], 0.3), alpha * 0.55);
  ctx.lineWidth = Math.max(0.8, width * 0.07);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(length * 0.92, 0);
  ctx.stroke();
  ctx.restore();
}

interface SprigOptions { leaf: RGB; stem: RGB; leafLen: number; leafWidth: number; pointed: boolean; pairs: boolean; alpha: number }

/** Curved stem with leaves along it; used for eucalyptus and botanical sprigs. */
function drawSprig(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, bend: number, rand: Rand, o: SprigOptions) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const point = (t: number): [number, number, number] => {
    const off = Math.sin(t * Math.PI * 0.9) * bend * length;
    const slope = Math.cos(t * Math.PI * 0.9) * bend * Math.PI * 0.9;
    return [x + dx * t * length + nx * off, y + dy * t * length + ny * off, angle + Math.atan(slope)];
  };
  ctx.beginPath();
  for (let i = 0; i <= 30; i++) {
    const [px, py] = point(i / 30);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = rgba(o.stem, o.alpha);
  ctx.lineWidth = Math.max(1.2, length * 0.011);
  ctx.lineCap = 'round';
  ctx.stroke();

  const count = Math.max(5, Math.round(length / (o.leafLen * 0.7)));
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 0.4);
    const [px, py, a] = point(t);
    const taper = 1 - t * 0.45;
    const len = o.leafLen * taper * (0.85 + rand() * 0.3);
    const wid = o.leafWidth * taper * (0.9 + rand() * 0.2);
    const tone = mix(o.leaf, [255, 255, 255], rand() * 0.18);
    const spread = o.pointed ? 0.75 : 1.15;
    if (o.pairs) {
      drawLeaf(ctx, px, py, a - spread + (rand() - 0.5) * 0.25, len, wid, tone, o.alpha, o.pointed);
      drawLeaf(ctx, px, py, a + spread + (rand() - 0.5) * 0.25, len, wid, tone, o.alpha, o.pointed);
    } else {
      const side = i % 2 === 0 ? 1 : -1;
      drawLeaf(ctx, px, py, a + side * spread + (rand() - 0.5) * 0.3, len, wid, tone, o.alpha, o.pointed);
    }
  }
  // Terminal leaf.
  const [ex, ey, ea] = point(1);
  drawLeaf(ctx, ex, ey, ea, o.leafLen * 0.7, o.leafWidth * 0.6, o.leaf, o.alpha, o.pointed);
}

/** Warm paper base with a gentle light falloff and fibre grain. */
function paperBase(ctx: CanvasRenderingContext2D, w: number, h: number, light: RGB, dark: RGB, seed: number, grainAmount = 0.22) {
  linearFill(ctx, w, h, 135, [[0, light], [1, dark]]);
  glow(ctx, w * 0.5, h * 0.4, Math.max(w, h) * 0.8, [255, 255, 255], 0.35);
  grain(ctx, w, h, grainAmount, seed, 'overlay');
}

/* ─── 1. Blush Watercolor Roses & Eucalyptus ─── */

function paintBlushRoses(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(2101);
  paperBase(ctx, w, h, [255, 249, 244], [247, 233, 226], 11, 0.2);

  const rose: RosePalette = { light: [255, 232, 228], base: [240, 178, 178], mid: [222, 132, 144], deep: [176, 84, 104] };
  const roseDusty: RosePalette = { light: [252, 226, 218], base: [232, 160, 156], mid: [210, 118, 122], deep: [160, 72, 88] };

  const cluster = (ox: number, oy: number, dir: number) => {
    // dir: 1 = anchored top-left, -1 = anchored bottom-right.
    const X = (f: number) => ox + dir * f * u;
    const Y = (f: number) => oy + dir * f * u;
    watercolor(ctx, X(0.1), Y(0.1), u * 0.4, [244, 196, 196], 0.12, rand, 7);
    watercolor(ctx, X(0.2), Y(0.04), u * 0.26, [190, 208, 188], 0.1, rand, 5);
    const sprig = (fx: number, fy: number, ang: number, len: number, bend: number) =>
      drawSprig(ctx, X(fx), Y(fy), ang, len * u, bend, rand, {
        leaf: [128, 160, 146], stem: [104, 128, 114], leafLen: u * 0.07, leafWidth: u * 0.036, pointed: false, pairs: false, alpha: 0.78,
      });
    const base = dir === 1 ? Math.PI * 0.18 : Math.PI * 1.18;
    sprig(0.02, 0.12, base - 0.05, 0.42, 0.1);
    sprig(0.1, 0.02, base + 0.55, 0.36, -0.12);
    sprig(-0.02, 0.2, base - 0.5, 0.3, 0.12);
    drawRose(ctx, X(0.1), Y(0.1), u * 0.095, rose, rand);
    drawRose(ctx, X(0.22), Y(0.06), u * 0.065, roseDusty, rand);
    drawRose(ctx, X(0.05), Y(0.23), u * 0.068, roseDusty, rand);
    drawRose(ctx, X(0.19), Y(0.2), u * 0.05, rose, rand);
    // Buds and small blossoms.
    for (let i = 0; i < 6; i++) {
      const bx = X(range(rand, 0.04, 0.36));
      const by = Y(range(rand, 0.04, 0.34));
      watercolor(ctx, bx, by, u * range(rand, 0.012, 0.022), [236, 168, 170], 0.32, rand, 3);
    }
  };
  cluster(-u * 0.02, -u * 0.02, 1);
  cluster(w + u * 0.02, h + u * 0.02, -1);

  // Light wash speckle spatter.
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = rgba(pick(rand, [[236, 168, 170], [150, 178, 156]] as RGB[]), range(rand, 0.1, 0.3));
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, u * range(rand, 0.0008, 0.003), 0, Math.PI * 2);
    ctx.fill();
  }
  grain(ctx, w, h, 0.12, 13, 'soft-light');
}

/* ─── 2. Ivory & Gold Leaf Foil ─── */

function paintGoldLeaf(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(3307);
  paperBase(ctx, w, h, [255, 251, 241], [240, 230, 208], 21, 0.28);

  const foil = (cx: number, cy: number, size: number) => {
    const points = 5 + Math.floor(rand() * 5);
    const rot = rand() * Math.PI * 2;
    ctx.beginPath();
    for (let i = 0; i < points; i++) {
      const a = rot + (i / points) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const r = size * range(rand, 0.45, 1);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r * range(rand, 0.65, 1);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const ang = rand() * Math.PI * 2;
    const g = ctx.createLinearGradient(cx - Math.cos(ang) * size, cy - Math.sin(ang) * size, cx + Math.cos(ang) * size, cy + Math.sin(ang) * size);
    const hue = rand();
    g.addColorStop(0, rgba(hue > 0.5 ? [184, 134, 11] : [168, 118, 20], 0.96));
    g.addColorStop(0.35, rgba([246, 226, 122], 0.98));
    g.addColorStop(0.62, rgba([212, 168, 44], 0.97));
    g.addColorStop(1, rgba([150, 104, 18], 0.95));
    ctx.save();
    ctx.shadowColor = 'rgba(90,60,10,0.28)';
    ctx.shadowBlur = size * 0.18;
    ctx.shadowOffsetX = size * 0.05;
    ctx.shadowOffsetY = size * 0.07;
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    // Crinkle creases.
    ctx.save();
    ctx.clip();
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = rgba(i % 2 ? [255, 244, 190] : [120, 80, 10], 0.28);
      ctx.lineWidth = Math.max(0.8, size * 0.025);
      ctx.beginPath();
      const sx = cx + (rand() - 0.5) * size * 1.5;
      const sy = cy + (rand() - 0.5) * size * 1.5;
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (rand() - 0.5) * size, sy + (rand() - 0.5) * size);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Foil gathers toward the top-right and bottom-left corners, like leafing
  // pressed along a torn edge, leaving the centre calm for text.
  const density = (x: number, y: number) => {
    const d1 = Math.hypot(x - w, y) / u;
    const d2 = Math.hypot(x, y - h) / u;
    return Math.max(clamp01(1 - d1 / 0.5), clamp01(1 - d2 / 0.45));
  };
  for (let i = 0; i < 3200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const d = density(x, y);
    if (rand() > d * d + 0.015) continue;
    foil(x, y, u * (0.006 + rand() * rand() * 0.05 * (0.4 + d)));
  }
  // Fine foil dust.
  for (let i = 0; i < 700; i++) {
    const x = rand() * w;
    const y = rand() * h;
    if (rand() > density(x, y) * 0.8 + 0.05) continue;
    ctx.fillStyle = rgba([226, 186, 70], range(rand, 0.4, 0.9));
    ctx.fillRect(x, y, u * 0.0016, u * 0.0016);
  }
  grain(ctx, w, h, 0.12, 22, 'soft-light');
}

/* ─── 3. Royal Wedding Damask ─── */

function damaskTile(tw: number, th: number, fill: RGB): HTMLCanvasElement {
  const canvas = makeCanvas(tw, th);
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const cx = tw / 2;
  const mirror = (draw: () => void) => {
    draw();
    g.save();
    g.translate(tw, 0);
    g.scale(-1, 1);
    draw();
    g.restore();
  };
  g.fillStyle = rgba(fill, 1);
  // Central ogee bloom.
  g.beginPath();
  g.moveTo(cx, th * 0.1);
  g.bezierCurveTo(cx + tw * 0.22, th * 0.26, cx + tw * 0.2, th * 0.5, cx, th * 0.64);
  g.bezierCurveTo(cx - tw * 0.2, th * 0.5, cx - tw * 0.22, th * 0.26, cx, th * 0.1);
  g.fill();
  // Petal cut-outs.
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.moveTo(cx, th * 0.2);
  g.bezierCurveTo(cx + tw * 0.09, th * 0.31, cx + tw * 0.08, th * 0.43, cx, th * 0.5);
  g.bezierCurveTo(cx - tw * 0.08, th * 0.43, cx - tw * 0.09, th * 0.31, cx, th * 0.2);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  g.beginPath();
  g.ellipse(cx, th * 0.35, tw * 0.025, th * 0.06, 0, 0, Math.PI * 2);
  g.fill();
  // Scrolling acanthus leaves.
  mirror(() => {
    g.beginPath();
    g.moveTo(cx + tw * 0.03, th * 0.62);
    g.bezierCurveTo(cx + tw * 0.3, th * 0.6, cx + tw * 0.42, th * 0.4, cx + tw * 0.36, th * 0.22);
    g.bezierCurveTo(cx + tw * 0.3, th * 0.34, cx + tw * 0.22, th * 0.45, cx + tw * 0.08, th * 0.52);
    g.bezierCurveTo(cx + tw * 0.18, th * 0.55, cx + tw * 0.2, th * 0.6, cx + tw * 0.03, th * 0.62);
    g.fill();
    g.beginPath();
    g.moveTo(cx + tw * 0.04, th * 0.7);
    g.bezierCurveTo(cx + tw * 0.28, th * 0.74, cx + tw * 0.4, th * 0.86, cx + tw * 0.32, th * 0.96);
    g.bezierCurveTo(cx + tw * 0.26, th * 0.88, cx + tw * 0.16, th * 0.84, cx + tw * 0.04, th * 0.8);
    g.fill();
    g.beginPath();
    g.moveTo(cx + tw * 0.1, th * 0.14);
    g.bezierCurveTo(cx + tw * 0.26, th * 0.06, cx + tw * 0.38, th * 0.1, cx + tw * 0.4, th * 0.02);
    g.bezierCurveTo(cx + tw * 0.3, th * 0.02, cx + tw * 0.2, th * 0.05, cx + tw * 0.1, th * 0.14);
    g.fill();
    g.beginPath();
    g.arc(cx + tw * 0.44, th * 0.5, tw * 0.018, 0, Math.PI * 2);
    g.fill();
    // Curling scroll stem.
    g.strokeStyle = rgba(fill, 1);
    g.lineWidth = tw * 0.026;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx + tw * 0.04, th * 0.66);
    g.bezierCurveTo(cx + tw * 0.3, th * 0.7, cx + tw * 0.47, th * 0.6, cx + tw * 0.43, th * 0.48);
    g.bezierCurveTo(cx + tw * 0.4, th * 0.4, cx + tw * 0.32, th * 0.43, cx + tw * 0.35, th * 0.49);
    g.stroke();
  });
  // Lower tulip and pearls.
  g.beginPath();
  g.moveTo(cx, th * 0.68);
  g.bezierCurveTo(cx + tw * 0.1, th * 0.76, cx + tw * 0.1, th * 0.88, cx, th * 0.96);
  g.bezierCurveTo(cx - tw * 0.1, th * 0.88, cx - tw * 0.1, th * 0.76, cx, th * 0.68);
  g.fill();
  [0.04, 0.075, 0.1].forEach((y, i) => {
    g.beginPath();
    g.arc(cx, th * y - th * 0.02, tw * (0.016 - i * 0.002), 0, Math.PI * 2);
    g.fill();
  });
  return canvas;
}

function paintDamask(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  linearFill(ctx, w, h, 160, [[0, [92, 18, 38]], [0.5, [64, 10, 26]], [1, [38, 5, 16]]]);
  // Pattern: half-drop repeat, embossed (shadow + highlight + gold tone).
  const tw = Math.round(u * 0.17);
  const th = Math.round(tw * 1.45);
  const shadow = damaskTile(tw, th, [20, 0, 8]);
  const gold = damaskTile(tw, th, [214, 168, 82]);
  const light = damaskTile(tw, th, [255, 226, 160]);
  const cols = Math.ceil(w / tw) + 2;
  const rows = Math.ceil(h / th) + 2;
  const e = Math.max(1, u * 0.0012);
  for (let i = -1; i < cols; i++) {
    for (let j = -1; j < rows; j++) {
      const x = i * tw - tw * 0.25;
      const y = j * th + (i % 2 ? th / 2 : 0) - th * 0.3;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(shadow, x + e * 2, y + e * 2);
      ctx.globalAlpha = 0.44;
      ctx.drawImage(gold, x, y);
      ctx.globalAlpha = 0.2;
      ctx.drawImage(light, x - e, y - e);
    }
  }
  ctx.globalAlpha = 1;
  // Satin sheen and richness.
  linearFill(ctx, w, h, 120, [[0, [255, 220, 200], 0], [0.38, [255, 214, 190], 0.14], [0.55, [255, 214, 190], 0], [1, [0, 0, 0], 0.22]]);
  vignette(ctx, w, h, 0.55, [10, 0, 4]);
  grain(ctx, w, h, 0.2, 33, 'overlay');
}

/* ─── 4. Sage Botanical Corner Wash ─── */

function paintSageBotanical(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(4409);
  paperBase(ctx, w, h, [252, 251, 246], [243, 241, 231], 41, 0.2);

  const corner = (ox: number, oy: number, dir: number) => {
    const X = (f: number) => ox + dir * f * u;
    const Y = (f: number) => oy + dir * f * u;
    // Layered sage washes bleeding in from the corner.
    watercolor(ctx, X(0.05), Y(0.05), u * 0.5, [176, 198, 170], 0.11, rand, 8);
    watercolor(ctx, X(0.14), Y(0.02), u * 0.3, [150, 178, 150], 0.1, rand, 6);
    watercolor(ctx, X(0.02), Y(0.16), u * 0.28, [196, 210, 176], 0.12, rand, 6);
    const base = dir === 1 ? Math.PI * 0.2 : Math.PI * 1.2;
    const sprigs: Array<[number, number, number, number, number, RGB, boolean]> = [
      [0.0, 0.05, base - 0.1, 0.5, 0.1, [118, 150, 120], true],
      [0.04, 0.0, base + 0.5, 0.46, -0.1, [140, 166, 132], true],
      [0.0, 0.16, base - 0.6, 0.36, 0.14, [96, 128, 104], false],
      [0.1, 0.0, base + 0.85, 0.3, -0.12, [162, 182, 144], false],
    ];
    for (const [fx, fy, ang, len, bend, leaf, pointed] of sprigs) {
      drawSprig(ctx, X(fx), Y(fy), ang, len * u, bend, rand, {
        leaf, stem: mix(leaf, [40, 60, 44], 0.4), leafLen: u * (pointed ? 0.058 : 0.04), leafWidth: u * (pointed ? 0.016 : 0.022), pointed, pairs: pointed, alpha: 0.7,
      });
    }
    // Little berries.
    for (let i = 0; i < 12; i++) {
      const bx = X(range(rand, 0.02, 0.3));
      const by = Y(range(rand, 0.02, 0.3));
      ctx.fillStyle = rgba([112, 140, 112], range(rand, 0.35, 0.6));
      ctx.beginPath();
      ctx.arc(bx, by, u * range(rand, 0.003, 0.0065), 0, Math.PI * 2);
      ctx.fill();
    }
  };
  corner(-u * 0.02, -u * 0.02, 1);
  corner(w + u * 0.02, h + u * 0.02, -1);
  grain(ctx, w, h, 0.1, 43, 'soft-light');
}

/* ─── 5 & 6. Marble engine ─── */

interface MarbleOptions {
  seed: number;
  bgA: RGB;
  bgB: RGB;
  cloud: RGB;
  vein: RGB;
  veinAlpha: number;
  veinPower: number;
  veinCount: number;
  goldWidth: number;
  gloss: number;
  grainAmount: number;
  vignetteStrength: number;
}

function goldVein(ctx: CanvasRenderingContext2D, rand: Rand, x: number, y: number, angle: number, steps: number, width: number, u: number, depth: number, goldA: RGB, goldB: RGB) {
  const pts: Array<[number, number]> = [[x, y]];
  // Long, flowing veins: the heading follows two slow sine waves (no random
  // walk), so veins sweep across the stone instead of curling into knots.
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const f1 = range(rand, 0.018, 0.034);
  const f2 = range(rand, 0.06, 0.1);
  const a1 = range(rand, 0.1, 0.26);
  const a2 = range(rand, 0.03, 0.09);
  const step = u * 0.0065;
  const branches: Array<[number, number, number, number]> = [];
  for (let i = 0; i < steps; i++) {
    const a = angle + Math.sin(i * f1 + p1) * a1 + Math.sin(i * f2 + p2) * a2;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push([x, y]);
    if (depth < 2 && i > 12 && i < steps - 20 && rand() < 0.02) {
      branches.push([x, y, a + (rand() < 0.5 ? -1 : 1) * range(rand, 0.18, 0.45), steps * range(rand, 0.22, 0.4)]);
    }
  }
  // Width swells in the middle and tapers to a hairline at both ends.
  const stroke = (lw: number, color: string) => {
    ctx.strokeStyle = color;
    const last = pts.length - 1;
    for (let i = 1; i <= last; i++) {
      const t = i / last;
      ctx.lineWidth = Math.max(0.6, lw * (0.25 + 0.75 * Math.pow(Math.sin(Math.PI * t), 0.7)));
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    }
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Soft glow, body, bright core: three passes keep the vein looking metallic.
  stroke(width * 4.2, rgba(goldA, 0.08));
  stroke(width * 1.7, rgba(goldA, 0.5));
  stroke(Math.max(0.8, width * 0.75), rgba(goldB, 0.95));
  for (const [bx, by, ba, bs] of branches) goldVein(ctx, rand, bx, by, ba, Math.round(bs), width * 0.6, u, depth + 1, goldA, goldB);
}

function paintMarble(ctx: CanvasRenderingContext2D, w: number, h: number, o: MarbleOptions) {
  const u = Math.max(w, h);
  const n1 = makeNoise(o.seed);
  const n2 = makeNoise(o.seed + 77);
  const n3 = makeNoise(o.seed + 151);
  const rot = 0.55;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const f = field(w, h, 640, (x, y) => {
    // Rotated, anisotropic coordinates: slow along the flow, fast across it,
    // so veins run in long diagonal sweeps like real quarried stone.
    const rx = x * cr - y * sr;
    const ry = x * sr + y * cr;
    const wx = fbm(n1, rx * 1.4 + 5, ry * 1.4 + 1, 3) - 0.5;
    const wy = fbm(n2, rx * 1.1 + 9, ry * 1.1 + 4, 3) - 0.5;
    const sx = rx * 1.7 + wx * 2.0;
    const sy = ry * 4.4 + wy * 2.6;
    const cloud = fbm(n3, sx * 0.9, sy * 0.6, 4);
    const patch = smooth(clamp01((fbm(n1, sx * 0.5 + 3, sy * 0.35 + 7, 3) - 0.35) * 2.4));
    const ridge = 1 - Math.abs(2 * fbm(n2, sx * 1.0 + 11, sy * 0.8 + 3, 4) - 1);
    const veinMain = Math.pow(ridge, o.veinPower);
    const ridge2 = 1 - Math.abs(2 * fbm(n3, sx * 2.3 + 1, sy * 1.9 + 8, 3) - 1);
    const veinFine = Math.pow(ridge2, o.veinPower * 1.4) * 0.55;
    let c = mix(o.bgA, o.bgB, cloud);
    c = mix(c, o.cloud, patch * 0.5);
    c = mix(c, o.vein, clamp01(veinMain * o.veinAlpha + veinFine * o.veinAlpha * 0.6));
    return c;
  });
  drawField(ctx, f, w, h);

  // Crisp metallic gold veins, drawn at full resolution.
  const rand = mulberry32(o.seed * 7 + 3);
  const goldA: RGB = [176, 128, 28];
  const goldB: RGB = [246, 220, 126];
  // Veins follow the same diagonal flow as the stone's own veining.
  for (let i = 0; i < o.veinCount; i++) {
    const fromLeft = rand() < 0.5;
    const x = fromLeft ? -u * 0.03 : rand() * w * 0.9;
    const y = fromLeft ? h * range(rand, 0.25, 1) : h + u * 0.03;
    const ang = -rot + range(rand, -0.22, 0.22);
    goldVein(ctx, rand, x, y, ang, Math.round(range(rand, 170, 290)), u * o.goldWidth * range(rand, 0.75, 1.25), u, 0, goldA, goldB);
  }

  // Polished stone gloss.
  linearFill(ctx, w, h, 125, [[0, [255, 255, 255], 0], [0.32, [255, 255, 255], o.gloss], [0.5, [255, 255, 255], 0], [1, [0, 0, 0], o.gloss * 0.5]]);
  if (o.vignetteStrength > 0) vignette(ctx, w, h, o.vignetteStrength, [0, 0, 0]);
  grain(ctx, w, h, o.grainAmount, o.seed + 5, 'soft-light');
}

const paintCarrara = (ctx: CanvasRenderingContext2D, w: number, h: number) =>
  paintMarble(ctx, w, h, {
    seed: 5501,
    bgA: [250, 250, 249],
    bgB: [226, 228, 230],
    cloud: [206, 210, 216],
    vein: [132, 138, 148],
    veinAlpha: 0.78,
    veinPower: 16,
    veinCount: 3,
    goldWidth: 0.0034,
    gloss: 0.16,
    grainAmount: 0.18,
    vignetteStrength: 0.08,
  });

const paintMarquina = (ctx: CanvasRenderingContext2D, w: number, h: number) =>
  paintMarble(ctx, w, h, {
    seed: 6607,
    bgA: [12, 12, 15],
    bgB: [34, 34, 40],
    cloud: [52, 52, 60],
    vein: [236, 232, 222],
    veinAlpha: 0.82,
    veinPower: 18,
    veinCount: 4,
    goldWidth: 0.0042,
    gloss: 0.1,
    grainAmount: 0.2,
    vignetteStrength: 0.35,
  });

/* ─── 7. Pastel Terrazzo Stone ─── */

function paintTerrazzo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(7703);
  paperBase(ctx, w, h, [247, 240, 232], [236, 227, 216], 71, 0.34);

  // Fine speckle through the cement.
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rgba(pick(rand, [[176, 160, 148], [206, 190, 176], [120, 110, 104], [255, 255, 255]] as RGB[]), range(rand, 0.18, 0.5));
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, u * range(rand, 0.0005, 0.0016), 0, Math.PI * 2);
    ctx.fill();
  }

  const palette: RGB[] = [
    [240, 178, 178], [244, 196, 172], [186, 206, 178], [172, 198, 214], [208, 190, 222], [246, 218, 150],
    [250, 228, 220], [200, 120, 96], [96, 92, 100], [226, 160, 150],
  ];
  const placed: Array<[number, number, number]> = [];
  const target = 760;
  let attempts = 0;
  while (placed.length < target && attempts < 14000) {
    attempts++;
    const t = rand();
    const r = u * (0.0075 + Math.pow(t, 2.7) * 0.058);
    const x = rand() * (w + r * 2) - r;
    const y = rand() * (h + r * 2) - r;
    let clear = true;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (Math.hypot(p[0] - x, p[1] - y) < (p[2] + r) * 0.98) { clear = false; break; }
    }
    if (!clear) continue;
    placed.push([x, y, r]);
    const base = rand() < 0.14 ? pick(rand, [palette[7], palette[8]]) : pick(rand, palette);
    const points = 6 + Math.floor(rand() * 4);
    const rot = rand() * Math.PI * 2;
    const squash = range(rand, 0.62, 1);
    ctx.beginPath();
    for (let i = 0; i < points; i++) {
      const a = rot + (i / points) * Math.PI * 2;
      const rr = r * range(rand, 0.62, 1);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * squash;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, rgba(mix(base, [255, 255, 255], 0.22), 1));
    g.addColorStop(1, rgba(mix(base, [0, 0, 0], 0.1), 1));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgba(mix(base, [0, 0, 0], 0.22), 0.5);
    ctx.lineWidth = Math.max(0.8, r * 0.06);
    ctx.stroke();
    // Tiny mineral flecks in bigger chips.
    if (r > u * 0.012) {
      ctx.save();
      ctx.clip();
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = rgba(rand() < 0.5 ? [255, 255, 255] : mix(base, [0, 0, 0], 0.3), 0.35);
        ctx.beginPath();
        ctx.arc(x + (rand() - 0.5) * r, y + (rand() - 0.5) * r, r * range(rand, 0.02, 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  // Honed-stone finish.
  linearFill(ctx, w, h, 125, [[0, [255, 255, 255], 0.1], [0.5, [255, 255, 255], 0], [1, [0, 0, 0], 0.06]]);
  grain(ctx, w, h, 0.14, 72, 'soft-light');
}

/* ─── 8. Warm Linen & Cotton Cardstock ─── */

function paintLinen(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(8809);
  const n1 = makeNoise(8801);
  const n2 = makeNoise(8802);
  // Soft cotton mottling under the weave.
  const base = field(w, h, 420, (x, y) => {
    const t = fbm(n1, x * 5, y * 5, 4);
    const m = fbm(n2, x * 22, y * 22, 2);
    return mix([248, 240, 224], [230, 214, 188], clamp01(t * 0.9 + m * 0.25));
  });
  drawField(ctx, base, w, h);
  glow(ctx, w * 0.45, h * 0.35, u * 0.85, [255, 252, 244], 0.4);

  // Woven threads: warp (vertical) and weft (horizontal). Irregular pitch and
  // very low contrast keep it reading as fabric, not graph paper.
  ctx.lineCap = 'butt';
  for (let pass = 0; pass < 2; pass++) {
    const horizontal = pass === 0;
    const length = horizontal ? w : h;
    const extent = horizontal ? h : w;
    let pos = 0;
    while (pos < extent) {
      const pitch = Math.max(1.2, u * range(rand, 0.0009, 0.0019));
      pos += pitch;
      const dark = rand() < 0.5;
      ctx.strokeStyle = dark ? rgba([140, 108, 72], range(rand, 0.015, 0.06)) : rgba([255, 252, 242], range(rand, 0.04, 0.13));
      ctx.lineWidth = pitch * range(rand, 0.45, 0.95);
      ctx.beginPath();
      if (horizontal) { ctx.moveTo(0, pos); ctx.lineTo(length, pos); } else { ctx.moveTo(pos, 0); ctx.lineTo(pos, length); }
      ctx.stroke();
      // Occasional short slub (thicker thread segment).
      if (rand() < 0.035) {
        const start = rand() * length * 0.92;
        const len = length * range(rand, 0.015, 0.07);
        ctx.strokeStyle = rgba(rand() < 0.5 ? [160, 128, 92] : [255, 255, 250], range(rand, 0.07, 0.16));
        ctx.lineWidth = pitch * range(rand, 1, 1.6);
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(start, pos); ctx.lineTo(start + len, pos); } else { ctx.moveTo(pos, start); ctx.lineTo(pos, start + len); }
        ctx.stroke();
      }
    }
  }
  // Cotton fibres.
  for (let i = 0; i < 900; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const a = rand() * Math.PI * 2;
    const l = u * range(rand, 0.004, 0.016);
    ctx.strokeStyle = rgba(rand() < 0.55 ? [255, 253, 246] : [168, 138, 100], range(rand, 0.18, 0.4));
    ctx.lineWidth = Math.max(0.7, u * 0.0007);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.6 + (rand() - 0.5) * l * 0.5, y + Math.sin(a) * l * 0.6, x + Math.cos(a + 0.5) * l, y + Math.sin(a + 0.5) * l);
    ctx.stroke();
  }
  grain(ctx, w, h, 0.22, 81, 'overlay');
  vignette(ctx, w, h, 0.14, [120, 84, 40]);
}

/* ─── 9. Draped Silk Satin Folds ─── */

function paintSilk(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const n = makeNoise(9901);
  const n2 = makeNoise(9902);
  const angle = -0.5;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const ramp: Array<[number, RGB]> = [
    [0, [104, 52, 64]],
    [0.25, [152, 90, 98]],
    [0.5, [196, 134, 122]],
    [0.75, [238, 190, 168]],
    [0.92, [252, 226, 208]],
    [1, [255, 250, 242]],
  ];
  const sample = (v: number): RGB => {
    for (let i = 1; i < ramp.length; i++) {
      if (v <= ramp[i][0]) return mix(ramp[i - 1][1], ramp[i][1], (v - ramp[i - 1][0]) / (ramp[i][0] - ramp[i - 1][0]));
    }
    return ramp[ramp.length - 1][1];
  };
  const f = field(w, h, 760, (x, y) => {
    // Gentle low-frequency warp bends otherwise parallel folds into a drape.
    const wx = fbm(n, x * 1.1 + 3, y * 1.1 + 8, 3) - 0.5;
    const wy = fbm(n2, x * 0.9 + 1, y * 0.9 + 6, 3) - 0.5;
    const along = x * ca + y * sa;
    const across = -x * sa + y * ca;
    const t = (along * 7.2 + wx * 5.2 + wy * 2.6 + Math.sin(across * 3.1 + 1.2) * 0.9) * Math.PI;
    // Skewed sine: soft shoulder on one side of each fold, tight crease on the other.
    const fold = Math.sin(t + 0.85 * Math.sin(t));
    const fold2 = Math.sin(t * 0.47 + 1.9 + wy * 2.4);
    let l = clamp01(0.54 + 0.3 * fold + 0.2 * fold2);
    // Satin: narrow specular band on the crest, deep occlusion in the troughs.
    const spec = Math.pow(clamp01((l - 0.62) / 0.38), 2.2);
    const occl = Math.pow(clamp01((0.42 - l) / 0.42), 1.6);
    l = clamp01(l * 0.9 + spec * 0.4 - occl * 0.08);
    // Broad light falloff across the cloth.
    l *= 0.8 + 0.3 * (1 - Math.min(1, Math.hypot(x - 0.35, y - 0.3)));
    return sample(clamp01(l));
  });
  drawField(ctx, f, w, h);
  vignette(ctx, w, h, 0.34, [30, 6, 14]);
  grain(ctx, w, h, 0.08, 91, 'soft-light');
}

/* ─── 10. Starry Midnight Bokeh & Gold Dust ─── */

function paintMidnightBokeh(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(10103);
  linearFill(ctx, w, h, 100, [[0, [4, 8, 26]], [0.55, [10, 20, 52]], [1, [24, 14, 58]]]);
  // Nebula veils.
  glow(ctx, w * 0.2, h * 0.28, u * 0.7, [38, 62, 138], 0.34);
  glow(ctx, w * 0.82, h * 0.72, u * 0.75, [88, 44, 128], 0.3);
  glow(ctx, w * 0.6, h * 0.12, u * 0.5, [30, 104, 150], 0.16);

  ctx.globalCompositeOperation = 'lighter';
  // Stars.
  for (let i = 0; i < 900; i++) {
    const big = rand() < 0.04;
    ctx.fillStyle = rgba(pick(rand, [[255, 248, 226], [206, 224, 255], [255, 232, 188]] as RGB[]), range(rand, 0.3, big ? 1 : 0.85));
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, u * (big ? range(rand, 0.0012, 0.0022) : range(rand, 0.0004, 0.0011)), 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 26; i++) glint(ctx, rand() * w, rand() * h, u * range(rand, 0.008, 0.02), [255, 244, 214], range(rand, 0.4, 0.9));

  // Bokeh discs: dim interior with a brighter rim, like out-of-focus lights.
  for (let i = 0; i < 46; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = u * range(rand, 0.012, 0.07);
    const c = pick(rand, [[255, 186, 70], [255, 206, 100], [236, 160, 52], [255, 222, 140], [120, 168, 255]] as RGB[]);
    const g = ctx.createRadialGradient(x, y, r * 0.05, x, y, r);
    const a = range(rand, 0.09, 0.3);
    g.addColorStop(0, rgba(c, a * 0.6));
    g.addColorStop(0.72, rgba(c, a * 0.9));
    g.addColorStop(0.92, rgba(c, a * 1.7));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Gold dust drifting along a swooping band.
  for (let i = 0; i < 2600; i++) {
    const t = rand();
    const band = (rand() + rand() + rand() - 1.5) * 0.12;
    const x = t * w;
    const y = h * (0.62 - 0.38 * Math.sin(t * Math.PI * 1.15 + 0.4)) + band * h;
    const r = u * range(rand, 0.0005, 0.0019);
    ctx.fillStyle = rgba(pick(rand, [[255, 196, 70], [240, 168, 50], [255, 220, 120]] as RGB[]), range(rand, 0.4, 1));
    ctx.beginPath();
    ctx.arc(x, y, r * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  vignette(ctx, w, h, 0.4, [0, 0, 8]);
  grain(ctx, w, h, 0.1, 101, 'soft-light');
}

/* ─── 11. Brushed Dark Slate & Concrete ─── */

function paintSlate(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const u = Math.max(w, h);
  const rand = mulberry32(11203);
  const n1 = makeNoise(11201);
  const n2 = makeNoise(11202);
  // Cloudy concrete body with a cool slate undertone and visible tonal blotches.
  const f = field(w, h, 560, (x, y) => {
    const c = fbm(n1, x * 2.6, y * 2.6, 5);
    const m = fbm(n2, x * 8 + 4, y * 8 + 2, 4);
    const t = clamp01((c - 0.25) * 1.9 * 0.75 + m * 0.4);
    return mix([34, 42, 52], [118, 130, 144], t * t * 1.1);
  });
  drawField(ctx, f, w, h);

  // Slate cleft: faint horizontal strata.
  for (let i = 0; i < 30; i++) {
    const y = rand() * h;
    ctx.strokeStyle = rgba(rand() < 0.5 ? [0, 0, 0] : [190, 204, 222], range(rand, 0.06, 0.16));
    ctx.lineWidth = Math.max(1, u * range(rand, 0.0007, 0.0022));
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += w / 12) ctx.lineTo(x, y + (rand() - 0.5) * u * 0.012);
    ctx.stroke();
  }
  // Brushed streaks.
  for (let i = 0; i < 2600; i++) {
    const y = rand() * h;
    const x = rand() * w - u * 0.1;
    const len = u * range(rand, 0.1, 0.7);
    ctx.strokeStyle = rgba(rand() < 0.55 ? [232, 240, 250] : [0, 0, 0], range(rand, 0.02, 0.075));
    ctx.lineWidth = Math.max(0.6, u * range(rand, 0.0004, 0.0013));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (rand() - 0.5) * u * 0.002);
    ctx.stroke();
  }
  // Concrete pores.
  for (let i = 0; i < 1700; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = u * range(rand, 0.0006, 0.003);
    ctx.fillStyle = rgba([6, 8, 12], range(rand, 0.25, 0.6));
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * range(rand, 0.6, 1), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba([206, 216, 230], range(rand, 0.1, 0.26));
    ctx.beginPath();
    ctx.ellipse(x + r * 0.35, y + r * 0.4, r * 0.7, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Raking studio light.
  linearFill(ctx, w, h, 118, [[0, [206, 224, 246], 0.2], [0.45, [206, 224, 246], 0.02], [1, [0, 0, 0], 0.36]]);
  vignette(ctx, w, h, 0.38, [0, 0, 4]);
  grain(ctx, w, h, 0.3, 111, 'overlay');
}

/* ─── 12. Abstract Organic Arch & Terracotta Shapes ─── */

function archPath(ctx: CanvasRenderingContext2D, x: number, baseY: number, width: number, height: number) {
  const r = width / 2;
  ctx.beginPath();
  ctx.moveTo(x - r, baseY);
  ctx.lineTo(x - r, baseY - height + r);
  ctx.arc(x, baseY - height + r, r, Math.PI, 0);
  ctx.lineTo(x + r, baseY);
  ctx.closePath();
}

function paintArch(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const s = Math.min(w, h);
  const rand = mulberry32(12301);
  linearFill(ctx, w, h, 160, [[0, [243, 232, 214]], [1, [232, 216, 192]]]);

  const shadowed = (draw: () => void, dx = s * 0.012, dy = s * 0.016) => {
    ctx.save();
    ctx.shadowColor = 'rgba(90,50,30,0.22)';
    ctx.shadowBlur = s * 0.03;
    ctx.shadowOffsetX = dx;
    ctx.shadowOffsetY = dy;
    draw();
    ctx.restore();
  };
  const cx = w * 0.52;
  const baseY = h * 0.94;

  // Big terracotta arch with nested arches.
  const aw = s * 0.74;
  const ah = Math.min(h * 0.78, s * 1.08);
  shadowed(() => { archPath(ctx, cx, baseY, aw, ah); ctx.fillStyle = rgba([196, 104, 72], 1); ctx.fill(); });
  const tones: RGB[] = [[222, 138, 100], [236, 184, 150], [244, 214, 188]];
  tones.forEach((tone, i) => {
    const inset = aw * (0.13 + i * 0.12);
    archPath(ctx, cx, baseY, aw - inset * 2, ah - inset);
    ctx.fillStyle = rgba(tone, 1);
    ctx.fill();
  });

  // Sun disc and outline rainbow.
  shadowed(() => {
    ctx.fillStyle = rgba([226, 168, 72], 1);
    ctx.beginPath();
    ctx.arc(w * 0.2, h * 0.2, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.strokeStyle = rgba([196, 104, 72], 0.65);
  ctx.lineWidth = Math.max(2, s * 0.006);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(w * 0.83, h * 0.2 + s * 0.12, s * (0.07 + i * 0.045), Math.PI, 0);
    ctx.stroke();
  }

  // Organic blobs in sage / mustard / brown.
  const blob = (x: number, y: number, r: number, color: RGB, stretch = 1) => {
    shadowed(() => {
      ctx.fillStyle = rgba(color, 1);
      blobPath(ctx, x, y, r, rand, 11, 0.3, stretch);
      ctx.fill();
    });
  };
  blob(w * 0.16, h * 0.78, s * 0.17, [150, 164, 126], 1.15);
  blob(w * 0.88, h * 0.66, s * 0.13, [124, 78, 54], 0.9);
  blob(w * 0.78, h * 0.9, s * 0.09, [226, 168, 72], 1.2);
  blob(w * 0.3, h * 0.55, s * 0.055, [236, 184, 150], 1);
  // Small accents.
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = rgba(pick(rand, [[196, 104, 72], [150, 164, 126], [124, 78, 54]] as RGB[]), 0.85);
    ctx.beginPath();
    ctx.arc(w * range(rand, 0.06, 0.94), h * range(rand, 0.04, 0.5), s * range(rand, 0.008, 0.02), 0, Math.PI * 2);
    ctx.fill();
  }
  // Risograph-style paper grain over everything.
  grain(ctx, w, h, 0.36, 121, 'overlay');
  vignette(ctx, w, h, 0.1, [120, 70, 40]);
}

/* ─── library ─── */

export const CANVAS_BG_PRESETS: CanvasBgPreset[] = [
  { id: 'cbg-blush-roses', name: 'Blush Roses & Eucalyptus', group: 'wedding', paint: paintBlushRoses },
  { id: 'cbg-ivory-gold-leaf', name: 'Ivory & Gold Leaf Foil', group: 'wedding', paint: paintGoldLeaf },
  { id: 'cbg-royal-damask', name: 'Royal Wedding Damask', group: 'wedding', paint: paintDamask },
  { id: 'cbg-sage-botanical', name: 'Sage Botanical Corners', group: 'wedding', paint: paintSageBotanical },
  { id: 'cbg-carrara-gold', name: 'Carrara Marble & Gold', group: 'marble', paint: paintCarrara },
  { id: 'cbg-marquina-gold', name: 'Nero Marquina & Gold', group: 'marble', paint: paintMarquina },
  { id: 'cbg-pastel-terrazzo', name: 'Pastel Terrazzo Stone', group: 'marble', paint: paintTerrazzo },
  { id: 'cbg-linen-cardstock', name: 'Warm Linen Cardstock', group: 'marble', paint: paintLinen },
  { id: 'cbg-silk-satin', name: 'Draped Silk Satin', group: 'studio', paint: paintSilk },
  { id: 'cbg-midnight-bokeh', name: 'Midnight Bokeh & Gold Dust', group: 'studio', paint: paintMidnightBokeh },
  { id: 'cbg-dark-slate', name: 'Brushed Slate & Concrete', group: 'studio', paint: paintSlate },
  { id: 'cbg-organic-arch', name: 'Organic Arch & Terracotta', group: 'studio', paint: paintArch },
];

const BY_ID = new Map(CANVAS_BG_PRESETS.map((p) => [p.id, p]));
export const getCanvasBgPreset = (id: string | undefined | null): CanvasBgPreset | undefined => (id ? BY_ID.get(id) : undefined);

/** Output size for a design: aspect-exact, longest side clamped to 1600-2048px. */
export function presetRenderSize(designWidth: number, designHeight: number): { width: number; height: number } {
  const dw = Math.max(1, designWidth);
  const dh = Math.max(1, designHeight);
  const longest = Math.min(PRESET_MAX_LONGEST, Math.max(PRESET_MIN_LONGEST, Math.max(dw, dh)));
  const k = longest / Math.max(dw, dh);
  return { width: Math.max(1, Math.round(dw * k)), height: Math.max(1, Math.round(dh * k)) };
}

export function renderCanvasBgPreset(id: string, width: number, height: number): HTMLCanvasElement | null {
  const preset = BY_ID.get(id);
  if (!preset) return null;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  preset.paint(ctx, canvas.width, canvas.height);
  return canvas;
}

const THUMB_CACHE = new Map<string, string>();
const THUMB_W = 240;
const THUMB_H = 180;

/** Small JPEG data URL for the picker; painted once per id, then cached. */
export function getCanvasBgPresetThumb(id: string): string | null {
  const cached = THUMB_CACHE.get(id);
  if (cached) return cached;
  const canvas = renderCanvasBgPreset(id, THUMB_W, THUMB_H);
  if (!canvas) return null;
  const url = canvas.toDataURL('image/jpeg', 0.82);
  THUMB_CACHE.set(id, url);
  return url;
}
