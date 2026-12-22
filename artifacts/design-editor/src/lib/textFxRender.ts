/**
 * Draws rich text entrances (Animation Phase 5A) without touching the layer.
 *
 * A text layer is rendered exactly as always (through every hook it has: curved
 * text, shadows, 3D depth, inner shadow, perspective) into a scratch canvas, and
 * that picture is then composited onto the real canvas in slices: per character,
 * word or line, with their own opacity, offset, scale, mask or blur. Because the
 * slices are cut from the layer's own rendering, every visual feature of the
 * layer is kept and the layer's text string, position and fonts are never read
 * back or modified. The only thing set on a layer is a transient state object
 * (`__spxTextFx`) that lib/animationPlayer.ts attaches for the length of one
 * synchronous paint and removes again.
 *
 * The live preview, timeline scrubbing and the GIF / video export all go through
 * `applyAnimationAtTime`, so they all reach this renderer with the same state.
 */
import { fxPad } from '@/lib/textEffectStack';
import type { TextFxState } from '@/lib/animation';
import {
  GLITCH_BANDS,
  buildTextFxLayout,
  cursorVisible,
  glitchFrame,
  typewriterCount,
  unitFxState,
  wholeLayout,
  type Rect,
  type TextFxLayout,
  type TextGeometry,
  type TextGlyph,
  type TextLineGeometry,
  type TextUnitBox,
} from '@/lib/textFx';

type Mat = [number, number, number, number, number, number];

const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function invert(m: Mat): Mat | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Scale by (sx, sy) around local point (cx, cy), then move by (dx, dy). */
const unitMatrix = (cx: number, cy: number, sx: number, sy: number, dx: number, dy: number): Mat =>
  [sx, 0, 0, sy, cx + dx - sx * cx, cy + dy - sy * cy];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/* ── Transient state ────────────────────────────────────────────────── */
interface FxHost {
  __spxTextFx?: TextFxState;
}

export function setTextFxState(obj: object, state: TextFxState): void {
  (obj as FxHost).__spxTextFx = state;
}

export function clearTextFxState(obj: object): void {
  delete (obj as FxHost).__spxTextFx;
}

/* ── Reading a text layer (read only) ───────────────────────────────── */
interface CharBound {
  left: number;
  width: number;
  kernedWidth?: number;
}

interface TextLike {
  width: number;
  height: number;
  fontSize?: number;
  strokeWidth?: number;
  fill?: unknown;
  isEditing?: boolean;
  globalCompositeOperation?: string;
  shadow?: { blur?: number; offsetX?: number; offsetY?: number } | null;
  _textLines?: string[][];
  __charBounds?: CharBound[][];
  _textCurve?: { mode?: string } | null;
  _depth3d?: { enabled?: boolean; steps?: number } | null;
  getHeightOfLine?: (lineIndex: number) => number;
  _getLineLeftOffset?: (lineIndex: number) => number;
  _getNonTransformedDimensions?: () => { x: number; y: number };
  calcTransformMatrix: () => number[];
}

function visualPad(obj: TextLike, refSize: number): number {
  let pad = refSize * 0.8 + (Number(obj.strokeWidth) || 0);
  const shadow = obj.shadow;
  if (shadow) pad += (Number(shadow.blur) || 0) + Math.abs(Number(shadow.offsetX) || 0) + Math.abs(Number(shadow.offsetY) || 0);
  if (obj._depth3d?.enabled) pad += (Number(obj._depth3d.steps) || 0) * 1.5;
  return Math.min(1500, pad + fxPad(obj));
}

function readBox(obj: TextLike): Rect {
  let w = obj.width;
  let h = obj.height;
  try {
    const dims = obj._getNonTransformedDimensions?.();
    if (dims && Number.isFinite(dims.x) && Number.isFinite(dims.y)) {
      w = dims.x;
      h = dims.y;
    }
  } catch { /* use the plain size */ }
  return { x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2 };
}

