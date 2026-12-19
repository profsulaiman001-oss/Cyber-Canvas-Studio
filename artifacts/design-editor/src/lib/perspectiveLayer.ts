import type { FabricObject } from 'fabric';
import {
  drawProjectiveMesh,
  isValidQuad,
  meshDivisions,
  quadBounds,
  type Pt,
  type Quad,
} from '@/lib/perspectiveMath';

/**
 * Non-destructive Perspective for EVERY layer type (image, text, shape, vector
 * path, group).
 *
 * Storage: the warp lives on the layer as `obj._perspective`:
 *
 *     { v: 1, offsets: [[dx,dy] x4] }      // TL, TR, BR, BL
 *
 * Each offset is how far that corner of the layer's flat box has been pulled,
 * as a FRACTION of the box width / height, measured in the layer's own
 * (rotated) frame. Because it is relative, the warp follows the layer when it
 * is moved, scaled or rotated, and survives text / style edits. The layer
 * itself is never converted: it stays an i-text / rect / path / image and every
 * property stays editable.
 *
 * Rendering: a render hook (installed through `install3DRenderHooks`, so it
 * runs on the live canvas AND on every offscreen export path) rasterises the
 * untouched layer in a neutral (unrotated) pose, then draws that raster
 * through the exact projective mesh warp. Export (PNG / JPG / WebP / PDF)
 * therefore matches the live canvas, and SVG export embeds the warped bitmap.
 */

export const PERSPECTIVE_PROP = '_perspective';

export interface PerspectiveLayerData {
  v: 1;
  /** Corner offsets TL, TR, BR, BL as fractions of the flat box (x of width, y of height). */
  offsets: [number, number][];
}

type AnyObj = FabricObject & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const MAX_RASTER_SIDE = 3072;
const MAX_RASTER_PIXELS = 6_000_000;
const BYPASS = '__spxPerspectiveBypass';

/* ───────────────────────────── data helpers ───────────────────────────── */

export function getPerspectiveData(obj: FabricObject | null | undefined): PerspectiveLayerData | null {
  const d = (obj as AnyObj | null | undefined)?.[PERSPECTIVE_PROP] as PerspectiveLayerData | undefined;
  if (!d || !Array.isArray(d.offsets) || d.offsets.length !== 4) return null;
  for (const o of d.offsets) {
    if (!Array.isArray(o) || o.length !== 2 || !Number.isFinite(o[0]) || !Number.isFinite(o[1])) return null;
  }
  return d;
}

export function hasPerspective(obj: FabricObject | null | undefined): boolean {
  return getPerspectiveData(obj) !== null;
}

/** Always assigns a fresh object (clones / history snapshots never share it). */
export function setPerspectiveData(obj: FabricObject, data: PerspectiveLayerData | null): void {
  const o = obj as AnyObj;
  if (data) o[PERSPECTIVE_PROP] = { v: 1, offsets: data.offsets.map(([x, y]) => [x, y]) };
  else delete o[PERSPECTIVE_PROP];
  o.dirty = true;
}

export function isIdentityOffsets(offsets: [number, number][], eps = 1e-4): boolean {
  return offsets.every(([x, y]) => Math.abs(x) < eps && Math.abs(y) < eps);
}

/* ───────────────────────────── geometry ───────────────────────────── */

const flatCorners = (W: number, H: number): Pt[] => [
  { x: -W / 2, y: -H / 2 },
  { x: W / 2, y: -H / 2 },
  { x: W / 2, y: H / 2 },
  { x: -W / 2, y: H / 2 },
];

