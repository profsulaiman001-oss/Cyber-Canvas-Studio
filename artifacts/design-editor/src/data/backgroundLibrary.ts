/**
 * Spiexel premium & wedding background library.
 *
 * 100% offline: every background is painted procedurally on a canvas element
 * (gradients, seeded noise, vector shapes), so nothing is fetched and no image
 * files ship in the bundle. The same painter produces the small panel
 * thumbnail and the full-resolution layer that lib/addBackground.ts places on
 * the artboard, so what you tap is exactly what you get.
 *
 * Painters only use relative units (fractions of the canvas), which keeps the
 * look identical at any size or aspect ratio.
 */

export type BackgroundGroup = 'wedding' | 'modern';

export interface BackgroundDef {
  id: string;
  name: string;
  group: BackgroundGroup;
  tags: string[];
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

export const BACKGROUND_GROUPS: Array<{ id: BackgroundGroup; label: string }> = [
  { id: 'wedding', label: 'Wedding & Classic' },
  { id: 'modern', label: 'Modern & Studio' },
];

export const BACKGROUND_CATEGORY_LABEL = 'Backgrounds';

/* ─── helpers ─── */

type RGB = [number, number, number];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const rgba = (c: RGB | number[], a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * Evaluates a smooth colour field on a small grid and scales it up with
 * bilinear smoothing. Smooth fields (silk folds, aurora) stay crisp this way
 * while costing a fraction of a full-resolution per-pixel pass on phones.
 */
function paintField(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fn: (u: number, v: number) => RGB,
  res = 300,
): void {
  const k = res / Math.max(w, h);
  const sw = Math.max(2, Math.round(w * k));
  const sh = Math.max(2, Math.round(h * k));
  const small = makeCanvas(sw, sh);
  const sctx = small.getContext('2d');
  if (!sctx) return;
  const img = sctx.createImageData(sw, sh);
  const d = img.data;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const [r, g, b] = fn(x / (sw - 1), y / (sh - 1));
      const i = (y * sw + x) * 4;
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, w, h);
  ctx.restore();
}

/** Tiled film grain; `scale` keeps the grain size consistent across resolutions. */
function addGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
  seed: number,
  mode: GlobalCompositeOperation = 'overlay',
): void {
  const size = 192;
  const tile = makeCanvas(size, size);
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  const rnd = mulberry32(seed);
  const img = tctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (rnd() - 0.5) * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  const s = Math.max(1, Math.min(w, h) / 1000);
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.globalCompositeOperation = mode;
  ctx.scale(s, s);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w / s, h / s);
  ctx.restore();
}

function vignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, color: RGB = [0, 0, 0]): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(1, rgba(color, strength));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: RGB, a: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(c, a));
  g.addColorStop(0.55, rgba(c, a * 0.45));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function linearGrad(ctx: CanvasRenderingContext2D, w: number, h: number, deg: number, stops: Array<[number, string]>): CanvasGradient {
  const a = (deg * Math.PI) / 180;
  const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
  const cx = w / 2;
  const cy = h / 2;
  const g = ctx.createLinearGradient(cx - Math.sin(a) * half, cy + Math.cos(a) * half, cx + Math.sin(a) * half, cy - Math.cos(a) * half);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  return g;
}

/* ─── painters ─── */

function paintIvorySilk(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const shadow: RGB = [222, 208, 184];
  const light: RGB = [255, 252, 245];
  paintField(ctx, w, h, (u, v) => {
    const p = u * 0.92 + v * 0.38;
    const a = Math.sin(p * 13 + 2.4 * Math.sin(v * 3.1 + u * 1.7) + 1.2);
    const b = Math.sin(p * 27 + 1.6 * Math.sin(u * 5.3 - v * 2.2));
    const c = Math.sin(p * 5 - v * 2.5);
    const t = clamp01(0.52 + 0.27 * a + 0.09 * b + 0.14 * c);
    return mix(shadow, light, Math.pow(t, 1.1));
  }, 340);
  ctx.fillStyle = linearGrad(ctx, w, h, 135, [[0, 'rgba(255,255,255,0.22)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(196,170,120,0.2)']]);
  ctx.fillRect(0, 0, w, h);
  addGrain(ctx, w, h, 0.06, 11);
}