/** Glyph boxes of a straight or curved text layer, or null when they cannot be read. */
function readGeometry(obj: TextLike, box: Rect, pad: number, refSize: number): TextGeometry | null {
  const textLines = obj._textLines;
  const bounds = obj.__charBounds;
  if (!Array.isArray(textLines) || !Array.isArray(bounds) || typeof obj.getHeightOfLine !== 'function') return null;
  // Curved text lays its glyphs along a path; the straight layout is stretched over the curved box.
  const curved = Boolean(obj._textCurve?.mode && obj._textCurve.mode !== 'none');
  const kx = curved && obj.width > 0 ? (box.x1 - box.x0) / obj.width : 1;
  const ky = curved && obj.height > 0 ? (box.y1 - box.y0) / obj.height : 1;
  const left = -obj.width / 2;
  let top = -obj.height / 2;
  const lines: TextLineGeometry[] = [];
  for (let i = 0; i < textLines.length; i += 1) {
    const height = obj.getHeightOfLine(i);
    const lineOffset = typeof obj._getLineLeftOffset === 'function' ? obj._getLineLeftOffset(i) : 0;
    const glyphs: TextGlyph[] = [];
    const chars = textLines[i];
    const lineBounds = bounds[i];
    if (!Array.isArray(chars) || !Array.isArray(lineBounds)) return null;
    for (let j = 0; j < chars.length; j += 1) {
      const cb = lineBounds[j];
      if (!cb) continue;
      glyphs.push({
        ch: chars[j],
        left: (left + lineOffset + cb.left) * kx,
        advance: (cb.kernedWidth ?? cb.width) * kx,
        width: cb.width * kx,
      });
    }
    lines.push({ top: top * ky, height: height * ky, glyphs });
    top += height;
  }
  return { lines, box, pad, refSize };
}

function buildLayout(obj: TextLike, fx: TextFxState): TextFxLayout {
  const refSize = Math.max(8, Number(obj.fontSize) || 40);
  const box = readBox(obj);
  const pad = visualPad(obj, refSize);
  const wholeLayer = fx.by === null;
  if (wholeLayer) return wholeLayout(box, pad, refSize);
  const geo = readGeometry(obj, box, pad, refSize);
  return geo ? buildTextFxLayout(geo, fx.by) : wholeLayout(box, pad, refSize);
}

/* ── Scratch canvases (shared, grown on demand) ─────────────────────── */
interface Surface {
  el: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

let scratchSurface: Surface | null = null;
let tintSurface: Surface | null = null;

function surface(current: Surface | null, w: number, h: number): Surface | null {
  if (!current || current.el.width < w || current.el.height < h) {
    const el = document.createElement('canvas');
    el.width = Math.max(w, current?.el.width ?? 0);
    el.height = Math.max(h, current?.el.height ?? 0);
    const ctx = el.getContext('2d');
    if (!ctx) return null;
    return { el, ctx };
  }
  return current;
}

let filterSupport: boolean | null = null;
function canBlurWithFilter(): boolean {
  if (filterSupport !== null) return filterSupport;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx && 'filter' in ctx) {
      ctx.filter = 'blur(1px)';
      filterSupport = ctx.filter === 'blur(1px)';
    } else filterSupport = false;
  } catch {
    filterSupport = false;
  }
  return filterSupport;
}

/* ── Drawing environment ────────────────────────────────────────────── */
interface DevRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Env {
  ctx: CanvasRenderingContext2D;
  F: Mat;
  Fi: Mat;
  /** Area of the scratch canvas that holds valid pixels. */
  dev: DevRect;
  src: HTMLCanvasElement;
  base: number;
  op: GlobalCompositeOperation;
  /** Device pixels per local pixel. */
  k: number;
}

function polygon(F: Mat, r: Rect): Array<[number, number]> {
  return [apply(F, r.x0, r.y0), apply(F, r.x1, r.y0), apply(F, r.x1, r.y1), apply(F, r.x0, r.y1)];
}

function boundsOf(points: Array<[number, number]>): DevRect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function intersect(a: DevRect, b: DevRect): DevRect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function snapOut(r: DevRect): DevRect {
  const x = Math.floor(r.x) - 1;
  const y = Math.floor(r.y) - 1;
  return { x, y, w: Math.ceil(r.x + r.w) + 1 - x, h: Math.ceil(r.y + r.h) + 1 - y };
}

interface DrawOptions {
  /** Fixed mask in layer space, applied before the slice moves. */
  mask?: Rect;
  blurPx?: number;
  op?: GlobalCompositeOperation;
  src?: HTMLCanvasElement;
}

/**
 * Paints the slice `rect` of the scratch picture moved by the layer-space
 * matrix `S`. The slice is cut out of the picture first (so neighbours never
 * slide into it) and only then transformed.
 */
