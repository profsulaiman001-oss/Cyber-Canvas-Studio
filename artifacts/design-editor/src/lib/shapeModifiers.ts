/**
 * Shape Modifiers engine: Union, Subtract, Intersect, Exclude, Divide, Trim,
 * Weld and Compound across text, shapes, vectors, groups and images.
 *
 * Every selected layer is first reduced to world-space geometry plus the style
 * that paints it. Shapes and vectors are converted exactly from their own data;
 * text and transparent images are outlined from their rendered alpha. Nothing
 * on the canvas changes until every output object has been built.
 */
import {
  ActiveSelection, Canvas, FabricObject, Gradient, Group, Path as FabricPath,
  Pattern, Point, Shadow, util,
} from 'fabric';
import { FABRIC_EDITOR_CLONE_PROPS } from '@/hooks/useFabricCanvas';
import { buildCornerRadiusPathData } from '@/lib/radiusUtils';
import { getPerspectiveDisplayQuad } from '@/lib/perspectiveLayer';
import { traceAlpha } from '@/lib/contourTrace';

export type BoolOp = 'unite' | 'subtract' | 'intersect' | 'exclude' | 'divide' | 'trim' | 'weld' | 'compound';
export type BoolResult = boolean | 'styled-group';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = any;
type PaperItem = any;
type Matrix = [number, number, number, number, number, number];

interface Part {
  source: Obj;
  geom: PaperItem;
  /** Images and other pixel layers are masked, never repainted. */
  raster: boolean;
  matrix: Matrix;
  opacity: number;
  blend: string;
  /** Replaces the source fill (per-character colours, stroke-only lines, text backgrounds). */
  fill?: unknown;
  noStroke?: boolean;
}

interface Layer { obj: Obj; parts: Part[]; region: PaperItem; raster: boolean }
interface Piece { geom: PaperItem; part: Part }

const LABELS: Record<BoolOp, string> = {
  unite: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude',
  divide: 'Divide', trim: 'Trim', weld: 'Weld', compound: 'Compound',
};

const KAPPA = 0.5522847498;
const MIN_AREA = 0.5;
const CLEAR = 'rgba(0,0,0,0)';
const NO_INSERT = { insert: false };

let paperLib: any = null;

async function getPaper() {
  if (paperLib) return paperLib;
  const mod: any = await import('paper');
  const lib = mod.default || mod;
  const offscreen = document.createElement('canvas');
  offscreen.width = 100;
  offscreen.height = 100;
  lib.setup(offscreen);
  paperLib = lib;
  return paperLib;
}

/* ───────────────────────────── paper helpers ───────────────────────────── */

const childrenOf = (item: PaperItem): PaperItem[] => (item?.children?.length ? item.children : item ? [item] : []);
const areaOf = (item: PaperItem): number =>
  childrenOf(item).reduce((sum, child) => sum + Math.abs(child.area || 0), 0);
const isEmpty = (item: PaperItem | null) => !item || !item.pathData || areaOf(item) < MIN_AREA;

function pathFromData(pp: any, data: string, matrix?: Matrix): PaperItem {
  const item = new pp.CompoundPath({ pathData: data, insert: false });
  item.fillRule = 'evenodd';
  if (matrix) item.transform(new pp.Matrix(...matrix));
  // Fills close every sub-path implicitly, so boolean operations must too.
  childrenOf(item).forEach((child) => { child.closed = true; });
  return item;
}

/** Resolves self-overlaps and orientation so later operations are reliable. */
function normalise(pp: any, item: PaperItem, fillRule: string): PaperItem {
  item.fillRule = fillRule;
  // Uniting with an empty path runs the same clean-up on a single shape.
  const resolved = item.unite(new pp.Path({ insert: false }), NO_INSERT);
  return resolved ?? item;
}

const unite = (a: PaperItem | null, b: PaperItem) => (a ? a.unite(b, NO_INSERT) : b);
const unionAll = (items: PaperItem[]) => items.reduce<PaperItem | null>(unite, null);