function rot(p: Pt, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** The layer's flat (un-warped) box as a quad, rotated with the layer. */
export function flatQuad(center: Pt, angle: number, W: number, H: number): Quad {
  return flatCorners(W, H).map((p) => {
    const r = rot(p, angle);
    return { x: center.x + r.x, y: center.y + r.y };
  }) as Quad;
}

export function offsetsToQuad(offsets: [number, number][], center: Pt, angle: number, W: number, H: number): Quad {
  const corners = flatCorners(W, H);
  return corners.map((p, i) => {
    const r = rot({ x: p.x + offsets[i][0] * W, y: p.y + offsets[i][1] * H }, angle);
    return { x: center.x + r.x, y: center.y + r.y };
  }) as Quad;
}

export function quadToOffsets(quad: Quad, center: Pt, angle: number, W: number, H: number): [number, number][] {
  const corners = flatCorners(W, H);
  return quad.map((p, i) => {
    const l = rot({ x: p.x - center.x, y: p.y - center.y }, -angle);
    return [(l.x - corners[i].x) / W, (l.y - corners[i].y) / H] as [number, number];
  });
}

/* ───────────────────────────── neutral capture ───────────────────────────── */

export interface PerspectiveSource {
  canvas: HTMLCanvasElement;
  /** Size of the flat box in design units (neutral, unrotated pose). */
  W: number;
  H: number;
  /** Raster pixels per design unit. */
  mult: number;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Rasterises the layer, UNWARPED and unrotated, with neutral opacity / blend /
 * shadow (those stay live layer properties). Works for any Fabric object.
 */
export function capturePerspectiveSource(obj: FabricObject): PerspectiveSource | null {
  const t = obj as AnyObj;
  let dims: { x: number; y: number };
  try {
    dims = t._getTransformedDimensions();
  } catch {
    return null;
  }
  const bw = Math.max(1, dims.x);
  const bh = Math.max(1, dims.y);

  let mult = 2;
  if (t.type === 'image') {
    const sx = Math.abs(t.scaleX ?? 1) || 1;
    const sy = Math.abs(t.scaleY ?? 1) || 1;
    mult = 1 / Math.min(sx, sy);
  }
  mult = clamp(mult, 2, 8);
  mult = Math.min(mult, MAX_RASTER_SIDE / Math.max(bw, bh), Math.sqrt(MAX_RASTER_PIXELS / (bw * bh)));
  mult = Math.max(0.1, mult);

  const prev = { angle: t.angle, opacity: t.opacity, blend: t.globalCompositeOperation };
  let raster: HTMLCanvasElement | null = null;
  try {
    t[BYPASS] = true;
    t.angle = 0;
    t.opacity = 1;
    t.globalCompositeOperation = 'source-over';
    raster = t.toCanvasElement({ multiplier: mult, enableRetinaScaling: false, withoutShadow: true }) as HTMLCanvasElement;
  } catch {
    raster = null;
  } finally {
    t[BYPASS] = false;
    t.angle = prev.angle;
    t.opacity = prev.opacity;
    t.globalCompositeOperation = prev.blend;
    try { t.setCoords(); } catch { /* best effort */ }
  }
  if (!raster || raster.width < 2 || raster.height < 2) return null;
  return { canvas: raster, W: raster.width / mult, H: raster.height / mult, mult };
}

/* ───────────────────────────── source cache ───────────────────────────── */

interface CacheEntry {
  id: number;
  source: PerspectiveSource;
  sig: string;
  failed: boolean;
  warp: HTMLCanvasElement | null;
  warpKey: string;
}

const cache = new WeakMap<FabricObject, CacheEntry>();
let entrySeq = 0;
const elementIds = new WeakMap<object, number>();
let elementSeq = 0;

function elementId(el: unknown): number {
  if (!el || typeof el !== 'object') return 0;
  let id = elementIds.get(el as object);
  if (!id) { id = ++elementSeq; elementIds.set(el as object, id); }
  return id;
}

/** Cheap numeric fingerprint of a path / point array. */
function arrayHash(arr: unknown): string {
  if (!Array.isArray(arr)) return '';
  let h = arr.length;
  const walk = (a: unknown[], depth: number) => {
    for (let i = 0; i < a.length; i++) {
      const v = a[i];
      if (typeof v === 'number') h = (h * 31 + v * (i + 1)) % 1_000_003;
      else if (typeof v === 'string') h = (h * 31 + v.charCodeAt(0)) % 1_000_003;
      else if (Array.isArray(v) && depth < 2) walk(v, depth + 1);
      else if (v && typeof v === 'object') {
        const p = v as { x?: number; y?: number };
        if (typeof p.x === 'number') h = (h * 31 + p.x + (p.y ?? 0) * 7) % 1_000_003;
      }
    }
  };
  walk(arr, 0);
  return `${arr.length}:${h.toFixed(3)}`;
}

const OBJECT_KEYS = [
  'fill', 'stroke', 'strokeDashArray', 'styles', 'filters', 'clipPath',
  '_textCurve', '_gradientConfig', '_texture', '_innerShadow', '_depth3d', '_glow',
  '_contactShadow', '_castShadow', 'characterSpans', 'cornerRadii', '_adjustments', 'effect3D',
];
const SKIP_PRIMITIVES = new Set([
  'left', 'top', 'angle', 'scaleX', 'scaleY', 'skewX', 'skewY', 'flipX', 'flipY', 'opacity',
  'dirty', 'visible', 'selectable', 'evented', 'hasControls', 'hasBorders', 'isMoving', 'zoomX', 'zoomY',
  'cacheTranslationX', 'cacheTranslationY', 'originX', 'originY', 'isEditing', 'selectionStart', 'selectionEnd',
  '_name', '_uid', '_isCustomName', '_layerTag', 'id', 'name', 'globalCompositeOperation', 'shadow',
  'lockMovementX', 'lockMovementY', 'lockRotation', 'lockScalingX', 'lockScalingY', 'lockScalingFlip',
  'cursorDelay', 'inCompositionMode', 'hoverCursor', 'moveCursor', 'ownCaching', 'noScaleCache',
  'padding', 'borderScaleFactor', 'cornerSize', 'touchCornerSize',
]);

function contentSignature(obj: AnyObj, depth = 0): string {
  const parts: string[] = [String(obj.type)];
  for (const key of Object.keys(obj)) {
    if (SKIP_PRIMITIVES.has(key) || key.startsWith('__')) continue;
    const v = obj[key];
    const ty = typeof v;
    if (ty === 'string' || ty === 'number' || ty === 'boolean') parts.push(`${key}=${v}`);
  }
  for (const key of OBJECT_KEYS) {
    const v = obj[key];
    if (v == null) continue;
    try {
      parts.push(`${key}=${key === 'clipPath' ? contentSignature(v, depth + 1) : JSON.stringify(v)}`);
    } catch { parts.push(`${key}=?`); }
  }
  if (obj.path) parts.push(`path=${arrayHash(obj.path)}`);
  if (obj.points) parts.push(`pts=${arrayHash(obj.points)}`);
  if (obj._element) parts.push(`el=${elementId(obj._element)}`);
  if (typeof obj.getObjects === 'function' && depth < 4) {
    for (const child of obj.getObjects() as AnyObj[]) parts.push(`[${contentSignature(child, depth + 1)}]`);
  }
  return parts.join('|');
}

function scaleBucket(obj: AnyObj): number {
  const s = Math.max(1e-3, Math.hypot(obj.scaleX ?? 1, obj.scaleY ?? 1) / Math.SQRT2);
  return Math.round(Math.log2(s) * 2);
}

function ensureSource(obj: AnyObj): CacheEntry | null {
  const sig = `${scaleBucket(obj)}#${contentSignature(obj)}`;
  const existing = cache.get(obj);
  if (existing && existing.sig === sig && !obj.dirty) return existing.failed ? null : existing;
  if (existing && existing.sig === sig && existing.failed) return null;

  const source = capturePerspectiveSource(obj);
  if (existing) {
    existing.source.canvas.width = 0;
    if (existing.warp) existing.warp.width = 0;
  }
  if (!source) {
    cache.set(obj, { id: ++entrySeq, source: { canvas: document.createElement('canvas'), W: 1, H: 1, mult: 1 }, sig, failed: true, warp: null, warpKey: '' });
    return null;
  }
  const entry: CacheEntry = { id: ++entrySeq, source, sig, failed: false, warp: null, warpKey: '' };
  cache.set(obj, entry);
  return entry;
}

function displayQuad(obj: AnyObj, entry: CacheEntry): Quad | null {
  const data = getPerspectiveData(obj);
  if (!data) return null;
  const center = obj.getRelativeCenterPoint();
  return offsetsToQuad(data.offsets, center, obj.angle ?? 0, entry.source.W, entry.source.H);
}

/** Warped corner quad of a layer in its parent's space, or null when it has no warp. */
export function getPerspectiveDisplayQuad(obj: FabricObject): Quad | null {
  const o = obj as AnyObj;
  if (!getPerspectiveData(o)) return null;
  const entry = ensureSource(o);
  return entry ? displayQuad(o, entry) : null;
}

/* ───────────────────────────── drawing ───────────────────────────── */

function isActive(o: AnyObj): boolean {
  return !o[BYPASS] && !o.isEditing && getPerspectiveData(o) !== null;
}

function drawWarped(o: AnyObj, ctx: CanvasRenderingContext2D): boolean {
  const entry = ensureSource(o);
  if (!entry) return false;
  const quad = displayQuad(o, entry);
  if (!quad || !isValidQuad(quad, 1e-3)) return false;

  const src = entry.source;
  const m = ctx.getTransform();
  const scale = Math.hypot(m.a, m.b) || 1;
  const b = quadBounds(quad);
  const seam = 0.7 / scale;

  ctx.save();
  try {
    o._setupCompositeOperation?.(ctx);
    o._setOpacity?.(ctx);
    const pad = 2;
    const cw = Math.ceil(b.width * scale) + pad * 2;
    const ch = Math.ceil(b.height * scale) + pad * 2;
    const cacheable = cw <= MAX_RASTER_SIDE && ch <= MAX_RASTER_SIDE && cw * ch <= MAX_RASTER_PIXELS;
    if (!cacheable) {
      drawProjectiveMesh(ctx, src.canvas, src.canvas.width, src.canvas.height, quad, meshDivisions(quad, 16, 32), seam);
    } else {
      const key = [entry.id, scale.toFixed(4), ...quad.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)].join('|');
      if (entry.warpKey !== key || !entry.warp) {
        const warp = entry.warp ?? document.createElement('canvas');
        warp.width = cw;
        warp.height = ch;
        const wctx = warp.getContext('2d');
        if (!wctx) return false;
        wctx.clearRect(0, 0, cw, ch);
        wctx.setTransform(scale, 0, 0, scale, -b.left * scale + pad, -b.top * scale + pad);
        drawProjectiveMesh(wctx, src.canvas, src.canvas.width, src.canvas.height, quad, meshDivisions(quad, 16, 32), seam);
        entry.warp = warp;
        entry.warpKey = key;
      }
      o._setShadow?.(ctx);
      ctx.drawImage(entry.warp, b.left - pad / scale, b.top - pad / scale, entry.warp.width / scale, entry.warp.height / scale);
    }
  } finally {
    ctx.restore();
  }
  return true;
}

/** Pixels of the warped layer for SVG export, with its design-space bounds. */
function bakeWarp(o: AnyObj): { dataUrl: string; left: number; top: number; width: number; height: number } | null {
  const entry = ensureSource(o);
  if (!entry) return null;
  const quad = displayQuad(o, entry);
  if (!quad || !isValidQuad(quad, 1e-3)) return null;
  const b = quadBounds(quad);
  const pad = 2;
  let density = entry.source.mult;
  density = Math.max(0.05, Math.min(
    density,
    (MAX_RASTER_SIDE - pad * 2) / Math.max(b.width, 1),
    (MAX_RASTER_SIDE - pad * 2) / Math.max(b.height, 1),
    Math.sqrt(MAX_RASTER_PIXELS / Math.max(b.width * b.height, 1)),
  ));
  const out = document.createElement('canvas');
  out.width = Math.max(2, Math.ceil(b.width * density) + pad * 2);
  out.height = Math.max(2, Math.ceil(b.height * density) + pad * 2);
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  const quadPx = quad.map((p) => ({ x: (p.x - b.left) * density + pad, y: (p.y - b.top) * density + pad })) as Quad;
  const s = entry.source;
  if (!drawProjectiveMesh(ctx, s.canvas, s.canvas.width, s.canvas.height, quadPx, meshDivisions(quadPx, 24, 48), 0.6)) return null;
  const dataUrl = out.toDataURL('image/png');
  const result = {
    dataUrl,
    left: b.left - pad / density,
    top: b.top - pad / density,
    width: out.width / density,
    height: out.height / density,
  };
  out.width = 0;
  return result;
}

function pointInConvexQuad(p: Pt, q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/* ───────────────────────────── hook installer ───────────────────────────── */

const hooked = new WeakSet<FabricObject>();

/**
 * Installs the persistent warp hook on one object. Idempotent; call it AFTER
 * the other render hooks so the warp wraps their composite result.
 */
export function installPerspectiveHook(obj: FabricObject): void {
  if (hooked.has(obj)) return;
  hooked.add(obj);
  const o = obj as AnyObj;

  const innerRender = o.render;
  o.render = function (this: AnyObj, ctx: CanvasRenderingContext2D) {
    if (!isActive(this)) return innerRender.call(this, ctx);
    if (this.isNotVisible?.()) return undefined;
    let ok = false;
    try {
      ok = drawWarped(this, ctx);
    } catch (error) {
      console.error('[perspective] warp render failed', error);
    }
    if (!ok) return innerRender.call(this, ctx);
    return undefined;
  };

  const innerContains = o.containsPoint as (...a: any[]) => boolean; // eslint-disable-line @typescript-eslint/no-explicit-any
  o.containsPoint = function (this: AnyObj, point: Pt, ...rest: unknown[]) {
    if (isActive(this)) {
      const entry = cache.get(this);
      if (entry && !entry.failed) {
        const q = displayQuad(this, entry);
        if (q) return pointInConvexQuad(point, q);
      }
    }
    return innerContains.call(this, point, ...rest);
  };

  const innerOnScreen = o.isOnScreen as (...a: any[]) => boolean; // eslint-disable-line @typescript-eslint/no-explicit-any
  o.isOnScreen = function (this: AnyObj, ...args: unknown[]) {
    if (isActive(this)) return true; // the warped quad can leave the flat box
    return innerOnScreen.apply(this, args);
  };

  const innerSVG = o.toSVG;
  o.toSVG = function (this: AnyObj, reviver?: (markup: string) => string) {
    if (!isActive(this)) return innerSVG.call(this, reviver);
    let baked: ReturnType<typeof bakeWarp> = null;
    try { baked = bakeWarp(this); } catch { baked = null; }
    if (!baked) return innerSVG.call(this, reviver);
    const markup = `<g>\n<image x="${baked.left}" y="${baked.top}" width="${baked.width}" height="${baked.height}" preserveAspectRatio="none" style="opacity: ${this.opacity ?? 1};" xlink:href="${baked.dataUrl}"></image>\n</g>\n`;
    return reviver ? reviver(markup) : markup;
  };
}
