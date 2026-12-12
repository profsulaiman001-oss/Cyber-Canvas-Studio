import { FabricImage, PencilBrush, type Canvas } from 'fabric';

/**
 * Spiexel stamp brush.
 *
 * A dab-based freehand brush that supports six unified parameters:
 *   size, opacity, feather, flow, spacing and smoothing.
 *
 * While drawing, dabs are stamped incrementally into an off-screen buffer that
 * is blitted onto Fabric's top context. On pointer release the stroke is baked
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
}

interface Dab { x: number; y: number }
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

/** Round dab sprite: crisp at softness 0, smooth radial falloff above. */
function buildSprite(color: string, diameterPx: number, softness: number): HTMLCanvasElement {
  const side = Math.max(2, Math.ceil(diameterPx) + 2);
  const sprite = document.createElement('canvas');
  sprite.width = side;
  sprite.height = side;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const c = side / 2;
  const r = Math.max(0.5, diameterPx / 2);

  if (softness <= 0.001) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
    return sprite;
  }

  const hardness = clamp(1 - softness, 0, 0.98);
  const g = ctx.createRadialGradient(c, c, 0, c, c, r);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(hardness, 'rgba(0,0,0,1)');
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const eased = 1 - t * t * (3 - 2 * t); // smoothstep falloff
    g.addColorStop(hardness + (1 - hardness) * t, `rgba(0,0,0,${eased.toFixed(3)})`);
  }
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, side, side);
  return sprite;
}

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
  private sbLiveSprite: HTMLCanvasElement | null = null;

  constructor(canvas: Canvas, options: StampBrushOptions) {
    super(canvas);
    this.sbOpts = options;
    this.color = options.color;
    this.width = options.size;
  }

  /* ───────── pointer handling ───────── */

  onMouseDown(pointer: Pt, _ev?: unknown): void {
    const canvas = this.canvas;
    if (!canvas) return;
    this.sbReset();
    this.sbDrawing = true;
    this.sbPrepareBuffer();
    const p = { x: pointer.x, y: pointer.y };
    this.sbRaw = p;
    this.sbFiltered = p;
    this.sbLastPoint = p;
    this.sbLastMid = p;
    const { interval } = derive(this.sbOpts);
    this.sbDabs.push({ x: p.x, y: p.y });
    this.sbToNext = interval;
    this.sbPaintNewDabs();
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
    this.sbFinalize();
    return false;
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
      ctx.drawImage(this.sbBuffer, 0, 0);
      ctx.shadowBlur = bloom * zoom * r;
    }
    ctx.drawImage(this.sbBuffer, 0, 0);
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
    this.sbLiveSprite = null;
  }

  private sbWalkLine(a: Pt, b: Pt) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) return;
    const { interval } = derive(this.sbOpts);
    let t = this.sbToNext;
    while (t <= len && this.sbDabs.length < MAX_DABS) {
      const k = t / len;
      this.sbDabs.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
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
    this.sbLiveSprite = buildSprite(this.sbOpts.color, d.radius * 2 * zoom * r, d.softness);
  }

  private sbPaintNewDabs() {
    const canvas = this.canvas;
    const ctx = this.sbBufferCtx;
    const sprite = this.sbLiveSprite;
    if (!canvas || !ctx || !sprite) return;
    const vpt = canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const r = canvas.getRetinaScaling?.() ?? 1;
    const d = derive(this.sbOpts);
    ctx.save();
    ctx.setTransform(vpt[0] * r, vpt[1] * r, vpt[2] * r, vpt[3] * r, vpt[4] * r, vpt[5] * r);
    ctx.globalAlpha = d.dabAlpha;
    const half = d.radius + 1 / Math.max(0.0001, (vpt[0] * r));
    for (; this.sbPainted < this.sbDabs.length; this.sbPainted++) {
      const dab = this.sbDabs[this.sbPainted];
      ctx.drawImage(sprite, dab.x - half, dab.y - half, half * 2, half * 2);
    }
    ctx.restore();
  }

  private sbRefresh() {
    const canvas = this.canvas;
    if (!canvas) return;
    canvas.contextTopDirty = true;
    canvas.requestRenderAll();
  }

  /* ───────── bake into one bitmap layer ───────── */

  private sbFinalize() {
    const canvas = this.canvas;
    const dabs = this.sbDabs;
    const opts = this.sbOpts;
    const d = derive(opts);
    this.sbBuffer = null;
    this.sbBufferCtx = null;
    this.sbLiveSprite = null;
    if (!canvas || !dabs.length || d.opacity <= 0) {
      canvas?.requestRenderAll();
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of dabs) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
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
    if (!lctx) return;

    const sprite = buildSprite(opts.color, d.radius * 2 * q, d.softness);
    lctx.globalAlpha = d.dabAlpha;
    const half = d.radius * q + 1;
    for (const dab of dabs) {
      lctx.drawImage(sprite, (dab.x - left) * q - half, (dab.y - top) * q - half, half * 2, half * 2);
    }

    // Opacity (and the neon bloom) are baked in once, over the whole stroke.
    const out = document.createElement('canvas');
    out.width = layer.width;
    out.height = layer.height;
    const octx = out.getContext('2d');
    if (!octx) return;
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
        canvas.add(img);
        img.setCoords();
        canvas.contextTopDirty = true;
        canvas.requestRenderAll();
        // Same event the PencilBrush fired: layer tagging + one Undo/Redo commit.
        canvas.fire('path:created', { path: img } as never);
      })
      .catch((error) => {
        console.error('[brush] Unable to commit stroke', error);
        canvas.requestRenderAll();
      });
  }
}