/** Separate islands (each with its own holes). Used by Divide. */
function islands(pp: any, item: PaperItem): PaperItem[] {
  const children = childrenOf(item)
    .filter((c) => Math.abs(c.area || 0) >= MIN_AREA)
    .sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const probes = children.map((c) => c.interiorPoint);
  const parents = children.map((_c, i) => children.slice(0, i).map((_o, j) => j).filter((j) => children[j].contains(probes[i])));
  return children.flatMap((child, i) => {
    if (parents[i].length % 2 === 1) return [];
    const holes = children.filter((_h, j) => parents[j].length === parents[i].length + 1 && parents[j].includes(i));
    const data = [child, ...holes].map((c) => c.pathData).join(' ');
    return [pathFromData(pp, data)];
  });
}

/* ───────────────────────────── geometry intake ─────────────────────────── */

const isText = (obj: Obj) => ['text', 'i-text', 'textbox'].includes(String(obj.type).toLowerCase());

function isVisiblePaint(paint: unknown): boolean {
  if (!paint) return false;
  if (typeof paint !== 'string') return true;
  const value = paint.trim().toLowerCase();
  return value !== '' && value !== 'transparent' && !/^rgba\([^)]*,\s*0(\.0+)?\)$/.test(value);
}

const hasStroke = (obj: Obj) => isVisiblePaint(obj.stroke) && (obj.strokeWidth ?? 0) > 0;

function ellipseData(rx: number, ry: number, start = 0, end = 360): string {
  const full = Math.abs(end - start) >= 360;
  let sweep = full ? 360 : (((end - start) % 360) + 360) % 360;
  if (sweep === 0) sweep = 360;
  const steps = Math.max(1, Math.ceil(sweep / 90));
  const step = (sweep / steps) * (Math.PI / 180);
  const k = (4 / 3) * Math.tan(step / 4);
  let a = start * (Math.PI / 180);
  let d = `M ${rx * Math.cos(a)} ${ry * Math.sin(a)}`;
  for (let i = 0; i < steps; i += 1) {
    const b = a + step;
    d += ` C ${rx * (Math.cos(a) - k * Math.sin(a))} ${ry * (Math.sin(a) + k * Math.cos(a))}`
      + ` ${rx * (Math.cos(b) + k * Math.sin(b))} ${ry * (Math.sin(b) - k * Math.cos(b))}`
      + ` ${rx * Math.cos(b)} ${ry * Math.sin(b)}`;
    a = b;
  }
  return `${d} Z`;
}

function rectData(obj: Obj): string {
  const w = obj.width, h = obj.height;
  if (obj.cornerRadii) {
    const s = obj.getObjectScaling();
    return buildCornerRadiusPathData(w, h, obj.cornerRadii, s.x, s.y);
  }
  const x = -w / 2, y = -h / 2;
  const rx = Math.min(Math.max(obj.rx || obj.ry || 0, 0), w / 2);
  const ry = Math.min(Math.max(obj.ry || obj.rx || 0, 0), h / 2);
  if (!rx || !ry) return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  const cx = rx * (1 - KAPPA), cy = ry * (1 - KAPPA);
  return `M ${x + rx} ${y} L ${x + w - rx} ${y} C ${x + w - cx} ${y} ${x + w} ${y + cy} ${x + w} ${y + ry}`
    + ` L ${x + w} ${y + h - ry} C ${x + w} ${y + h - cy} ${x + w - cx} ${y + h} ${x + w - rx} ${y + h}`
    + ` L ${x + rx} ${y + h} C ${x + cx} ${y + h} ${x} ${y + h - cy} ${x} ${y + h - ry}`
    + ` L ${x} ${y + ry} C ${x} ${y + cy} ${x + cx} ${y} ${x + rx} ${y} Z`;
}

/** Exact outline in object-local (centred) coordinates, or null if the type has none. */
function localPathData(obj: Obj): string | null {
  const type = String(obj.type).toLowerCase();
  const offset = obj.pathOffset ?? { x: 0, y: 0 };
  if (type === 'rect') return rectData(obj);
  if (type === 'circle') return ellipseData(obj.radius, obj.radius, obj.startAngle ?? 0, obj.endAngle ?? 360);
  if (type === 'ellipse') return ellipseData(obj.rx, obj.ry);
  if (type === 'triangle') {
    const w = obj.width / 2, h = obj.height / 2;
    return `M ${-w} ${h} L 0 ${-h} L ${w} ${h} Z`;
  }
  if (type === 'polygon' || type === 'polyline') {
    if (!obj.points?.length) return null;
    return `M ${obj.points.map((p: Point) => `${p.x - offset.x} ${p.y - offset.y}`).join(' L ')} Z`;
  }
  if (type === 'path' && Array.isArray(obj.path)) {
    return obj.path.map((command: any[]) => {
      const [name, ...values] = command;
      return `${name} ${values.map((v: number, i: number) => v - (i % 2 === 0 ? offset.x : offset.y)).join(' ')}`;
    }).join(' ');
  }
  return null;
}

