import { FabricImage, PencilBrush, type Canvas } from 'fabric';
import {
  buildTipSprite,
  getBrushBlend,
  getBrushTip,
  mulberry32,
  symmetryMirrors,
  tipVariantCount,
  type BrushBlend,
  type BrushSymmetry,
  type BrushTip,
  type TipSprite,
} from './brushTips';

/**
 * Spiexel stamp brush.
 *
 * A dab-based freehand brush that supports six unified parameters:
 *   size, opacity, feather, flow, spacing and smoothing,
 * plus Photoshop-style tip controls: tip preset, angle, roundness, blend mode,
 * size / angle jitter, scatter, follow-stroke rotation and symmetry.
 *
 * While drawing, dabs are stamped incrementally into an off-screen buffer that
 * is blitted onto Fabric's top context once per animation frame (Fabric's
 * `requestRenderAll` never paints that layer in drawing mode). On pointer release the stroke is baked
 * into one cropped bitmap `FabricImage` and `path:created` is fired with it, so
 * the existing layer tagging and the debounced Undo/Redo commit run exactly
 * once per stroke (on release), the same as the old PencilBrush path.
 */

export type StampBrushPreset = 'standard' | 'glow' | 'airbrush';

export interface StampBrushOptions {
  preset: StampBrushPreset;
  color: string;
  /** 1–100 px */
  size: number;
  /** 0–100 % — whole-stroke opacity */
  opacity: number;
  /** 0–100 % — edge softness */
  feather: number;
  /** 1–100 % — per-dab paint buildup */
  flow: number;
  /** 1–100 % of the brush diameter between dabs */
  spacing: number;
  /** 0–100 % — pointer stabilization */
  smoothing: number;
  /** 0–100 % — neon bloom strength (Neon only) */
  neonIntensity: number;
  /** Tip shape preset (defaults to a hard round tip). */
  tip?: BrushTip;
  /** 0–360° tip rotation */
  angle?: number;
  /** 10–100 % tip squash (100 = circle) */
  roundness?: number;
  /** Blend of the finished stroke with the layers below it. */
  blend?: BrushBlend;
  /** 0–100 % random size reduction per dab */
  sizeJitter?: number;
  /** 0–100 % random rotation per dab */
  angleJitter?: number;
  /** 0–100 % random offset per dab */
  scatter?: number;
  /** Rotate the tip along the drawing direction */
  followStroke?: boolean;
  symmetry?: BrushSymmetry;
  /** Scene-space centre the symmetry axes pass through (the artboard centre). */
  getCenter?: () => { x: number; y: number };
}

interface Dab {
  x: number;
  y: number;
  /** Size multiplier from size jitter (0–1). */
  s: number;
  /** Tip rotation in radians, excluding the stroke direction. */
  r: number;
  /** Stroke direction in radians (used when following the stroke). */
  d: number;
  /** Texture variant index. */
  v: number;
}
interface Pt { x: number; y: number }

const MAX_BITMAP_SIDE = 4096;
const MAX_DABS = 60000;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Derived, mode-aware numbers shared by the live preview and the final bake. */
function derive(o: StampBrushOptions) {
  const size = clamp(o.size, 1, 100);
  const feather = clamp(o.feather, 0, 100) / 100;
  const flow = clamp(o.flow, 1, 100) / 100;
  const spacing = clamp(o.spacing, 1, 100) / 100;
  const glow = clamp(o.neonIntensity, 0, 100) / 100;

  let radius = size / 2;
  let softness = feather;
  let coverage = flow; // target single-pass alpha

  if (o.preset === 'glow') {
    radius = Math.max(1, size * 0.3); // thin, bright core; the bloom carries the width
  } else if (o.preset === 'airbrush') {
    radius = size * 0.75;
    softness = 0.55 + 0.45 * feather; // always soft, feather widens the falloff
    coverage = flow * 0.6; // lighter per pass, builds up as you overlap
  }

  const interval = Math.max(0.5, radius * 2 * spacing);
  // Dabs overlapping any point along the stroke centre line.
  const overlaps = Math.max(1, (radius * 2) / interval);
  // Alpha per dab so one pass yields `coverage`, and overlaps build toward 1.
  const dabAlpha = clamp(1 - Math.pow(1 - clamp(coverage, 0.001, 1), 1 / overlaps), 0.004, 1);

  const bloom = o.preset === 'glow' ? Math.max(2, size * (1 + 4 * glow)) : 0;
  return { radius, softness, interval, dabAlpha, bloom, opacity: clamp(o.opacity, 0, 100) / 100 };
}

