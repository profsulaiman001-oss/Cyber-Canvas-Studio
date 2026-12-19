import { FabricImage, FabricObject, util } from 'fabric';

/**
 * Contact / Floor Shadow and Cast Perspective Shadow.
 *
 * Both modes live on the layer as plain JSON (`_contactShadow`, `_castShadow`),
 * exactly like `_innerShadow`. They are part of the editor's EXTRA_PROPS
 * whitelist, so they flow through undo/redo, clone, copy/paste and the `.spx`
 * archive. A layer without these fields (every project saved before this
 * feature) simply renders with no ground shadow.
 *
 * Rendering: a wrapper around `obj.render` paints the shadow BEFORE the layer
 * itself, in the layer's parent plane, so the shadow always sits underneath the
 * object it belongs to and above every layer below it in the stack. It is drawn
 * with the live canvas context, so artboard rendering, PNG/JPG/WEBP/PDF export
 * and multi-page export all produce the same pixels.
 */

export interface ContactShadowConfig {
  enabled: boolean;
  color: string;
  /**
   * Hover height in px (-150..150). 0 = resting on the layer's visible base,
   * positive = floating above the floor, negative = tucked up under the object.
   */
  elevation: number;
  /** Ellipse width relative to the layer width, percent (30-160). */
  widthScale: number;
  /** Vertical squash of the floor ellipse, percent (10-100). */
  depth: number;
  /** Strength of the tight ambient-occlusion core, percent (0-100). */
  core: number;
  blur: number;
  opacity: number;
  /** Horizontal light offset in px. */
  offsetX: number;
}

export interface CastShadowConfig {
  enabled: boolean;
  color: string;
  /** Lean of the projected shadow, degrees (-75..75). */
  angle: number;
  /** Projection length, percent (20-200). */
  stretch: number;
  /** Vertical perspective squash, percent (10-100). */
  squash: number;
  /** Fine tune of where the shadow meets the base, px. */
  anchorY: number;
  blur: number;
  opacity: number;
}

export const DEFAULT_CONTACT_SHADOW: ContactShadowConfig = {
  enabled: false,
  color: '#000000',
  elevation: 0,
  widthScale: 100,
  depth: 30,
  core: 60,
  blur: 30,
  opacity: 0,
  offsetX: 0,
};

export const DEFAULT_CAST_SHADOW: CastShadowConfig = {
  enabled: false,
  color: '#000000',
  angle: 30,
  stretch: 100,
  squash: 40,
  anchorY: 0,
  blur: 8,
  opacity: 0,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const clamp01 = (value: number) => clamp(value, 0, 1);
const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** Fills defaults and clamps ranges, so hand-edited or older data never breaks rendering. */
export function normalizeContactShadow(raw: unknown): ContactShadowConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ContactShadowConfig>;
  const d = DEFAULT_CONTACT_SHADOW;
  const opacity = clamp(num(r.opacity, d.opacity), 0, 100);
  return {
    enabled: r.enabled !== false && opacity > 0,
    color: typeof r.color === 'string' ? r.color : d.color,
    elevation: clamp(num(r.elevation, d.elevation), -150, 150),
    widthScale: clamp(num(r.widthScale, d.widthScale), 30, 160),
    depth: clamp(num(r.depth, d.depth), 10, 100),
    core: clamp(num(r.core, d.core), 0, 100),
    blur: clamp(num(r.blur, d.blur), 0, 100),
    opacity,
    offsetX: clamp(num(r.offsetX, d.offsetX), -100, 100),
  };
}

export function normalizeCastShadow(raw: unknown): CastShadowConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<CastShadowConfig>;
  const d = DEFAULT_CAST_SHADOW;
  const opacity = clamp(num(r.opacity, d.opacity), 0, 100);
  return {
    enabled: r.enabled !== false && opacity > 0,
    color: typeof r.color === 'string' ? r.color : d.color,
    angle: clamp(num(r.angle, d.angle), -75, 75),
    stretch: clamp(num(r.stretch, d.stretch), 20, 200),
    squash: clamp(num(r.squash, d.squash), 10, 100),
    anchorY: clamp(num(r.anchorY, d.anchorY), -100, 100),
    blur: clamp(num(r.blur, d.blur), 0, 100),
    opacity,
  };
}

function rgb(color: string): [number, number, number] {
  if (color.startsWith('#')) {
    const v = color.slice(1);
    const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v.slice(0, 6).padEnd(6, '0');
    return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0];
  }
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  return m ? [Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3])] : [0, 0, 0];
}