function paintChampagneLinen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = linearGrad(ctx, w, h, 160, [[0, '#f3e6cb'], [0.55, '#ead9b6'], [1, '#e0cba3']]);
  ctx.fillRect(0, 0, w, h);
  const size = 96;
  const tile = makeCanvas(size, size);
  const t = tile.getContext('2d');
  if (t) {
    const rnd = mulberry32(23);
    for (let i = 0; i < size; i += 2) {
      t.fillStyle = `rgba(120,92,50,${0.03 + rnd() * 0.07})`;
      t.fillRect(i, 0, 1, size);
      t.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.09})`;
      t.fillRect(0, i, size, 1);
      t.fillStyle = `rgba(120,92,50,${0.02 + rnd() * 0.05})`;
      t.fillRect(0, i + 1, size, 1);
    }
    const p = ctx.createPattern(tile, 'repeat');
    if (p) {
      const s = Math.max(1, Math.min(w, h) / 560);
      ctx.save();
      ctx.scale(s, s);
      ctx.fillStyle = p;
      ctx.fillRect(0, 0, w / s, h / s);
      ctx.restore();
    }
  }
  blob(ctx, w * 0.3, h * 0.2, Math.max(w, h) * 0.7, [255, 250, 238], 0.5);
  vignette(ctx, w, h, 0.16, [120, 92, 50]);
  addGrain(ctx, w, h, 0.05, 29);
}

function paintGoldBokeh(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = linearGrad(ctx, w, h, 150, [[0, '#fff7e3'], [0.5, '#f6dfaa'], [1, '#dcae5a']]);
  ctx.fillRect(0, 0, w, h);
  blob(ctx, w * 0.2, h * 0.15, Math.max(w, h) * 0.75, [255, 255, 245], 0.7);
  blob(ctx, w * 0.85, h * 0.9, Math.max(w, h) * 0.6, [214, 160, 70], 0.45);
  const rnd = mulberry32(37);
  const m = Math.min(w, h);
  const palette: RGB[] = [[255, 250, 228], [255, 232, 170], [255, 214, 130], [255, 244, 210]];
  for (let i = 0; i < 46; i++) {
    const big = i < 14;
    const r = m * (big ? 0.07 + rnd() * 0.1 : 0.015 + rnd() * 0.05);
    const x = rnd() * w;
    const y = rnd() * h;
    const c = palette[Math.floor(rnd() * palette.length)];
    const a = big ? 0.18 + rnd() * 0.18 : 0.3 + rnd() * 0.35;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(c, a * 0.55));
    g.addColorStop(0.78, rgba(c, a * 0.75));
    g.addColorStop(0.92, rgba(c, a));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 70; i++) {
    const r = m * (0.002 + rnd() * 0.004);
    blob(ctx, rnd() * w, rnd() * h, r * 3, [255, 255, 240], 0.9);
  }
  addGrain(ctx, w, h, 0.05, 41);
}

function paintBlushSage(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#f9eee8';
  ctx.fillRect(0, 0, w, h);
  const R = Math.max(w, h);
  blob(ctx, w * 0.12, h * 0.18, R * 0.75, [243, 196, 192], 0.95);
  blob(ctx, w * 0.92, h * 0.3, R * 0.8, [176, 196, 166], 0.9);
  blob(ctx, w * 0.2, h * 0.92, R * 0.7, [190, 207, 178], 0.7);
  blob(ctx, w * 0.82, h * 0.95, R * 0.65, [249, 214, 198], 0.85);
  blob(ctx, w * 0.5, h * 0.5, R * 0.55, [255, 248, 242], 0.75);
  addGrain(ctx, w, h, 0.07, 53);
}

function paintPrestige(ctx: CanvasRenderingContext2D, w: number, h: number, edge: RGB, core: RGB, seed: number): void {
  const R = Math.max(w, h);
  ctx.fillStyle = rgba(edge, 1);
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.5, h * 0.38, 0, w * 0.5, h * 0.45, R * 0.75);
  g.addColorStop(0, rgba(core, 1));
  g.addColorStop(1, rgba(edge, 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(seed);
  const m = Math.min(w, h);
  const gold: RGB = [226, 188, 108];
  for (let i = 0; i < 16; i++) blob(ctx, rnd() * w, rnd() * h, m * (0.03 + rnd() * 0.06), gold, 0.16 + rnd() * 0.18);
  for (let i = 0; i < 320; i++) {
    const r = m * (0.0006 + rnd() * rnd() * 0.0024);
    ctx.fillStyle = rgba(gold, 0.2 + rnd() * 0.7);
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, Math.max(0.6, r), 0, Math.PI * 2);
    ctx.fill();
  }
  const inset = m * 0.04;
  const foil = linearGrad(ctx, w, h, 135, [[0, '#f6e3a8'], [0.35, '#c99a45'], [0.65, '#f3dc9a'], [1, '#b0803a']]);
  ctx.strokeStyle = foil;
  ctx.lineWidth = Math.max(2, m * 0.004);
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.lineWidth = Math.max(1, m * 0.0016);
  const inner = inset + m * 0.014;
  ctx.strokeRect(inner, inner, w - inner * 2, h - inner * 2);
  vignette(ctx, w, h, 0.35);
  addGrain(ctx, w, h, 0.07, seed + 5);
}

function paintVibrantMesh(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#fbe9ff';
  ctx.fillRect(0, 0, w, h);
  const R = Math.max(w, h);
  blob(ctx, w * 0.1, h * 0.1, R * 0.85, [255, 88, 168], 1);
  blob(ctx, w * 0.95, h * 0.12, R * 0.8, [255, 168, 72], 1);
  blob(ctx, w * 0.85, h * 0.85, R * 0.85, [112, 92, 255], 1);
  blob(ctx, w * 0.08, h * 0.88, R * 0.8, [0, 214, 255], 1);
  blob(ctx, w * 0.5, h * 0.5, R * 0.55, [206, 255, 120], 0.55);
  blob(ctx, w * 0.45, h * 0.2, R * 0.45, [255, 255, 255], 0.35);
  addGrain(ctx, w, h, 0.08, 67);
}

function paintAurora(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const top: RGB = [4, 8, 22];
  const bottom: RGB = [10, 28, 44];
  const colors: RGB[] = [[70, 255, 170], [60, 200, 255], [150, 100, 255], [90, 255, 210]];
  paintField(ctx, w, h, (u, v) => {
    let c = mix(top, bottom, Math.pow(v, 1.4));
    for (let k = 0; k < 4; k++) {
      const base = 0.3 + k * 0.1 + 0.07 * Math.sin(3.2 * u + k * 1.7) + 0.05 * Math.sin(7.1 * u + k * 2.9);
      const dv = v - base;
      const fall = dv < 0 ? Math.exp(-(dv * dv) / 0.012) * 0.5 + Math.exp(dv * 7) * 0.5 : Math.exp(-(dv * dv) / 0.03);
      const ray = 0.8 + 0.2 * Math.sin(u * 28 + k * 3 + Math.sin(u * 9));
      const i = clamp01(fall * ray * (0.55 - k * 0.07));
      c = [c[0] + colors[k][0] * i, c[1] + colors[k][1] * i, c[2] + colors[k][2] * i];
    }
    return [Math.min(255, c[0]), Math.min(255, c[1]), Math.min(255, c[2])];
  }, 360);
  const rnd = mulberry32(71);
  const m = Math.min(w, h);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.6})`;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h * 0.7, Math.max(0.6, m * (0.0006 + rnd() * 0.0013)), 0, Math.PI * 2);
    ctx.fill();
  }
  addGrain(ctx, w, h, 0.05, 73);
}