/** Tip-related numbers, resolved with defaults. */
function deriveTip(o: StampBrushOptions) {
  const tip = getBrushTip(o.tip ?? 'hard-round');
  return {
    shape: tip.shape,
    angle: (((o.angle ?? 0) % 360) + 360) % 360 * (Math.PI / 180),
    roundness: clamp(o.roundness ?? 100, 10, 100) / 100,
    sizeJitter: clamp(o.sizeJitter ?? 0, 0, 100) / 100,
    angleJitter: clamp(o.angleJitter ?? 0, 0, 100) / 100,
    scatter: clamp(o.scatter ?? 0, 0, 100) / 100,
    follow: !!o.followStroke,
    mirrors: symmetryMirrors(o.symmetry ?? 'off'),
    blend: getBrushBlend(o.blend ?? 'normal'),
  };
}

/** Clears the live-preview blend that a stroke sets on Fabric's top canvas. */
export function resetBrushPreviewBlend(canvas: Canvas | null | undefined) {
  const top = canvas?.upperCanvasEl as HTMLCanvasElement | undefined;
  if (top) top.style.mixBlendMode = '';
  const wrapper = canvas?.wrapperEl as HTMLElement | undefined;
  if (wrapper) wrapper.style.isolation = '';
}

const boundCanvases = new WeakSet<Canvas>();

/**
 * Pointer capture and cancel handling for brush strokes. Bound once per canvas;
 * does nothing unless a StampBrush is the active drawing tool.
 */
function bindStrokePointer(canvas: Canvas) {
  const el = canvas.upperCanvasEl as HTMLCanvasElement | undefined;
  if (!el || boundCanvases.has(canvas)) return;
  boundCanvases.add(canvas);
  const activeBrush = () =>
    canvas.isDrawingMode && canvas.freeDrawingBrush instanceof StampBrush ? canvas.freeDrawingBrush : null;
  el.addEventListener('pointerdown', (e) => {
    if (!activeBrush() || !e.isPrimary || e.button !== 0) return;
    try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  });
  el.addEventListener('pointercancel', (e) => {
    if (e.isPrimary) activeBrush()?.abortStroke();
  });
}

interface SpriteSet {
  sprites: TipSprite[];
  /** Scene units per sprite pixel. */
  unit: number;
}

function buildSpriteSet(o: StampBrushOptions, radius: number, softness: number, pxPerUnit: number): SpriteSet {
  const t = deriveTip(o);
  const wanted = radius * 2 * pxPerUnit;
  const sprites: TipSprite[] = [];
  for (let v = 0; v < tipVariantCount(t.shape); v++) {
    sprites.push(buildTipSprite({
      shape: t.shape, color: o.color, diameter: wanted, softness, roundness: t.roundness, variant: v,
    }));
  }
  // `diameter` may have been capped; dabs are scaled up from the capped bitmap.
  return { sprites, unit: (radius * 2) / sprites[0].diameter };
}

/** Draws one dab (and, via `mirror`, its reflection) in scene units. */
function drawDab(
  ctx: CanvasRenderingContext2D,
  set: SpriteSet,
  dab: Dab,
  mirror: readonly [0 | 1, 0 | 1],
  center: Pt,
  follow: boolean,
  baseAngle: number,
) {
  const sprite = set.sprites[dab.v % set.sprites.length];
  const half = (sprite.side * set.unit * dab.s) / 2;
  ctx.save();
  if (mirror[0]) { ctx.translate(2 * center.x, 0); ctx.scale(-1, 1); }
  if (mirror[1]) { ctx.translate(0, 2 * center.y); ctx.scale(1, -1); }
  ctx.translate(dab.x, dab.y);
  ctx.rotate(baseAngle + dab.r + (follow ? dab.d : 0));
  ctx.drawImage(sprite.canvas, -half, -half, half * 2, half * 2);
  ctx.restore();
}

const lerpAngle = (a: number, b: number, t: number) => {
  const diff = ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
};