function drawSlice(env: Env, rect: Rect, S: Mat, alpha: number, opts: DrawOptions = {}): void {
  if (alpha <= 0) return;
  const { ctx } = env;
  const poly = polygon(env.F, rect);
  const box = boundsOf(poly);
  if (!box) return;
  const area = intersect(snapOut(box), env.dev);
  if (!area) return;
  const G = mul(mul(env.F, S), env.Fi);
  ctx.save();
  try {
    ctx.globalAlpha = env.base * clamp01(alpha);
    ctx.globalCompositeOperation = opts.op ?? env.op;
    if (opts.mask) {
      ctx.setTransform(env.F[0], env.F[1], env.F[2], env.F[3], env.F[4], env.F[5]);
      ctx.beginPath();
      ctx.rect(opts.mask.x0, opts.mask.y0, opts.mask.x1 - opts.mask.x0, opts.mask.y1 - opts.mask.y0);
      ctx.clip();
    }
    ctx.setTransform(G[0], G[1], G[2], G[3], G[4], G[5]);
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.closePath();
    ctx.clip();
    if (opts.blurPx && opts.blurPx > 0.05) ctx.filter = `blur(${opts.blurPx.toFixed(2)}px)`;
    ctx.drawImage(opts.src ?? env.src, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
  } finally {
    ctx.restore();
  }
}

/** Paints several finished slices at once as one clip, so no seams show between neighbours. */
function drawUnion(env: Env, rects: Rect[], alpha: number): void {
  if (rects.length === 0 || alpha <= 0) return;
  const { ctx } = env;
  let total: DevRect | null = null;
  const polys = rects.map((r) => polygon(env.F, r));
  for (const poly of polys) {
    const b = boundsOf(poly);
    if (!b) continue;
    total = total
      ? { x: Math.min(total.x, b.x), y: Math.min(total.y, b.y), w: Math.max(total.x + total.w, b.x + b.w) - Math.min(total.x, b.x), h: Math.max(total.y + total.h, b.y + b.h) - Math.min(total.y, b.y) }
      : b;
  }
  if (!total) return;
  const area = intersect(snapOut(total), env.dev);
  if (!area) return;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = env.base * clamp01(alpha);
    ctx.globalCompositeOperation = env.op;
    ctx.beginPath();
    for (const poly of polys) {
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i][0], poly[i][1]);
      ctx.closePath();
    }
    ctx.clip();
    ctx.drawImage(env.src, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
  } finally {
    ctx.restore();
  }
}

/** Soft blur for devices whose canvas has no `filter`: the mean of a few shifted copies. */
function blurredCopy(env: Env, radiusPx: number): HTMLCanvasElement | null {
  const tint = surface(tintSurface, env.src.width, env.src.height);
  if (!tint) return null;
  tintSurface = tint;
  const t = tint.ctx;
  const { dev } = env;
  t.save();
  t.setTransform(1, 0, 0, 1, 0, 0);
  t.globalAlpha = 1;
  t.globalCompositeOperation = 'source-over';
  t.clearRect(dev.x, dev.y, dev.w, dev.h);
  const taps: Array<[number, number]> = [[0, 0]];
  for (const ring of [0.5, 1]) {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      taps.push([Math.cos(a) * radiusPx * ring, Math.sin(a) * radiusPx * ring]);
    }
  }
  taps.forEach(([ox, oy], i) => {
    t.globalAlpha = 1 / (i + 1);
    t.drawImage(env.src, dev.x, dev.y, dev.w, dev.h, dev.x + ox, dev.y + oy, dev.w, dev.h);
  });
  t.restore();
  return tint.el;
}

/** A copy of the scratch picture filled with one colour, for the glitch ghosts. */
function tintedCopy(env: Env, color: string): HTMLCanvasElement | null {
  const tint = surface(tintSurface, env.src.width, env.src.height);
  if (!tint) return null;
  tintSurface = tint;
  const t = tint.ctx;
  const { dev } = env;
  t.save();
  t.setTransform(1, 0, 0, 1, 0, 0);
  t.globalAlpha = 1;
  t.globalCompositeOperation = 'source-over';
  t.clearRect(dev.x, dev.y, dev.w, dev.h);
  t.drawImage(env.src, dev.x, dev.y, dev.w, dev.h, dev.x, dev.y, dev.w, dev.h);
  t.globalCompositeOperation = 'source-in';
  t.fillStyle = color;
  t.fillRect(dev.x, dev.y, dev.w, dev.h);
  t.restore();
  return tint.el;
}

function cursorColor(fill: unknown): string {
  if (typeof fill === 'string' && fill) return fill;
  const stops = (fill as { colorStops?: Array<{ color?: string }> } | null)?.colorStops;
  return stops?.[0]?.color ?? '#ffffff';
}