function paintPaperGrain(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = linearGrad(ctx, w, h, 170, [[0, '#f7f4ec'], [1, '#ece6d9']]);
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(79);
  const m = Math.min(w, h);
  ctx.lineCap = 'round';
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = rnd() * Math.PI * 2;
    const l = m * (0.006 + rnd() * 0.02);
    ctx.strokeStyle = rnd() > 0.5 ? `rgba(110,90,60,${0.03 + rnd() * 0.05})` : `rgba(255,255,255,${0.12 + rnd() * 0.2})`;
    ctx.lineWidth = Math.max(0.6, m * 0.0007);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  addGrain(ctx, w, h, 0.16, 83);
  vignette(ctx, w, h, 0.08, [90, 70, 40]);
}

function paintGrainyGradient(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = linearGrad(ctx, w, h, 160, [[0, '#ffc8a2'], [0.45, '#ff7aa2'], [1, '#6a4cff']]);
  ctx.fillRect(0, 0, w, h);
  const R = Math.max(w, h);
  blob(ctx, w * 0.2, h * 0.15, R * 0.7, [255, 236, 190], 0.75);
  blob(ctx, w * 0.9, h * 0.85, R * 0.6, [60, 40, 200], 0.55);
  addGrain(ctx, w, h, 0.34, 89, 'overlay');
  addGrain(ctx, w, h, 0.1, 97, 'source-over');
}