export class StampBrush extends PencilBrush {
  private sbOpts: StampBrushOptions;
  private sbDabs: Dab[] = [];
  private sbPainted = 0;
  private sbRaw: Pt | null = null;
  private sbFiltered: Pt | null = null;
  private sbLastPoint: Pt | null = null;
  private sbLastMid: Pt | null = null;
  private sbToNext = 0;
  private sbDrawing = false;
  private sbBuffer: HTMLCanvasElement | null = null;
  private sbBufferCtx: CanvasRenderingContext2D | null = null;
  private sbLive: SpriteSet | null = null;
  private sbRand: () => number = Math.random;
  private sbDir = 0;
  private sbHasDir = false;
  private sbFirstCount = 0;
  private sbCenter: Pt = { x: 0, y: 0 };
  private sbFrame: number | null = null;
  /** Painted area of the preview buffer, in device pixels. */
  private sbBox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  constructor(canvas: Canvas, options: StampBrushOptions) {
    super(canvas);
    this.sbOpts = options;
    this.color = options.color;
    this.width = options.size;
    bindStrokePointer(canvas);
  }

  /* ───────── pointer handling ───────── */

  onMouseDown(pointer: Pt, _ev?: unknown): void {
    const canvas = this.canvas;
    if (!canvas) return;
    (canvas.upperCanvasEl as HTMLCanvasElement).style.touchAction = 'none';
    this.sbReset();
    this.sbDrawing = true;
    this.sbRand = mulberry32((Math.random() * 0xffffffff) >>> 0);
    this.sbCenter = this.sbOpts.getCenter?.() ?? {
      x: (canvas.getWidth() / (canvas.getZoom?.() ?? 1)) / 2,
      y: (canvas.getHeight() / (canvas.getZoom?.() ?? 1)) / 2,
    };
    this.sbPrepareBuffer();
    this.sbApplyPreviewBlend();
    const p = { x: pointer.x, y: pointer.y };
    this.sbRaw = p;
    this.sbFiltered = p;
    this.sbLastPoint = p;
    this.sbLastMid = p;
    const { interval } = derive(this.sbOpts);
    this.sbAddDab(p.x, p.y);
    this.sbFirstCount = this.sbDabs.length;
    this.sbToNext = interval;
    // A tip that follows the stroke has no direction yet: wait for the first
    // segment so the opening dab is not painted at the wrong angle.
    if (!deriveTip(this.sbOpts).follow) this.sbPaintNewDabs();
    this.sbRefresh();
  }

  onMouseMove(pointer: Pt, _ev?: unknown): void {
    if (!this.sbDrawing || !this.sbFiltered || !this.sbLastPoint || !this.sbLastMid) return;
    const raw = { x: pointer.x, y: pointer.y };
    this.sbRaw = raw;

    // Stabilizer: the brush follows the pointer with a lag proportional to
    // smoothing, which irons out hand jitter on curves and lettering.
    const follow = 1 - clamp(this.sbOpts.smoothing, 0, 100) / 100 * 0.92;
    const f = this.sbFiltered;
    const next = { x: f.x + (raw.x - f.x) * follow, y: f.y + (raw.y - f.y) * follow };
    if (Math.hypot(next.x - f.x, next.y - f.y) < 0.05) return;
    this.sbFiltered = next;

    // Quadratic midpoint smoothing keeps curves round even at low smoothing.
    const mid = { x: (this.sbLastPoint.x + next.x) / 2, y: (this.sbLastPoint.y + next.y) / 2 };
    this.sbWalkCurve(this.sbLastMid, this.sbLastPoint, mid);
    this.sbLastMid = mid;
    this.sbLastPoint = next;

    this.sbPaintNewDabs();
    this.sbRefresh();
  }

  onMouseUp(_ev?: unknown): boolean {
    if (!this.sbDrawing) return false;
    this.sbDrawing = false;
    if (this.sbLastMid && this.sbLastPoint) {
      this.sbWalkLine(this.sbLastMid, this.sbLastPoint);
      // Let the stroke catch up with the real pointer so it ends where the finger lifted.
      if (this.sbRaw) this.sbWalkLine(this.sbLastPoint, this.sbRaw);
    }
    this.sbPaintNewDabs();
    // Show the finished tail now; it stays up until the layer replaces it.
    this.sbCancelFrame();
    this.sbPaintOverlay();
    this.sbFinalize();
    return false;
  }

  /** Drops an interrupted stroke (pointer cancelled by the system). */
  abortStroke() {
    this.sbCancelFrame();
    this.sbReset();
    this.sbDrawing = false;
    this.sbClearOverlay();
  }