function isOpenStroke(obj: Obj): boolean {
  if (isVisiblePaint(obj.fill) && obj.type !== 'line') return false;
  if (!hasStroke(obj)) return false;
  if (obj.type === 'line' || obj.type === 'polyline') return true;
  return obj.type === 'path' && !obj.path?.some((c: any[]) => c[0] === 'Z' || c[0] === 'z');
}

/** Effect and paint settings that would distort a silhouette, switched off while capturing. */
const CAPTURE_OFF: Record<string, unknown> = {
  opacity: 1, shadow: null, globalCompositeOperation: 'source-over', backgroundColor: '',
  textEffects: undefined, _glow: undefined, _depth3d: undefined, _innerShadow: undefined,
  innerShadow: undefined, effect3D: undefined, _contactShadow: undefined, _castShadow: undefined,
  _texture: undefined, objectCaching: false,
};

function withOverrides<T>(obj: Obj, overrides: Record<string, unknown>, run: () => T): T {
  const saved = Object.keys(overrides).map((key) => [key, Object.prototype.hasOwnProperty.call(obj, key), obj[key]] as const);
  Object.assign(obj, overrides);
  obj.dirty = true;
  try {
    return run();
  } finally {
    saved.forEach(([key, own, value]) => {
      if (own) obj[key] = value;
      else delete obj[key];
    });
    obj.dirty = true;
  }
}

interface Box { left: number; top: number; width: number; height: number }

const captureScale = (box: Box) =>
  Math.min(8, 4096 / Math.max(box.width, box.height, 1), Math.sqrt(12e6 / Math.max(box.width * box.height, 1)));

function traceCanvas(pp: any, canvas: HTMLCanvasElement, toWorld: (p: { x: number; y: number }) => { x: number; y: number }) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !canvas.width || !canvas.height) return null;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = traceAlpha(data, canvas.width, canvas.height, toWorld);
  return d ? normalise(pp, pathFromData(pp, d), 'evenodd') : null;
}