function paintStudioDark(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#0a0c11';
  ctx.fillRect(0, 0, w, h);
  const R = Math.max(w, h);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.44, 0);
  ctx.lineTo(w * 0.56, 0);
  ctx.lineTo(w * 0.92, h);
  ctx.lineTo(w * 0.08, h);
  ctx.closePath();
  const cone = ctx.createLinearGradient(0, 0, 0, h);
  cone.addColorStop(0, 'rgba(255,255,255,0.14)');
  cone.addColorStop(1, 'rgba(255,255,255,0.01)');
  ctx.fillStyle = cone;
  ctx.fill();
  ctx.restore();
  const g = ctx.createRadialGradient(w * 0.5, h * -0.05, 0, w * 0.5, h * 0.1, R * 0.95);
  g.addColorStop(0, 'rgba(255,255,255,0.3)');
  g.addColorStop(0.45, 'rgba(190,205,235,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w * 0.5, h * 0.93);
  ctx.scale(1, 0.22);
  const f = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.5);
  f.addColorStop(0, 'rgba(235,240,255,0.26)');
  f.addColorStop(1, 'rgba(235,240,255,0)');
  ctx.fillStyle = f;
  ctx.fillRect(-w, -w, w * 2, w * 2);
  ctx.restore();
  vignette(ctx, w, h, 0.5);
  addGrain(ctx, w, h, 0.09, 101);
}

function paintStudioLight(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#f7f8fa');
  g.addColorStop(0.58, '#dfe2e7');
  g.addColorStop(0.64, '#e6e8ec');
  g.addColorStop(1, '#f2f3f5');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const R = Math.max(w, h);
  blob(ctx, w * 0.5, h * 0.38, R * 0.7, [255, 255, 255], 0.9);
  vignette(ctx, w, h, 0.18, [70, 78, 92]);
  addGrain(ctx, w, h, 0.05, 107);
}

/* ─── library ─── */