  /* Fabric calls this on every top-layer render while drawing. */
  _render(ctx: CanvasRenderingContext2D = (this.canvas as Canvas).contextTop): void {
    if (!this.sbBuffer || !ctx) return;
    const { opacity, bloom } = derive(this.sbOpts);
    const zoom = this.canvas?.getZoom?.() ?? 1;
    const r = this.canvas?.getRetinaScaling?.() ?? 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = opacity;
    if (bloom > 0) {
      ctx.shadowColor = this.sbOpts.color;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.shadowBlur = bloom * 0.5 * zoom * r;
    }
    // Blit only the painted area: a full-surface shadow blur is too slow on phones.
    const sx = Math.max(0, Math.floor(this.sbBox.x0));
    const sy = Math.max(0, Math.floor(this.sbBox.y0));
    const sw = Math.min(this.sbBuffer.width, Math.ceil(this.sbBox.x1)) - sx;
    const sh = Math.min(this.sbBuffer.height, Math.ceil(this.sbBox.y1)) - sy;
    if (sw > 0 && sh > 0) {
      const blit = () => ctx.drawImage(this.sbBuffer!, sx, sy, sw, sh, sx, sy, sw, sh);
      if (bloom > 0) {
        blit();
        ctx.shadowBlur = bloom * zoom * r;
      }
      blit();
    }
    ctx.restore();
    this.sbDrawSymmetryGuides(ctx);
  }

  /** Dashed centerlines shown only while a symmetry stroke is being drawn. */
  private sbDrawSymmetryGuides(ctx: CanvasRenderingContext2D) {
    const canvas = this.canvas;
    const mirrors = deriveTip(this.sbOpts).mirrors;
    if (!canvas || mirrors.length < 2) return;
    const vpt = canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const r = canvas.getRetinaScaling?.() ?? 1;
    const flipX = mirrors.some((m) => m[0] === 1);
    const flipY = mirrors.some((m) => m[1] === 1);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(0,245,255,0.45)';
    ctx.lineWidth = r;
    ctx.setLineDash([6 * r, 6 * r]);
    ctx.beginPath();
    if (flipX) {
      const x = (this.sbCenter.x * vpt[0] + vpt[4]) * r;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ctx.canvas.height);
    }
    if (flipY) {
      const y = (this.sbCenter.y * vpt[3] + vpt[5]) * r;
      ctx.moveTo(0, y);
      ctx.lineTo(ctx.canvas.width, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ───────── dab generation ───────── */

  private sbReset() {
    this.sbDabs = [];
    this.sbPainted = 0;
    this.sbRaw = null;
    this.sbFiltered = null;
    this.sbLastPoint = null;
    this.sbLastMid = null;
    this.sbToNext = 0;
    this.sbBuffer = null;
    this.sbBufferCtx = null;
    this.sbLive = null;
    this.sbDir = 0;
    this.sbHasDir = false;
    this.sbFirstCount = 0;
    this.sbBox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  }

  /** Adds the dab(s) for one stamp position, applying scatter and jitter. */
  private sbAddDab(x: number, y: number) {
    const t = deriveTip(this.sbOpts);
    const { radius } = derive(this.sbOpts);
    const rnd = this.sbRand;
    const variants = tipVariantCount(t.shape);
    // Scatter lays a few dabs per step so the stroke keeps its density.
    const count = t.scatter > 0 ? 1 + Math.round(t.scatter * 2) : 1;
    for (let k = 0; k < count; k++) {
      if (this.sbDabs.length >= MAX_DABS) return;
      let px = x;
      let py = y;
      if (t.scatter > 0) {
        const reach = t.scatter * radius * 2;
        px += (rnd() * 2 - 1) * reach;
        py += (rnd() * 2 - 1) * reach;
      }
      this.sbDabs.push({
        x: px,
        y: py,
        s: t.sizeJitter > 0 ? clamp(1 - t.sizeJitter * rnd(), 0.05, 1) : 1,
        r: t.angleJitter > 0 ? (rnd() * 2 - 1) * Math.PI * t.angleJitter : 0,
        d: this.sbDir,
        v: variants > 1 ? Math.floor(rnd() * variants) : 0,
      });
    }
  }

  private sbWalkLine(a: Pt, b: Pt) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) return;
    const { interval } = derive(this.sbOpts);

    // Smoothed stroke direction for the follow-stroke tip.
    const seg = Math.atan2(b.y - a.y, b.x - a.x);
    if (!this.sbHasDir) {
      this.sbDir = seg;
      this.sbHasDir = true;
      for (let i = 0; i < this.sbFirstCount && i < this.sbDabs.length; i++) this.sbDabs[i].d = seg;
    } else {
      this.sbDir = lerpAngle(this.sbDir, seg, 0.35);
    }

    let t = this.sbToNext;
    while (t <= len && this.sbDabs.length < MAX_DABS) {
      const k = t / len;
      this.sbAddDab(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
      t += interval;
    }
    this.sbToNext = t - len;
  }

  private sbWalkCurve(from: Pt, control: Pt, to: Pt) {
    const approx = Math.hypot(control.x - from.x, control.y - from.y) + Math.hypot(to.x - control.x, to.y - control.y);
    const steps = clamp(Math.ceil(approx / 2), 1, 64);
    let prev = from;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const pt = {
        x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
        y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
      };
      this.sbWalkLine(prev, pt);
      prev = pt;
    }
  }