/* ── One frame ──────────────────────────────────────────────────────── */
function paintFrame(env: Env, obj: TextLike, fx: TextFxState, layout: TextFxLayout): void {
  const { units, region } = layout;
  const cx = (region.x0 + region.x1) / 2;
  const cy = (region.y0 + region.y1) / 2;

  switch (fx.preset) {
    case 'typewriter': {
      const n = units.length;
      const count = typewriterCount(fx, n);
      const rects: Rect[] = [];
      units.forEach((u, i) => {
        if (i >= count) return;
        const last = rects[rects.length - 1];
        const prev = units[i - 1];
        // Neighbouring slices of one line merge into one rectangle.
        if (last && prev && prev.line === u.line) last.x1 = u.slice.x1;
        else rects.push({ ...u.slice });
      });
      drawUnion(env, rects, 1);
      if (fx.cursor && cursorVisible(fx.time) && n > 0) {
        const anchor: TextUnitBox = units[Math.min(Math.max(count - 1, 0), n - 1)];
        const w = Math.max(1.5, layout.refSize * 0.055);
        const x = count === 0 ? units[0].realX0 - w * 1.6 : anchor.realX1 + w * 0.8;
        const bandH = anchor.band.y1 - anchor.band.y0;
        env.ctx.save();
        try {
          env.ctx.setTransform(env.F[0], env.F[1], env.F[2], env.F[3], env.F[4], env.F[5]);
          env.ctx.globalAlpha = env.base * 0.9;
          env.ctx.fillStyle = cursorColor(obj.fill);
          env.ctx.fillRect(x - w / 2, anchor.band.y0 + bandH * 0.1, w, bandH * 0.8);
        } finally {
          env.ctx.restore();
        }
      }
      return;
    }

    case 'wordFade':
    case 'wordPop':
    case 'wordSlideUp':
    case 'charCascade': {
      const n = units.length;
      const settled: Rect[] = [];
      const moving: Array<{ u: TextUnitBox; S: Mat; alpha: number; mask?: Rect }> = [];
      units.forEach((u, i) => {
        const st = unitFxState(fx, u, i, n);
        if (st.hidden) return;
        if (st.neutral) {
          settled.push(u.slice);
          return;
        }
        let mask: Rect | undefined;
        if (st.mask) {
          const extra = layout.refSize * 0.4 * st.maskRamp;
          mask = { x0: u.slice.x0, x1: u.slice.x1, y0: u.band.y0 - extra, y1: u.band.y1 + extra };
        }
        moving.push({ u, S: unitMatrix(u.cx, u.cy, st.scale, st.scale, st.dx, st.dy), alpha: st.alpha, mask });
      });
      drawUnion(env, settled, 1);
      for (const m of moving) drawSlice(env, m.u.slice, m.S, m.alpha, { mask: m.mask });
      return;
    }

    case 'blurReveal': {
      const e = clamp01(fx.eased);
      const I = fx.intensity;
      const blurPx = layout.refSize * 0.45 * I * (1 - e) * env.k;
      const zoom = 1 + 0.08 * I * (1 - e);
      const S = unitMatrix(cx, cy, zoom, zoom, 0, 0);
      const alpha = clamp01(e * 2);
      if (blurPx <= 0.05) drawSlice(env, region, S, alpha);
      else if (canBlurWithFilter()) drawSlice(env, region, S, alpha, { blurPx });
      else {
        const soft = blurredCopy(env, blurPx);
        if (soft) drawSlice(env, region, S, alpha, { src: soft });
        else drawSlice(env, region, S, alpha);
      }
      return;
    }

    case 'splitReveal': {
      const e = clamp01(fx.eased);
      const half = e * ((region.x1 - region.x0) / 2);
      const mask: Rect = { x0: cx - half, x1: cx + half, y0: region.y0, y1: region.y1 };
      const stretch = 1 + 0.1 * fx.intensity * (1 - e);
      drawSlice(env, region, unitMatrix(cx, cy, stretch, 1, 0, 0), 1, { mask });
      return;
    }

    case 'glitchIn': {
      const g = glitchFrame(fx, layout.refSize);
      if (g.ghostAlpha > 0.01) {
        const red = tintedCopy(env, '#ff2d55');
        if (red) drawSlice(env, region, unitMatrix(cx, cy, 1, 1, g.splitX, g.splitY), g.ghostAlpha * g.alpha, { src: red });
        const cyan = tintedCopy(env, '#00f5ff');
        if (cyan) drawSlice(env, region, unitMatrix(cx, cy, 1, 1, -g.splitX, -g.splitY), g.ghostAlpha * g.alpha, { src: cyan });
      }
      const bandH = (region.y1 - region.y0) / GLITCH_BANDS;
      for (let b = 0; b < GLITCH_BANDS; b += 1) {
        const band: Rect = { x0: region.x0, x1: region.x1, y0: region.y0 + b * bandH, y1: region.y0 + (b + 1) * bandH };
        drawSlice(env, band, unitMatrix(cx, cy, 1, 1, g.bandShift[b], 0), g.alpha);
      }
      return;
    }

    default:
      return;
  }
}