const rgba = (c: [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(4)})`;

type Matrix = [number, number, number, number, number, number];

/** A∘B (B is applied first). Matrices use the canvas [a, b, c, d, e, f] layout. */
function mul(A: Matrix, B: Matrix): Matrix {
  return [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Axis-aligned bounds of the layer in its PARENT plane, which is exactly the
 * plane `obj.render(ctx)` receives. For a top-level layer that is the artboard;
 * for a grouped layer it is the group's local plane, so the shadow stays rigid
 * with its group.
 */
function parentPlaneBounds(obj: FabricObject): Bounds | null {
  const m = obj.calcTransformMatrix(true) as Matrix;
  const stroke = obj.strokeWidth ?? 0;
  const hw = ((obj.width ?? 0) + stroke) / 2;
  const hh = ((obj.height ?? 0) + stroke) / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
    const px = m[0] * x + m[2] * y + m[4];
    const py = m[1] * x + m[3] * y + m[5];
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (!Number.isFinite(minX + maxX + minY + maxY)) return null;
  return { minX, maxX, minY, maxY };
}

/* ───────────────── Visible (non-transparent) bounds of image layers ───────────────── */

/** Alpha above this counts as a visible pixel. */
const VISIBLE_ALPHA_THRESHOLD = 15;
/** The alpha scan runs on a copy no larger than this (longest side, px). */
const VISIBLE_SCAN_MAX = 256;
/** While an in-place edit keeps marking the layer dirty, rescan at most this often. */
const VISIBLE_RESCAN_MS = 150;

/** Visible rectangle as fractions (0..1) of the image's drawn (cropped) area. */
interface VisibleFractions {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface VisibleBoundsEntry {
  key: string;
  /** null = no usable transparency (solid image) or the scan failed. */
  fractions: VisibleFractions | null;
  scannedAt: number;
  /** An edit arrived while throttled; rescan on the next paint. */
  stale: boolean;
}

const visibleBoundsCache = new WeakMap<FabricObject, VisibleBoundsEntry>();

/** Drops the cached visible bounds of a layer so the next paint rescans its alpha. */
export function invalidateVisibleBounds(obj: FabricObject) {
  visibleBoundsCache.delete(obj);
}

function isImageLayer(obj: FabricObject): boolean {
  const type = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  return type === 'image' && typeof (obj as unknown as { getElement?: unknown }).getElement === 'function';
}

function visibleBoundsKey(obj: FabricObject, element: object): string {
  const o = obj as FabricObject & Record<string, unknown>;
  const el = element as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  return [
    elementId(element),
    el.naturalWidth ?? el.width ?? 0,
    el.naturalHeight ?? el.height ?? 0,
    o.cropX ?? 0,
    o.cropY ?? 0,
    obj.width,
    obj.height,
  ].join('|');
}

/**
 * Scans the alpha channel of the image's drawn area on a small (<= 256 px)
 * offscreen copy. Returns null when the whole image is visible (nothing to
 * anchor to), nothing is visible, or the pixels cannot be read (tainted / CORS).
 */
function scanVisibleFractions(obj: FabricObject, element: unknown): VisibleFractions | null {
  try {
    const el = element as CanvasImageSource & {
      width?: number;
      height?: number;
      naturalWidth?: number;
      naturalHeight?: number;
      videoWidth?: number;
    };
    const srcW = el.naturalWidth || el.videoWidth || el.width || 0;
    const srcH = el.naturalHeight || el.height || 0;
    if (!srcW || !srcH) return null;
    const o = obj as FabricObject & { cropX?: number; cropY?: number };
    const sx = clamp(Math.round(o.cropX ?? 0), 0, srcW - 1);
    const sy = clamp(Math.round(o.cropY ?? 0), 0, srcH - 1);
    const sw = clamp(Math.round(obj.width || srcW), 1, srcW - sx);
    const sh = clamp(Math.round(obj.height || srcH), 1, srcH - sy);
    const scale = Math.min(1, VISIBLE_SCAN_MAX / Math.max(sw, sh));
    const cw = Math.max(1, Math.round(sw * scale));
    const ch = Math.max(1, Math.round(sh * scale));
    const canvas = util.createCanvasElement();
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(el, sx, sy, sw, sh, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    let minX = cw;
    let maxX = -1;
    let minY = ch;
    let maxY = -1;
    for (let y = 0; y < ch; y += 1) {
      const row = y * cw * 4;
      for (let x = 0; x < cw; x += 1) {
        if (data[row + x * 4 + 3] > VISIBLE_ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0 || maxY < 0) return null; // fully transparent: keep the layer box
    const fractions: VisibleFractions = {
      left: minX / cw,
      right: (maxX + 1) / cw,
      top: minY / ch,
      bottom: (maxY + 1) / ch,
    };
    // Solid rectangle (no transparent padding): the layer box is already exact.
    const epsX = 1 / cw;
    const epsY = 1 / ch;
    if (fractions.left <= epsX && fractions.right >= 1 - epsX && fractions.top <= epsY && fractions.bottom >= 1 - epsY) {
      return null;
    }
    return fractions;
  } catch {
    return null;
  }
}

function getVisibleFractions(obj: FabricObject): VisibleFractions | null {
  const element = (obj as unknown as { getElement: () => unknown }).getElement();
  if (!element || typeof element !== 'object') return null;
  const loaded = (element as { complete?: boolean }).complete;
  if (loaded === false) return null; // still decoding: keep the box, do not cache
  const key = visibleBoundsKey(obj, element);
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const cached = visibleBoundsCache.get(obj);
  if (cached && cached.key === key) {
    // In-place pixel edits (Color Eraser / Blur Brush sessions) mark the layer
    // dirty without swapping the element. Rescan those, throttled.
    const edited = obj.dirty === true || cached.stale;
    if (!edited) return cached.fractions;
    if (now - cached.scannedAt < VISIBLE_RESCAN_MS) {
      if (!cached.stale) {
        cached.stale = true;
        const canvas = obj.canvas;
        if (canvas && typeof setTimeout === 'function') {
          setTimeout(() => canvas.requestRenderAll(), VISIBLE_RESCAN_MS);
        }
      }
      return cached.fractions;
    }
  }
  const entry: VisibleBoundsEntry = {
    key,
    fractions: scanVisibleFractions(obj, element),
    scannedAt: now,
    stale: false,
  };
  visibleBoundsCache.set(obj, entry);
  return entry.fractions;
}

/**
 * Bounds the Contact Shadow anchors to, in the parent plane. Image layers with
 * transparent padding use their tight visible rectangle; shapes, text, solid
 * images and failed scans use the normal geometric bounds `fallback`.
 */
function contactAnchorBounds(obj: FabricObject, fallback: Bounds): Bounds {
  if (!isImageLayer(obj)) return fallback;
  const f = getVisibleFractions(obj);
  if (!f) return fallback;
  const w = obj.width ?? 0;
  const h = obj.height ?? 0;
  if (w <= 0 || h <= 0) return fallback;
  const m = obj.calcTransformMatrix(true) as Matrix;
  const x0 = -w / 2 + f.left * w;
  const x1 = -w / 2 + f.right * w;
  const y0 = -h / 2 + f.top * h;
  const y1 = -h / 2 + f.bottom * h;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    const px = m[0] * x + m[2] * y + m[4];
    const py = m[1] * x + m[3] * y + m[5];
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (!Number.isFinite(minX + maxX + minY + maxY)) return fallback;
  return { minX, maxX, minY, maxY };
}

/** Edits that replace or re-filter the pixels must drop the cached visible bounds. */
let imagePatched = false;
function patchImageInvalidation() {
  if (imagePatched) return;
  imagePatched = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const proto = FabricImage.prototype as any;
  for (const name of ['setElement', 'applyFilters']) {
    const original = proto[name] as ((...args: unknown[]) => unknown) | undefined;
    if (typeof original !== 'function') continue;
    proto[name] = function (this: FabricObject, ...args: unknown[]) {
      invalidateVisibleBounds(this);
      const result = original.apply(this, args);
      invalidateVisibleBounds(this);
      return result;
    };
  }
}
patchImageInvalidation();

/* ───────────────────────── Contact / floor shadow ───────────────────────── */

function paintSoftEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  ratio: number,
  innerFraction: number,
  peakAlpha: number,
  color: [number, number, number],
  power: number,
) {
  if (radius < 0.5 || peakAlpha <= 0.001) return;
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const falloff = Math.pow(1 - smoothstep(innerFraction, 1, t), power);
    gradient.addColorStop(t, rgba(color, peakAlpha * falloff));
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ratio);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawContactShadow(
  ctx: CanvasRenderingContext2D,
  obj: FabricObject,
  cfg: ContactShadowConfig,
  b: Bounds,
) {
  const width = b.maxX - b.minX;
  if (width < 1) return;
  const color = rgb(cfg.color);
  const objectAlpha = clamp01(obj.opacity ?? 1);
  const master = clamp01(cfg.opacity / 100) * objectAlpha;

  // Hovering: the shadow drops away from the base, shrinks, softens and fades.
  // Negative hover tucks the shadow up under the object; it never shrinks or
  // softens it (hover is clamped at 0), it only moves the baseline.
  const hover = clamp01(cfg.elevation / 150);
  const shrink = 1 - 0.35 * hover;
  const soften = clamp01(cfg.blur / 100) * (1 + 2.2 * hover);
  const ratio = clamp((cfg.depth / 100) * 0.5, 0.05, 0.5);

  const centerX = (b.minX + b.maxX) / 2 + cfg.offsetX;
  const centerY = b.maxY + cfg.elevation * 0.7;

  // Part 1: wide, soft ground falloff.
  const rx = (width / 2) * (cfg.widthScale / 100) * shrink;
  const outer = rx * (1 + 0.9 * soften);
  const hard = rx / Math.max(1, outer);
  const inner = hard * (0.92 - 0.62 * Math.min(1, soften));
  paintSoftEllipse(
    ctx,
    centerX,
    centerY,
    outer,
    ratio,
    inner,
    master * (1 - 0.55 * hover) * 0.55,
    color,
    1.5,
  );

  // Part 2: tight ambient-occlusion core directly under the base. It fades
  // quickly as the object lifts off the floor.
  const coreStrength = clamp01(cfg.core / 100) * master * Math.pow(1 - hover, 1.6) * 0.95;
  if (coreStrength > 0.001) {
    const coreRx = rx * 0.82;
    const coreOuter = coreRx * (1 + 0.25 * Math.min(1, soften)) + 0.75;
    const coreRatio = ratio * 0.55;
    paintSoftEllipse(
      ctx,
      (b.minX + b.maxX) / 2 + cfg.offsetX * 0.4,
      centerY - coreRatio * coreOuter * 0.2,
      coreOuter,
      coreRatio,
      (coreRx / coreOuter) * 0.55,
      coreStrength,
      color,
      1.25,
    );
  }
}

/* ───────────────────────── Cast perspective shadow ───────────────────────── */

interface SilhouetteEntry {
  key: string;
  canvas: HTMLCanvasElement | null;
  blurred?: { key: string; canvas: HTMLCanvasElement; pad: number; scale: number };
}

const silhouetteCache = new WeakMap<FabricObject, SilhouetteEntry>();
const elementIds = new WeakMap<object, number>();
let nextElementId = 1;

function elementId(element: unknown): number {
  if (!element || typeof element !== 'object') return 0;
  let id = elementIds.get(element as object);
  if (!id) {
    id = nextElementId;
    nextElementId += 1;
    elementIds.set(element as object, id);
  }
  return id;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/**
 * Cheap identity of everything that changes the layer's alpha silhouette.
 * Slider drags never change it, so a drag reuses the cached silhouette and
 * only redraws one transformed image per frame.
 */
function silhouetteKey(obj: FabricObject, width: number, height: number): string {
  const o = obj as FabricObject & Record<string, unknown>;
  let element = 0;
  if (obj.type === 'image') {
    try {
      element = elementId((o.getElement as (() => unknown) | undefined)?.call(obj));
    } catch {
      element = 0;
    }
  }
  const texture = o._texture as { key?: string; scale?: number } | null | undefined;
  return [
    obj.type,
    obj.width,
    obj.height,
    obj.scaleX,
    obj.scaleY,
    obj.angle,
    obj.skewX,
    obj.skewY,
    obj.flipX ? 1 : 0,
    obj.flipY ? 1 : 0,
    typeof obj.fill === 'string' ? obj.fill : safeJson(obj.fill),
    typeof obj.stroke === 'string' ? obj.stroke : safeJson(obj.stroke),
    obj.strokeWidth,
    typeof o.text === 'string' ? o.text : '',
    o.charSpacing,
    safeJson(o._textCurve),
    safeJson(o._innerShadow),
    safeJson(o._depth3d),
    texture ? `${texture.key ?? ''}:${texture.scale ?? ''}` : '',
    Array.isArray(o.filters) ? o.filters.length : 0,
    o.cropX,
    o.cropY,
    element,
    Math.round(width),
    Math.round(height),
  ].join('|');
}

function getSilhouette(obj: FabricObject, b: Bounds): SilhouetteEntry | null {
  const key = silhouetteKey(obj, b.maxX - b.minX, b.maxY - b.minY);
  const cached = silhouetteCache.get(obj);
  if (cached && cached.key === key) return cached.canvas ? cached : null;

  let canvas: HTMLCanvasElement | null = null;
  // toCanvasElement temporarily repositions the layer; if it ever throws, put
  // the layer back exactly where it was.
  const saved = {
    left: obj.left,
    top: obj.top,
    scaleX: obj.scaleX,
    scaleY: obj.scaleY,
    skewX: obj.skewX,
    skewY: obj.skewY,
    angle: obj.angle,
    flipX: obj.flipX,
    flipY: obj.flipY,
  };
  try {
    const longest = Math.max(b.maxX - b.minX, b.maxY - b.minY, 1);
    // Blurred / skewed shadows never need more than ~1k px; cap for speed.
    const multiplier = clamp(1024 / longest, 0.05, 2);
    canvas = obj.toCanvasElement({ multiplier, withoutShadow: true, enableRetinaScaling: false }) as HTMLCanvasElement;
    if (!canvas.width || !canvas.height) canvas = null;
  } catch {
    canvas = null;
    obj.set(saved);
    obj.setCoords();
  }
  const entry: SilhouetteEntry = { key, canvas };
  silhouetteCache.set(obj, entry);
  return canvas ? entry : null;
}

/**
 * Tinted, blurred copy of the silhouette. Cached until the silhouette, blur or
 * colour changes, so dragging Angle / Stretch / Squash / Anchor / Opacity only
 * redraws one transformed image. Only translate-only shadow offsets are used
 * here (the same technique the inner shadow uses), which behave identically in
 * every WebView.
 */
function getBlurredSilhouette(entry: SilhouetteEntry, imagePixelsPerUnit: number, blur: number, color: string) {
  const source = entry.canvas as HTMLCanvasElement;
  const blurImage = Math.max(0, blur) * imagePixelsPerUnit;
  // Heavy blurs lose nothing at a lower resolution, and are much cheaper.
  const scale = blurImage > 24 ? 0.25 : blurImage > 10 ? 0.5 : 1;
  const key = `${blurImage.toFixed(2)}|${color}|${scale}`;
  if (entry.blurred && entry.blurred.key === key) return entry.blurred;

  const blurScaled = blurImage * scale;
  const pad = Math.ceil(blurImage * 2) + 2;
  const small = util.createCanvasElement();
  small.width = Math.max(1, Math.ceil(source.width * scale));
  small.height = Math.max(1, Math.ceil(source.height * scale));
  const smallCtx = small.getContext('2d');
  const out = util.createCanvasElement();
  out.width = small.width + Math.ceil(pad * scale) * 2;
  out.height = small.height + Math.ceil(pad * scale) * 2;
  const outCtx = out.getContext('2d');
  if (!smallCtx || !outCtx) return null;
  smallCtx.imageSmoothingQuality = 'high';
  smallCtx.drawImage(source, 0, 0, small.width, small.height);

  const padScaled = Math.ceil(pad * scale);
  const far = out.width + 16;
  outCtx.shadowColor = color;
  outCtx.shadowBlur = blurScaled;
  outCtx.shadowOffsetX = far;
  outCtx.shadowOffsetY = 0;
  outCtx.drawImage(small, padScaled - far, padScaled);
  entry.blurred = { key, canvas: out, pad: padScaled, scale: scale };
  return entry.blurred;
}

function drawCastShadow(
  ctx: CanvasRenderingContext2D,
  obj: FabricObject,
  cfg: CastShadowConfig,
  b: Bounds,
) {
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  if (width < 1 || height < 1) return;
  const entry = getSilhouette(obj, b);
  if (!entry || !entry.canvas) return;
  const silhouette = entry.canvas;

  // Silhouette pixels per layer unit (blur is authored in layer units).
  const pixelsPerUnit = silhouette.width / width;
  const blurred = getBlurredSilhouette(entry, pixelsPerUnit, cfg.blur, cfg.color);
  if (!blurred) return;

  const length = cfg.stretch / 100;
  const squash = cfg.squash / 100;
  const theta = (cfg.angle * Math.PI) / 180;
  // A point `h` above the base lands `h * length` away on the floor, leaning
  // by `theta` and squashed vertically by the floor perspective.
  const dxPerHeight = length * Math.sin(theta);
  const dyPerHeight = length * Math.cos(theta) * squash;
  const anchorY = b.maxY + cfg.anchorY;

  const projection: Matrix = [1, 0, -dxPerHeight, -dyPerHeight, dxPerHeight * b.maxY, anchorY + dyPerHeight * b.maxY];
  const imageToLayer: Matrix = [width / silhouette.width, 0, 0, height / silhouette.height, b.minX, b.minY];
  // blurred-canvas pixel -> silhouette pixel (undo the padding and any downscale)
  const blurredToImage: Matrix = [1 / blurred.scale, 0, 0, 1 / blurred.scale, -blurred.pad / blurred.scale, -blurred.pad / blurred.scale];
  const total = mul(projection, mul(imageToLayer, blurredToImage));

  ctx.save();
  try {
    ctx.transform(total[0], total[1], total[2], total[3], total[4], total[5]);
    ctx.globalAlpha = clamp01(cfg.opacity / 100) * clamp01(obj.opacity ?? 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(blurred.canvas, 0, 0);
  } finally {
    ctx.restore();
  }
}

/* ───────────────────────── Render hook ───────────────────────── */

type GroundShadowHost = FabricObject & {
  _contactShadow?: unknown;
  _castShadow?: unknown;
  __spiexelGroundPass?: boolean;
};

export function hasGroundShadow(obj: FabricObject): boolean {
  const o = obj as GroundShadowHost;
  return !!(o._contactShadow || o._castShadow);
}

function paintGroundShadows(ctx: CanvasRenderingContext2D, obj: GroundShadowHost) {
  const contact = normalizeContactShadow(obj._contactShadow);
  const cast = normalizeCastShadow(obj._castShadow);
  const wantContact = !!contact?.enabled;
  const wantCast = !!cast?.enabled;
  if (!wantContact && !wantCast) return;
  const bounds = parentPlaneBounds(obj);
  if (!bounds) return;
  ctx.save();
  try {
    // Cast first: the tight contact core must sit on top of the long shadow.
    if (wantCast && cast) drawCastShadow(ctx, obj, cast, bounds);
    if (wantContact && contact) drawContactShadow(ctx, obj, contact, contactAnchorBounds(obj, bounds));
  } finally {
    ctx.restore();
  }
}

const hookedObjects = new WeakSet<FabricObject>();

/**
 * Wraps `obj.render` once. Must be installed AFTER the 3D hook so that the
 * ground shadow is painted before the 3D slabs and the face.
 */
export function installGroundShadowHook(obj: FabricObject) {
  if (hookedObjects.has(obj)) return;
  const original = obj.render;
  obj.render = function (this: FabricObject, ctx: CanvasRenderingContext2D) {
    const host = this as GroundShadowHost;
    if (
      !host.__spiexelGroundPass &&
      (host._contactShadow || host._castShadow) &&
      !(host as FabricObject & { isNotVisible?: () => boolean }).isNotVisible?.()
    ) {
      paintGroundShadows(ctx, host);
    }
    original.call(this, ctx);
  };
  hookedObjects.add(obj);
}

/**
 * `toCanvasElement` is how the editor rasterizes a single layer (silhouette
 * capture here, but also Duotone, Filters, Cutout, Export Selection, ...).
 * Those crops must never bake a half-clipped ground shadow into pixels, so the
 * ground shadow is suppressed for the duration of the call.
 */
let toCanvasElementPatched = false;
function patchToCanvasElement() {
  if (toCanvasElementPatched) return;
  toCanvasElementPatched = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const proto = FabricObject.prototype as any;
  const original = proto.toCanvasElement as (...args: unknown[]) => HTMLCanvasElement;
  if (typeof original !== 'function') return;
  proto.toCanvasElement = function (this: GroundShadowHost, ...args: unknown[]) {
    const previous = this.__spiexelGroundPass;
    this.__spiexelGroundPass = true;
    try {
      return original.apply(this, args);
    } finally {
      this.__spiexelGroundPass = previous;
    }
  };
}
patchToCanvasElement();

export type ContactValues = Omit<ContactShadowConfig, 'enabled'>;
export type CastValues = Omit<CastShadowConfig, 'enabled'>;