  /* ───────── live preview ───────── */

  private sbPrepareBuffer() {
    const canvas = this.canvas;
    if (!canvas) return;
    const top = canvas.upperCanvasEl as HTMLCanvasElement;
    const buf = document.createElement('canvas');
    buf.width = top.width;
    buf.height = top.height;
    this.sbBuffer = buf;
    this.sbBufferCtx = buf.getContext('2d');
    const zoom = canvas.getZoom?.() ?? 1;
    const r = canvas.getRetinaScaling?.() ?? 1;
    const d = derive(this.sbOpts);
    this.sbLive = buildSpriteSet(this.sbOpts, d.radius, d.softness, zoom * r);
  }

  /**
   * The top canvas is a separate element, so the stroke is blended with the
   * artwork underneath it using CSS while drawing. The baked layer then uses
   * the matching canvas composite operation.
   */
  private sbApplyPreviewBlend() {
    const canvas = this.canvas;
    if (!canvas) return;
    const blend = deriveTip(this.sbOpts).blend;
    // Neon layers are committed with `screen` unless a blend mode was chosen.
    const css = blend.composite !== 'source-over' ? blend.css : this.sbOpts.preset === 'glow' ? 'screen' : '';
    if (!css) {
      resetBrushPreviewBlend(canvas);
      return;
    }
    (canvas.upperCanvasEl as HTMLCanvasElement).style.mixBlendMode = css;
    (canvas.wrapperEl as HTMLElement).style.isolation = 'isolate';
  }

  private sbPaintNewDabs() {
    const canvas = this.canvas;
    const ctx = this.sbBufferCtx;
    const set = this.sbLive;
    if (!canvas || !ctx || !set) return;
    const vpt = canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const r = canvas.getRetinaScaling?.() ?? 1;
    const d = derive(this.sbOpts);
    const t = deriveTip(this.sbOpts);
    ctx.save();
    ctx.setTransform(vpt[0] * r, vpt[1] * r, vpt[2] * r, vpt[3] * r, vpt[4] * r, vpt[5] * r);
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = d.dabAlpha;
    // Half-diagonal of the largest sprite, so rotated dabs stay inside the box.
    const reach = Math.max(...set.sprites.map((sp) => sp.side)) * set.unit * 0.75;
    const box = this.sbBox;
    for (; this.sbPainted < this.sbDabs.length; this.sbPainted++) {
      const dab = this.sbDabs[this.sbPainted];
      for (const mirror of t.mirrors) {
        drawDab(ctx, set, dab, mirror, this.sbCenter, t.follow, t.angle);
        const x = ((mirror[0] ? 2 * this.sbCenter.x - dab.x : dab.x) * vpt[0] + vpt[4]) * r;
        const y = ((mirror[1] ? 2 * this.sbCenter.y - dab.y : dab.y) * vpt[3] + vpt[5]) * r;
        const hx = reach * vpt[0] * r;
        const hy = reach * vpt[3] * r;
        box.x0 = Math.min(box.x0, x - hx);
        box.y0 = Math.min(box.y0, y - hy);
        box.x1 = Math.max(box.x1, x + hx);
        box.y1 = Math.max(box.y1, y + hy);
      }
    }
    ctx.restore();
  }

  /** Schedules one preview paint for the next frame, however many moves arrive. */
  private sbRefresh() {
    if (this.sbFrame !== null) return;
    this.sbFrame = requestAnimationFrame(() => {
      this.sbFrame = null;
      // Fabric's flag is cleared when the app interrupts a gesture (app paused, etc.).
      const live = (this.canvas as unknown as { _isCurrentlyDrawing?: boolean })._isCurrentlyDrawing;
      if (this.sbDrawing && live) this.sbPaintOverlay();
    });
  }