/** Renders into a world-aligned canvas covering `box` and outlines the result. */
function traceRender(pp: any, box: Box, draw: (ctx: CanvasRenderingContext2D) => void): PaperItem | null {
  const scale = captureScale(box);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(box.width * scale));
  canvas.height = Math.max(1, Math.ceil(box.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.setTransform(scale, 0, 0, scale, -box.left * scale, -box.top * scale);
  draw(ctx);
  return traceCanvas(pp, canvas, (p) => ({ x: box.left + p.x / scale, y: box.top + p.y / scale }));
}

function worldBox(obj: Obj, pad: number): Box {
  const m = obj.calcTransformMatrix() as Matrix;
  const dims = obj._getNonTransformedDimensions?.() ?? { x: obj.width, y: obj.height };
  const hw = dims.x / 2 + pad, hh = dims.y / 2 + pad;
  const xs: number[] = [], ys: number[] = [];
  [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(([x, y]) => {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  });
  const left = Math.min(...xs), top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** Draws an object's own glyphs / strokes (no effect hooks) with its full transform. */
function traceOwnRender(pp: any, obj: Obj, overrides: Record<string, unknown>, pad: number) {
  return withOverrides(obj, { ...CAPTURE_OFF, ...overrides }, () =>
    traceRender(pp, worldBox(obj, pad), (ctx) => {
      ctx.transform(...(obj.calcTransformMatrix() as Matrix));
      obj._render(ctx);
    }));
}

function quadGeometry(pp: any, obj: Obj): PaperItem {
  const w = (obj.width ?? 0) / 2, h = (obj.height ?? 0) / 2;
  return pathFromData(pp, `M ${-w} ${-h} L ${w} ${-h} L ${w} ${h} L ${-w} ${h} Z`, obj.calcTransformMatrix() as Matrix);
}

/** True when a bitmap has no transparent pixels, so its frame is its exact outline. */
function isOpaqueBitmap(obj: Obj): boolean {
  const el = obj.getElement?.();
  if (!el) return false;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(el, 0, 0, 256, 256);
  const { data } = ctx.getImageData(0, 0, 256, 256);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return false;
  return true;
}

/** Alpha outline of a pixel layer as displayed, falling back to its frame. */
function rasterGeometry(pp: any, obj: Obj): PaperItem {
  try {
    const perspective = obj._perspective ? getPerspectiveDisplayQuad(obj) : null;
    if (obj.type === 'image' && !obj.clipPath && !perspective && isOpaqueBitmap(obj)) {
      return quadGeometry(pp, obj);
    }
    const traced = withOverrides(obj, CAPTURE_OFF, () => {
      if (obj.group) {
        // toCanvasElement ignores the parent group's transform; render() honours it.
        return traceRender(pp, worldBox(obj, 2), (ctx) => obj.render(ctx));
      }
      if (perspective) {
        const points = Object.values(perspective as object) as { x: number; y: number }[];
        const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
        const left = Math.min(...xs) - 1, top = Math.min(...ys) - 1;
        const box = { left, top, width: Math.max(...xs) + 1 - left, height: Math.max(...ys) + 1 - top };
        return traceRender(pp, box, (ctx) => obj.render(ctx));
      }
      obj.setCoords();
      const bounds = obj.getBoundingRect();
      const scale = captureScale(bounds);
      const raster: HTMLCanvasElement = obj.toCanvasElement({
        multiplier: scale, enableRetinaScaling: false, withoutShadow: true,
      });
      const cx = bounds.left + bounds.width / 2, cy = bounds.top + bounds.height / 2;
      return traceCanvas(pp, raster, (p) => ({
        x: cx + (p.x - raster.width / 2) / scale,
        y: cy + (p.y - raster.height / 2) / scale,
      }));
    });
    obj.setCoords();
    return traced ?? quadGeometry(pp, obj);
  } catch (error) {
    // A cross-origin bitmap cannot be read back; mask by its frame instead.
    console.warn('[ShapeModifiers] Alpha outline unavailable, using the layer frame:', error);
    return quadGeometry(pp, obj);
  }
}

/** Glyph outlines, split by character colour so no colour is lost. */
function textParts(pp: any, obj: Obj, base: Omit<Part, 'geom'>): Part[] {
  const styles = obj.styles ?? {};
  const colours = new Set<unknown>();
  const lines: string[][] = obj._textLines ?? [];
  lines.forEach((line, visualLine) => {
    const logical = obj._styleMap?.[visualLine]?.line ?? visualLine;
    const shift = obj._styleMap?.[visualLine]?.offset ?? 0;
    line.forEach((char, i) => {
      if (char.trim()) colours.add(styles[logical]?.[shift + i]?.fill ?? obj.fill);
    });
  });
  if (!colours.size) colours.add(obj.fill);

  const pad = (obj.fontSize ?? 40) * 0.5;
  const glyphs = (colour: unknown | null): PaperItem | null => {
    const recoloured: Record<string, Record<string, unknown>> = {};
    Object.entries(styles as Record<string, Record<string, any>>).forEach(([line, chars]) => {
      recoloured[line] = {};
      Object.entries(chars).forEach(([index, style]) => {
        const own = style.fill ?? obj.fill;
        recoloured[line][index] = {
          ...style, stroke: undefined, textBackgroundColor: '',
          fill: colour === null || own === colour ? '#000' : CLEAR,
        };
      });
    });
    return traceOwnRender(pp, obj, {
      styles: recoloured,
      fill: colour === null || obj.fill === colour ? '#000' : CLEAR,
      stroke: null, strokeWidth: 0, textBackgroundColor: '',
    }, pad);
  };

  const parts: Part[] = [];
  const box = (fill: unknown, geom: PaperItem | null) => {
    if (geom) parts.push({ ...base, geom, fill, noStroke: true });
  };
  // Backgrounds sit below the glyphs; later parts paint over earlier ones.
  if (isVisiblePaint(obj.backgroundColor)) box(obj.backgroundColor, quadGeometry(pp, obj));
  if (isVisiblePaint(obj.textBackgroundColor)) {
    box(obj.textBackgroundColor, traceOwnRender(pp, obj, { fill: CLEAR, stroke: null, styles: {} }, pad));
  }
  const single = colours.size === 1;
  colours.forEach((colour) => {
    const geom = glyphs(single ? null : colour);
    if (geom) parts.push({ ...base, geom, fill: single ? (colour === obj.fill ? undefined : colour) : colour });
  });
  return parts;
}

/** Styling carried by a group itself, which would be lost if its children were taken apart. */
const isSealedGroup = (obj: Obj) => Boolean(
  obj._mockup || obj.clipPath || obj._perspective || obj.shadow || obj._glow || obj._depth3d
  || obj.textEffects?.stack?.length,
);

function collectParts(pp: any, obj: Obj, opacity: number, blend: string): Part[] {
  if (obj.visible === false) return [];
  const ownBlend = obj.globalCompositeOperation;
  const base = {
    source: obj,
    raster: false,
    matrix: obj.calcTransformMatrix() as Matrix,
    opacity: opacity * (obj.opacity ?? 1),
    blend: ownBlend && ownBlend !== 'source-over' ? ownBlend : blend,
  };

  if (obj.type === 'group' && !isSealedGroup(obj)) {
    return obj.getObjects().flatMap((child: Obj) => collectParts(pp, child, base.opacity, base.blend));
  }
  if (isText(obj) && !obj._perspective) return textParts(pp, obj, base);

  if (!obj.clipPath && !obj._perspective) {
    if (isOpenStroke(obj)) {
      const geom = traceOwnRender(pp, obj, { fill: null, stroke: '#000' }, (obj.strokeWidth ?? 1) * 2);
      return geom ? [{ ...base, geom, fill: obj.stroke, noStroke: true }] : [];
    }
    const data = localPathData(obj);
    if (data) {
      const geom = normalise(pp, pathFromData(pp, data, base.matrix), obj.fillRule || 'nonzero');
      return isEmpty(geom) ? [] : [{ ...base, geom }];
    }
  }
  return [{ ...base, raster: true, geom: rasterGeometry(pp, obj) }];
}

/* ───────────────────────────── styling output ──────────────────────────── */

const uid = () => `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;

function tag(target: Obj, name: string) {
  target._uid = uid();
  target._name = name;
  target._isCustomName = true;
}

/** Re-anchors a gradient or pattern so it lands on the same pixels of the new path. */
function transferPaint(paint: any, part: Part, path: Obj): any {
  if (!paint || typeof paint === 'string' || !paint.toLive) return paint;
  const source = part.source;
  const percentage = paint.gradientUnits === 'percentage';
  const local: Matrix = [
    percentage ? source.width : 1, 0, 0, percentage ? source.height : 1,
    -source.width / 2 + (paint.offsetX || 0), -source.height / 2 + (paint.offsetY || 0),
  ];
  const own = paint.gradientTransform || paint.patternTransform || [1, 0, 0, 1, 0, 0];
  const world = util.multiplyTransformMatrices(part.matrix, util.multiplyTransformMatrices(local, own));
  const transform = util.multiplyTransformMatrices(
    [1, 0, 0, 1, path.width / 2 - path.pathOffset.x, path.height / 2 - path.pathOffset.y],
    world,
  );
  if (paint.colorStops) {
    return new Gradient({
      type: paint.type,
      gradientUnits: 'pixels',
      coords: { ...paint.coords },
      colorStops: paint.colorStops.map((stop: object) => ({ ...stop })),
      offsetX: 0,
      offsetY: 0,
      gradientTransform: transform,
    } as any);
  }
  return new Pattern({
    source: paint.source, repeat: paint.repeat, crossOrigin: paint.crossOrigin,
    offsetX: 0, offsetY: 0, patternTransform: transform,
  });
}

const COPIED_EFFECTS = [
  '_depth3d', '_innerShadow', '_dropShadowOff', '_contactShadow', '_castShadow', '_glow',
  '_gradientConfig', '_textureKey', '_texture', '_origFill', '_adjustmentBase', '_adjustments',
  'effect3D', 'innerShadow', 'textEffects', 'animation', '_layerTag',
];

function copyEffects(source: Obj, target: Obj) {
  COPIED_EFFECTS.forEach((key) => {
    const value = source[key];
    if (value === undefined) return;
    try {
      target[key] = value === null ? null : JSON.parse(JSON.stringify(value));
    } catch {
      target[key] = value;
    }
  });
  target.dirty = true;
}

function makePath(piece: Piece, name: string, fillRule: 'evenodd' | 'nonzero' = 'evenodd'): FabricObject {
  const { part, geom } = piece;
  const source = part.source;
  const [a, b, c, d] = part.matrix;
  const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
  const strokeScale = source.strokeUniform ? 1 : scale;

  const path: Obj = new FabricPath(geom.pathData, { originX: 'center', originY: 'center', fillRule });
  // Geometry is already in canvas coordinates: centre it on itself, at scale 1.
  path.setPositionByOrigin(new Point(path.pathOffset.x, path.pathOffset.y), 'center', 'center');

  const stroked = !part.noStroke && Boolean(source.stroke);
  const shadow = source.shadow;
  const shadowScale = shadow?.nonScaling ? 1 : scale;
  path.set({
    fill: transferPaint(part.fill ?? source.fill, part, path),
    stroke: stroked ? transferPaint(source.stroke, part, path) : null,
    strokeWidth: stroked ? (source.strokeWidth ?? 0) * strokeScale : 0,
    strokeDashArray: stroked && source.strokeDashArray
      ? source.strokeDashArray.map((v: number) => v * strokeScale) : null,
    strokeDashOffset: (source.strokeDashOffset ?? 0) * strokeScale,
    strokeLineCap: source.strokeLineCap,
    strokeLineJoin: source.strokeLineJoin,
    strokeMiterLimit: source.strokeMiterLimit,
    strokeUniform: source.strokeUniform,
    opacity: part.opacity,
    shadow: shadow ? new Shadow({
      color: shadow.color,
      blur: shadow.blur * shadowScale,
      offsetX: shadow.offsetX * shadowScale,
      offsetY: shadow.offsetY * shadowScale,
      affectStroke: shadow.affectStroke,
      nonScaling: shadow.nonScaling,
    }) : null,
    paintFirst: source.paintFirst,
    globalCompositeOperation: part.blend,
  });
  path.setPositionByOrigin(new Point(path.pathOffset.x, path.pathOffset.y), 'center', 'center');
  path.setCoords();
  tag(path, name);
  copyEffects(source, path);
  return path;
}

/**
 * Masks a copy of a pixel layer. The mask lives in the layer's own coordinates,
 * so it follows later moves and transforms, and Release Mask restores the image.
 */
async function makeClipped(pp: any, piece: Piece, name: string): Promise<FabricObject> {
  const source = piece.part.source;
  const copy: Obj = await source.clone(FABRIC_EDITOR_CLONE_PROPS);
  if (source.group) util.applyTransformToObject(copy, piece.part.matrix);
  copy.set({ opacity: piece.part.opacity, globalCompositeOperation: piece.part.blend });
  // A layer that is already masked or warped keeps that; the new mask wraps it.
  const target: Obj = source.clipPath || source._perspective ? new Group([copy]) : copy;
  const inverse = util.invertTransform(target.calcTransformMatrix()) as Matrix;
  const local = piece.geom.clone(NO_INSERT);
  local.transform(new pp.Matrix(...inverse));
  const clip: Obj = new FabricPath(local.pathData, {
    originX: 'center', originY: 'center', fill: '#000', stroke: null, strokeWidth: 0, fillRule: 'evenodd',
  });
  clip.set({ left: clip.pathOffset.x, top: clip.pathOffset.y });
  target.clipPath = clip;
  target.dirty = true;
  tag(target, name);
  return target;
}

/* ───────────────────────────── operations ──────────────────────────────── */

/** Splits a layer region among the parts (colours) that are visible inside it. */
function paint(region: PaperItem, layer: Layer): Piece[] {
  if (isEmpty(region)) return [];
  if (layer.parts.length === 1) return [{ geom: region, part: layer.parts[0] }];
  const pieces: Piece[] = [];
  let covered: PaperItem | null = null;
  for (let i = layer.parts.length - 1; i >= 0; i -= 1) {
    const part = layer.parts[i];
    let geom = region.intersect(part.geom, NO_INSERT);
    if (covered && !isEmpty(geom)) geom = geom.subtract(covered, NO_INSERT);
    covered = unite(covered, part.geom);
    if (!isEmpty(geom)) pieces.unshift({ geom, part });
  }
  return pieces;
}

/** Planar split of all layers: each face knows its topmost owner and how many cover it. */
function faces(layers: Layer[]) {
  let result: { geom: PaperItem; owner: number; count: number }[] = [];
  layers.forEach((layer, owner) => {
    let remaining = layer.region;
    const next: typeof result = [];
    result.forEach((face) => {
      const shared = face.geom.intersect(layer.region, NO_INSERT);
      if (isEmpty(shared)) { next.push(face); return; }
      const rest = face.geom.subtract(layer.region, NO_INSERT);
      if (!isEmpty(rest)) next.push({ ...face, geom: rest });
      next.push({ geom: shared, owner, count: face.count + 1 });
      remaining = remaining.subtract(face.geom, NO_INSERT);
    });
    if (!isEmpty(remaining)) next.push({ geom: remaining, owner, count: 1 });
    result = next;
  });
  return result;
}

const STYLE_KEYS = [
  'fill', 'stroke', 'strokeWidth', 'strokeDashArray', 'strokeDashOffset', 'strokeLineCap',
  'strokeLineJoin', 'strokeMiterLimit', 'strokeUniform', 'opacity', 'shadow', 'fillRule',
  'paintFirst', 'globalCompositeOperation', 'backgroundColor', 'textBackgroundColor',
  ...COPIED_EFFECTS.filter((key) => key !== 'animation' && key !== '_layerTag'),
];

/** Can one path carry every selected layer's look without losing anything? */
function hasUniformStyle(objs: Obj[]): boolean {
  if (objs.some((obj) =>
    obj.type === 'image' || obj.type === 'group'
    || (obj.fill != null && typeof obj.fill !== 'string')
    || (obj.stroke != null && typeof obj.stroke !== 'string')
    || Object.values(obj.styles ?? {}).some((line: any) =>
      Object.values(line).some((style: any) => style.fill && style.fill !== obj.fill)))) {
    return false;
  }
  const signatures = objs.map((obj) => {
    const serialized = obj.toObject(FABRIC_EDITOR_CLONE_PROPS);
    return JSON.stringify(STYLE_KEYS.map((key) => serialized[key] || null));
  });
  return signatures.every((signature) => signature === signatures[0]);
}

function compute(pp: any, op: BoolOp, layers: Layer[], uniform: boolean): Piece[] {
  const bottom = layers[0];
  const regions = layers.map((layer) => layer.region);
  const first = (region: PaperItem | null): Piece[] =>
    isEmpty(region) ? [] : [{ geom: region, part: bottom.parts[0] }];

  switch (op) {
    case 'unite':
    case 'weld':
      return first(unionAll(regions));
    case 'compound':
      return first(pathFromData(pp, layers.flatMap((l) => l.parts.map((p) => p.geom.pathData)).join(' ')));
    case 'subtract':
      return paint(bottom.region.subtract(unionAll(regions.slice(1)), NO_INSERT), bottom);
    case 'intersect': {
      // A pixel layer in the selection is what the other shapes mask.
      const owner = layers.find((l) => l.raster) ?? bottom;
      return paint(regions.reduce((a, b) => a.intersect(b, NO_INSERT)), owner);
    }
    case 'exclude': {
      if (uniform) return first(regions.reduce((a, b) => a.exclude(b, NO_INSERT)));
      const odd = faces(layers).filter((face) => face.count % 2 === 1);
      return layers.flatMap((layer, i) => {
        const region = unionAll(odd.filter((face) => face.owner === i).map((face) => face.geom));
        return region ? paint(region, layer) : [];
      });
    }
    case 'trim':
      return layers.flatMap((layer, i) => {
        const above = unionAll(regions.slice(i + 1));
        return paint(above ? layer.region.subtract(above, NO_INSERT) : layer.region, layer);
      });
    case 'divide':
      return faces(layers).flatMap((face) =>
        paint(face.geom, layers[face.owner]).flatMap((piece) =>
          islands(pp, piece.geom).map((geom) => ({ geom, part: piece.part }))));
  }
}

/** Replaces `objs` with `output`, keeping the stacking position of the topmost one. */
function replace(canvas: Canvas, objs: Obj[], output: FabricObject) {
  const order: FabricObject[] = canvas.getObjects();
  const selected = new Set(objs);
  const top = Math.max(...objs.map((obj) => order.indexOf(obj)));
  const index = order.slice(0, top + 1).filter((obj) => !selected.has(obj)).length;
  canvas.remove(...objs);
  canvas.insertAt(Math.min(index, canvas.getObjects().length), output);
  canvas.setActiveObject(output);
  canvas.renderAll();
}

/** Lossless fallback for Union / Weld / Compound: the untouched layers, grouped. */
function keepAsStyledGroup(canvas: Canvas, objs: Obj[], name: string) {
  const order: FabricObject[] = canvas.getObjects();
  const selected = new Set(objs);
  const top = Math.max(...objs.map((obj) => order.indexOf(obj)));
  const index = order.slice(0, top + 1).filter((obj) => !selected.has(obj)).length;
  const group = new Group(objs);
  canvas.remove(...objs);
  tag(group, name);
  canvas.insertAt(Math.min(index, canvas.getObjects().length), group);
  canvas.setActiveObject(group);
  canvas.renderAll();
}

export async function performBooleanOp(selection: FabricObject[], op: BoolOp, canvas: Canvas): Promise<BoolResult> {
  if (selection.length < 2) return false;
  // While objects belong to an ActiveSelection their coordinates are relative to
  // it, so release it first: everything below then reads true canvas positions.
  canvas.discardActiveObject();
  const order = canvas.getObjects();
  const objs: Obj[] = [...selection].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const restoreSelection = () => {
    canvas.setActiveObject(new ActiveSelection(objs, { canvas }));
    canvas.requestRenderAll();
  };

  let done = false;
  let pp: any = null;
  try {
    const hasPixels = objs.some((obj) => obj.type === 'image' || obj._mockup);
    const uniform = hasUniformStyle(objs);
    // Union, Weld and Compound make ONE outline. When that would drop pixels
    // (any of them) or colours (Union, Compound), keep the layers as a group.
    const makesOneOutline = op === 'unite' || op === 'compound' || op === 'weld';
    const groupName = `${LABELS[op]} (Styles Preserved)`;
    if (makesOneOutline && (hasPixels || (op !== 'weld' && !uniform))) {
      keepAsStyledGroup(canvas, objs, groupName);
      done = true;
      return 'styled-group';
    }

    await document.fonts?.ready;
    pp = await getPaper();
    pp.project.clear();

    const layers: Layer[] = objs.map((obj) => {
      const parts = collectParts(pp, obj, 1, 'source-over');
      return { obj, parts, raster: parts.some((p) => p.raster), region: unionAll(parts.map((p) => p.geom)) };
    });
    // Refuse rather than silently deleting a layer that has no area.
    if (layers.some((layer) => isEmpty(layer.region))) return false;

    // Masked or warped layers are pixels too.
    if (makesOneOutline && layers.some((layer) => layer.raster)) {
      keepAsStyledGroup(canvas, objs, groupName);
      done = true;
      return 'styled-group';
    }

    const pieces = compute(pp, op, layers, uniform && layers.every((l) => !l.raster && l.parts.length === 1));
    if (!pieces.length) return false;

    const name = `${LABELS[op]} Result`;
    const outputs: FabricObject[] = [];
    for (let i = 0; i < pieces.length; i += 1) {
      const label = pieces.length > 1 ? `${name} ${i + 1}` : name;
      outputs.push(pieces[i].part.raster
        ? await makeClipped(pp, pieces[i], label)
        : makePath(pieces[i], label));
    }

    let output = outputs[0];
    if (outputs.length > 1) {
      output = new Group(outputs);
      tag(output, name);
    }
    replace(canvas, objs, output);
    done = true;
    return true;
  } finally {
    pp?.project.clear();
    if (!done) restoreSelection();
  }
}