export const BACKGROUND_LIBRARY: BackgroundDef[] = [
  { id: 'bg-ivory-silk', name: 'Ivory Silk', group: 'wedding', tags: ['wedding', 'ivory', 'silk', 'satin', 'cream', 'elegant', 'fabric'], paint: paintIvorySilk },
  { id: 'bg-champagne-linen', name: 'Champagne Linen', group: 'wedding', tags: ['wedding', 'champagne', 'linen', 'texture', 'fabric', 'beige', 'invitation'], paint: paintChampagneLinen },
  { id: 'bg-gold-bokeh', name: 'Gold Bokeh', group: 'wedding', tags: ['wedding', 'gold', 'bokeh', 'glitter', 'lights', 'warm', 'party', 'sparkle'], paint: paintGoldBokeh },
  { id: 'bg-blush-sage', name: 'Blush & Sage', group: 'wedding', tags: ['wedding', 'blush', 'sage', 'pink', 'green', 'soft', 'pastel', 'wash', 'boho'], paint: paintBlushSage },
  { id: 'bg-navy-gold', name: 'Royal Navy Gold', group: 'wedding', tags: ['wedding', 'navy', 'blue', 'gold', 'royal', 'prestige', 'luxury', 'dark', 'frame'],
    paint: (c, w, h) => paintPrestige(c, w, h, [6, 12, 30], [28, 50, 98], 113) },
  { id: 'bg-emerald-gold', name: 'Emerald Gold', group: 'wedding', tags: ['wedding', 'emerald', 'green', 'gold', 'royal', 'prestige', 'luxury', 'dark', 'frame'],
    paint: (c, w, h) => paintPrestige(c, w, h, [3, 16, 12], [16, 78, 58], 127) },
  { id: 'bg-vibrant-mesh', name: 'Vibrant Mesh', group: 'modern', tags: ['mesh', 'gradient', 'colorful', 'vibrant', 'pink', 'blue', 'modern', 'social'], paint: paintVibrantMesh },
  { id: 'bg-aurora-night', name: 'Aurora Night', group: 'modern', tags: ['aurora', 'gradient', 'northern lights', 'night', 'green', 'sky', 'dark', 'stars'], paint: paintAurora },
  { id: 'bg-paper-grain', name: 'Paper Grain', group: 'modern', tags: ['paper', 'grain', 'texture', 'subtle', 'cream', 'minimal', 'noise'], paint: paintPaperGrain },
  { id: 'bg-grainy-gradient', name: 'Grainy Gradient', group: 'modern', tags: ['grain', 'noise', 'gradient', 'peach', 'purple', 'trendy', 'poster'], paint: paintGrainyGradient },
  { id: 'bg-studio-dark', name: 'Dark Spotlight', group: 'modern', tags: ['studio', 'spotlight', 'dark', 'black', 'product', 'stage', 'backdrop'], paint: paintStudioDark },
  { id: 'bg-studio-light', name: 'Light Studio', group: 'modern', tags: ['studio', 'light', 'white', 'grey', 'product', 'backdrop', 'sweep', 'clean'], paint: paintStudioLight },
];

const BY_ID = new Map(BACKGROUND_LIBRARY.map((b) => [b.id, b]));
export const getBackgroundDef = (id: string): BackgroundDef | undefined => BY_ID.get(id);

const SEARCH_INDEX = new Map(
  BACKGROUND_LIBRARY.map((b) => [b.id, `${b.name} ${b.tags.join(' ')} ${BACKGROUND_CATEGORY_LABEL} ${b.group}`.toLowerCase()]),
);

export function searchBackgrounds(query: string): BackgroundDef[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return BACKGROUND_LIBRARY;
  return BACKGROUND_LIBRARY.filter((b) => {
    const hay = SEARCH_INDEX.get(b.id) ?? '';
    return terms.every((t) => hay.includes(t));
  });
}

/* ─── rendering ─── */

export function renderBackgroundCanvas(id: string, w: number, h: number): HTMLCanvasElement | null {
  const def = BY_ID.get(id);
  if (!def) return null;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  def.paint(ctx, canvas.width, canvas.height);
  return canvas;
}

const THUMB_CACHE = new Map<string, string>();
const THUMB_W = 192;
const THUMB_H = 144;

/** Small JPEG data URL for the panel; painted once per id, then cached. */
export function getBackgroundThumb(id: string): string | null {
  const cached = THUMB_CACHE.get(id);
  if (cached) return cached;
  const canvas = renderBackgroundCanvas(id, THUMB_W, THUMB_H);
  if (!canvas) return null;
  const url = canvas.toDataURL('image/jpeg', 0.82);
  THUMB_CACHE.set(id, url);
  return url;
}