  private sbCancelFrame() {
    if (this.sbFrame !== null) cancelAnimationFrame(this.sbFrame);
    this.sbFrame = null;
  }

  /** Repaints only the top canvas; artwork layers are not re-rendered. */
  private sbPaintOverlay() {
    const canvas = this.canvas;
    const ctx = canvas?.contextTop;
    if (!canvas || !ctx) return;
    canvas.clearContext(ctx);
    this._render(ctx);
    canvas.contextTopDirty = true;
  }

  /** Removes the preview, unless a newer stroke now owns the top canvas. */
  private sbClearOverlay() {
    const canvas = this.canvas;
    if (!canvas?.getElement()) return;
    const current = canvas.freeDrawingBrush;
    if (current instanceof StampBrush && current.sbDrawing) return;
    resetBrushPreviewBlend(canvas);
    if (canvas.contextTop) canvas.clearContext(canvas.contextTop);
  }

  /* ───────── bake into one bitmap layer ───────── */

  private sbFinalize() {
    const canvas = this.canvas;
    const dabs = this.sbDabs;
    const opts = this.sbOpts;
    const d = derive(opts);
    const t = deriveTip(opts);
    this.sbBuffer = null;
    this.sbBufferCtx = null;
    this.sbLive = null;
    if (!canvas || !dabs.length || d.opacity <= 0) {
      this.sbClearOverlay();
      return;
    }

    // Bounds include every mirrored copy so a symmetric stroke is one bitmap.
    const c = this.sbCenter;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of dabs) {
      for (const [fx, fy] of t.mirrors) {
        const x = fx ? 2 * c.x - p.x : p.x;
        const y = fy ? 2 * c.y - p.y : p.y;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const pad = Math.ceil(d.radius + d.bloom * 1.6 + 2);
    const left = Math.floor(minX - pad);
    const top = Math.floor(minY - pad);
    const w = Math.ceil(maxX + pad) - left;
    const h = Math.ceil(maxY + pad) - top;

    // Bake at up to 2x design resolution so exports stay sharp.
    const q = clamp(Math.min(2, MAX_BITMAP_SIDE / Math.max(w, h)), 0.1, 2);
    const layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.ceil(w * q));
    layer.height = Math.max(1, Math.ceil(h * q));
    const lctx = layer.getContext('2d');
    if (!lctx) { this.sbClearOverlay(); return; }

    const set = buildSpriteSet(opts, d.radius, d.softness, q);
    lctx.setTransform(q, 0, 0, q, -left * q, -top * q);
    lctx.imageSmoothingQuality = 'high';
    lctx.globalAlpha = d.dabAlpha;
    for (const dab of dabs) {
      for (const mirror of t.mirrors) drawDab(lctx, set, dab, mirror, c, t.follow, t.angle);
    }

    // Opacity (and the neon bloom) are baked in once, over the whole stroke.
    const out = document.createElement('canvas');
    out.width = layer.width;
    out.height = layer.height;
    const octx = out.getContext('2d');
    if (!octx) { this.sbClearOverlay(); return; }
    octx.globalAlpha = d.opacity;
    if (d.bloom > 0) {
      octx.shadowColor = opts.color;
      octx.shadowOffsetX = 0;
      octx.shadowOffsetY = 0;
      octx.shadowBlur = d.bloom * 0.5 * q;
      octx.drawImage(layer, 0, 0);
      octx.shadowBlur = d.bloom * q;
    }
    octx.drawImage(layer, 0, 0);

    const dataUrl = out.toDataURL('image/png');
    FabricImage.fromURL(dataUrl)
      .then((img) => {
        if (!canvas.getElement()) return;
        img.set({ left, top, originX: 'left', originY: 'top', scaleX: 1 / q, scaleY: 1 / q });
        // The blend is stored on the layer itself, so it survives save / reload.
        if (t.blend.composite !== 'source-over') img.set({ globalCompositeOperation: t.blend.composite });
        canvas.add(img);
        img.setCoords();
        // Same event the PencilBrush fired: layer tagging + one Undo/Redo commit.
        canvas.fire('path:created', { path: img } as never);
        // Paint the layer before removing the preview, so the stroke never blinks.
        canvas.renderAll();
        this.sbClearOverlay();
      })
      .catch((error) => {
        console.error('[brush] Unable to commit stroke', error);
        this.sbClearOverlay();
      });
  }
}