/**
 * Draws one frame of a text entrance for `obj` onto `ctx`. `inner` is the
 * layer's normal render function. Returns false when the effect cannot be
 * drawn, so the caller can fall back to a plain render.
 */
export function renderTextFx(
  obj: TextLike,
  ctx: CanvasRenderingContext2D,
  fx: TextFxState,
  inner: (ctx: CanvasRenderingContext2D) => void,
): boolean {
  if (obj.isEditing || typeof document === 'undefined') return false;
  const t = ctx.getTransform();
  const M: Mat = [t.a, t.b, t.c, t.d, t.e, t.f];
  const O = obj.calcTransformMatrix();
  if (!O || O.length < 6) return false;
  const F = mul(M, [O[0], O[1], O[2], O[3], O[4], O[5]]);
  const Fi = invert(F);
  if (!Fi) return false;

  const layout = buildLayout(obj, fx);
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const regionBox = boundsOf(polygon(F, layout.region));
  if (!regionBox) return false;
  const dev = intersect(snapOut(regionBox), { x: 0, y: 0, w: cw, h: ch });
  if (!dev) return true; // fully off the canvas: nothing to draw
  const scratch = surface(scratchSurface, cw, ch);
  if (!scratch) return false;
  scratchSurface = scratch;

  // 1. The layer as it normally looks, into the scratch canvas.
  const s = scratch.ctx;
  const savedOp = obj.globalCompositeOperation;
  s.save();
  try {
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalAlpha = 1;
    s.globalCompositeOperation = 'source-over';
    s.clearRect(dev.x, dev.y, dev.w, dev.h);
    s.beginPath();
    s.rect(dev.x, dev.y, dev.w, dev.h);
    s.clip();
    s.setTransform(M[0], M[1], M[2], M[3], M[4], M[5]);
    // The layer's blend mode is applied once, when the slices are composited.
    obj.globalCompositeOperation = 'source-over';
    inner(s);
  } finally {
    obj.globalCompositeOperation = savedOp;
    s.restore();
  }

  // 2. The slices, onto the real canvas.
  const env: Env = {
    ctx,
    F,
    Fi,
    dev,
    src: scratch.el,
    base: ctx.globalAlpha,
    op: (savedOp as GlobalCompositeOperation | undefined) || 'source-over',
    k: Math.hypot(F[0], F[1]),
  };
  paintFrame(env, obj, fx, layout);
  return true;
}

/* ── Installing the render hook ─────────────────────────────────────── */
type RenderFn = (ctx: CanvasRenderingContext2D) => void;
type HookableText = TextLike & { type?: string; render: RenderFn; __spxTextFx?: TextFxState };

const hooked = new WeakSet<object>();

function isTextType(type: unknown): boolean {
  const t = String(type ?? '').toLowerCase().replace(/[-_\s]/g, '');
  return t === 'itext' || t === 'text' || t === 'textbox';
}

/**
 * Wraps a text layer's `render` so it paints the current text effect while one
 * is attached. It is installed after every other render hook, so the effect
 * sees the finished picture (3D depth, shadows, perspective and all). With no
 * effect attached the layer renders exactly as before.
 */
export function installTextFxRenderHook(object: object): void {
  const obj = object as HookableText;
  if (hooked.has(obj) || !isTextType(obj.type)) return;
  const inner = obj.render;
  if (typeof inner !== 'function') return;
  obj.render = function renderWithTextFx(this: HookableText, ctx: CanvasRenderingContext2D) {
    const fx = this.__spxTextFx;
    if (!fx) {
      inner.call(this, ctx);
      return;
    }
    let drawn = false;
    ctx.save();
    try {
      drawn = renderTextFx(this, ctx, fx, (target) => inner.call(this, target));
    } catch {
      drawn = false;
    } finally {
      ctx.restore();
    }
    // If the effect cannot be drawn, the layer shows normally instead of vanishing.
    if (!drawn) inner.call(this, ctx);
  };
  hooked.add(obj);
}
