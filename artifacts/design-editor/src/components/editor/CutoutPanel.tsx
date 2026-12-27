import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { FabricImage, util, Point, type FabricObject } from 'fabric';
import {
  ArrowLeftRight, ChevronDown, ChevronUp, Circle, Compass, Contrast, Eye, Feather, Hexagon, Layers, Move, MoveDiagonal, Pencil,
  RotateCcw, Scissors, Slash, SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import { install3DRenderHooks, type useFabricCanvas } from '@/hooks/useFabricCanvas';
import { bakeAbsoluteClip, carryLayerState } from '@/lib/sliceLayerState';

type XY = [number, number];
type Node = { p: XY; i: XY; o: XY };
type Mode = 'in' | 'out' | 'split';

const K = 0.5523;
const n = (px: number, py: number, ix = 0, iy = 0, ox = 0, oy = 0): Node =>
  ({ p: [px, py], i: [px + ix, py + iy], o: [px + ox, py + oy] });
/* Presets are in 0..1 object space. */
const PRESETS: Record<string, () => Node[]> = {
  Arch: () => [n(.15, .85, .1, 0, 0, -.2), n(.5, .15, -.25, 0, .25, 0), n(.85, .85, 0, -.2, -.1, 0)],
  Wave: () => [n(0, .5, 0, 0, .2, -.25), n(.5, .5, -.2, .25, .2, -.25), n(1, .5, -.2, .25), n(1, 1), n(0, 1)],
  'Circle / Oval': () => [n(.5, .1, -.4 * K, 0, .4 * K, 0), n(.9, .5, 0, -.4 * K, 0, .4 * K),
    n(.5, .9, .4 * K, 0, -.4 * K, 0), n(.1, .5, 0, .4 * K, 0, -.4 * K)],
  'Diagonal Curve': () => [n(0, 0), n(1, 0, 0, 0, -.1, .45), n(0, 1, .45, -.1)],
};

/* Drawn cutting tools. Their geometry lives in 0..1 object space like the presets, but as
   plain point lists (no Bézier handles). They share the exact same feather / mask / split engine. */
type Kind = 'bezier' | 'freehand' | 'knife' | 'polygon';
const DRAW_TOOLS: Record<string, { kind: Exclude<Kind, 'bezier'>; icon: LucideIcon; title: string; hint: string }> = {
  Freehand: {
    kind: 'freehand', icon: Pencil, title: 'Freehand (lasso cut)',
    hint: 'Drag on the canvas to draw a loop around the area. Draw again to replace it.',
  },
  Knife: {
    kind: 'knife', icon: Slash, title: 'Knife (straight line cut)',
    hint: 'Drag a straight line across the object. Drag either end point to adjust it.',
  },
  Polygon: {
    kind: 'polygon', icon: Hexagon, title: 'Polygon (point-to-point cut)',
    hint: 'Click or tap to place points. Click the first point or double-click to close the shape. Drag points to adjust.',
  },
};
type Region = { kind: 'bezier'; nodes: Node[] } | { kind: 'poly'; pts: XY[] };

/* Live slice parameters + the dropdown / slider metadata that drives the quick-strip. */
type Vals = {
  feather: number; curve: number; angle: number; position: number; gap: number;
  size: number; hardness: number; opacity: number; softness: number; tolerance: number;
};
type Param = keyof Vals;
const SLICE_DEFAULTS = { feather: 0, curve: 100, angle: 0, position: 0, gap: 8 };
const DEFAULTS: Vals = { ...SLICE_DEFAULTS, size: 40, hardness: 80, opacity: 100, softness: 0, tolerance: 100 };
const PARAMS: Record<Param, { label: string; min: number; max: number; unit: string; icon: LucideIcon }> = {
  feather: { label: 'Feather', min: 0, max: 40, unit: 'px', icon: Feather },
  curve: { label: 'Curve Amount', min: 0, max: 200, unit: '%', icon: MoveDiagonal },
  angle: { label: 'Slice Angle', min: -180, max: 180, unit: '°', icon: Compass },
  position: { label: 'Slice Position', min: -50, max: 50, unit: '%', icon: Move },
  gap: { label: 'Split Offset', min: 0, max: 60, unit: 'px', icon: Layers },
  size: { label: 'Brush Size', min: 4, max: 150, unit: 'px', icon: Circle },
  hardness: { label: 'Hardness', min: 0, max: 100, unit: '%', icon: Contrast },
  opacity: { label: 'Opacity', min: 1, max: 100, unit: '%', icon: Eye },
  softness: { label: 'Softness / Feather', min: 0, max: 40, unit: 'px', icon: Feather },
  tolerance: { label: 'Tolerance', min: 1, max: 100, unit: '%', icon: SlidersHorizontal },
};
const SLICE_PARAMS: Param[] = ['feather', 'curve', 'angle', 'position', 'gap'];
/* Curve Amount only reshapes Bézier handles; Slice Angle / Position only make sense for the knife line. */
const KIND_PARAMS: Record<Kind, Param[]> = {
  bezier: SLICE_PARAMS,
  knife: ['feather', 'angle', 'position', 'gap'],
  freehand: ['feather', 'gap'],
  polygon: ['feather', 'gap'],
};
const ERASER_PARAMS: Param[] = ['size', 'hardness', 'tolerance', 'softness', 'opacity'];
const MODES: { id: Mode; label: string }[] = [{ id: 'in', label: 'Mask In' }, { id: 'out', label: 'Mask Out' }, { id: 'split', label: 'Split' }];

/* The user edits `base` (handles are dragged in the *displayed* space); angle / position /
   curve amount are applied on top of it, so the sliders stay live and fully reversible. */
type Xf = { a: number; s: number; ox: number; oy: number; W: number; H: number };
const xf = (v: Vals, W: number, H: number): Xf => {
  const a = (v.angle * Math.PI) / 180, o = v.position / 100;
  return { a, s: v.curve / 100, ox: -Math.sin(a) * o * W, oy: Math.cos(a) * o * H, W, H };
};
const rot = (x: number, y: number, a: number): XY => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const fwdP = (p: XY, t: Xf): XY => {
  const [rx, ry] = rot(p[0] * t.W - t.W / 2, p[1] * t.H - t.H / 2, t.a);
  return [(rx + t.W / 2 + t.ox) / t.W, (ry + t.H / 2 + t.oy) / t.H];
};
const invP = (q: XY, t: Xf): XY => {
  const [x, y] = rot(q[0] - t.W / 2 - t.ox, q[1] - t.H / 2 - t.oy, -t.a);
  return [(x + t.W / 2) / t.W, (y + t.H / 2) / t.H];
};
const fwdH = (a: Node, h: XY, t: Xf): XY => {
  const pp = fwdP(a.p, t);
  const [dx, dy] = rot((h[0] - a.p[0]) * t.W, (h[1] - a.p[1]) * t.H, t.a);
  return [pp[0] + (dx * t.s) / t.W, pp[1] + (dy * t.s) / t.H];
};
const effective = (base: Node[], t: Xf): Node[] =>
  base.map((a) => ({ p: fwdP(a.p, t), i: fwdH(a, a.i, t), o: fwdH(a, a.o, t) }));

const make = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function trace(c: CanvasRenderingContext2D, nodes: Node[], w: number, h: number) {
  c.beginPath();
  c.moveTo(nodes[0].p[0] * w, nodes[0].p[1] * h);
  nodes.forEach((a, k) => {
    const b = nodes[(k + 1) % nodes.length];
    c.bezierCurveTo(a.o[0] * w, a.o[1] * h, b.i[0] * w, b.i[1] * h, b.p[0] * w, b.p[1] * h);
  });
  c.closePath();
}

/* Sharp straight-edged closed path through `pts` (0..1 object space). */
function tracePoly(c: CanvasRenderingContext2D, pts: XY[], w: number, h: number) {
  c.beginPath();
  c.moveTo(pts[0][0] * w, pts[0][1] * h);
  for (let k = 1; k < pts.length; k++) c.lineTo(pts[k][0] * w, pts[k][1] * h);
  c.closePath();
}

const traceRegion = (c: CanvasRenderingContext2D, r: Region, w: number, h: number) =>
  r.kind === 'bezier' ? trace(c, r.nodes, w, h) : tracePoly(c, r.pts, w, h);

/* Shoelace area in 0..1 object space; used to discard accidental taps / tiny scribbles. */
function area(pts: XY[]) {
  let s = 0;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/* A knife line splits the plane in two; the "first" side is a huge polygon on one side of it. */
function halfPlane(a: XY, b: XY, W: number, H: number): XY[] | null {
  const dx = (b[0] - a[0]) * W, dy = (b[1] - a[1]) * H, len = Math.hypot(dx, dy);
  if (len < 4) return null;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux, L = (W + H) * 4;
  const px = (x: number, y: number): XY => [x / W, y / H];
  const ax = a[0] * W, ay = a[1] * H, bx = b[0] * W, by = b[1] * H;
  return [
    px(ax - ux * L, ay - uy * L), px(bx + ux * L, by + uy * L),
    px(bx + ux * L + nx * L, by + uy * L + ny * L), px(ax - ux * L + nx * L, ay - uy * L + ny * L),
  ];
}

/* keepInside=false removes the inside of the region. A missing region leaves the image untouched. */
function cut(src: HTMLCanvasElement, region: Region | null, feather: number, keepInside: boolean) {
  const out = make(src.width, src.height), o = out.getContext('2d')!;
  o.drawImage(src, 0, 0);
  if (!region) return out;
  const mask = make(src.width, src.height), m = mask.getContext('2d')!;
  m.filter = `blur(${feather}px)`;
  traceRegion(m, region, src.width, src.height);
  m.fill();
  o.globalCompositeOperation = keepInside ? 'destination-in' : 'destination-out';
  o.drawImage(mask, 0, 0);
  return out;
}

/* Crop to visible pixels so split halves get tight selection boxes. */
function trim(c: HTMLCanvasElement) {
  const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  let l = c.width, t = c.height, r = -1, b = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (data[(y * c.width + x) * 4 + 3] > 2) {
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
  }
  if (r < 0) return null;
  const out = make(r - l + 1, b - t + 1);
  out.getContext('2d')!.drawImage(c, -l, -t);
  return { canvas: out, dx: l + out.width / 2 - c.width / 2, dy: t + out.height / 2 - c.height / 2 };
}

export function CutoutPanel({ controller }: { controller: ReturnType<typeof useFabricCanvas> }) {
  const { state, dispatch } = useEditor();
  const { docked: desktop } = useDock();
  const tool = state.activePanel === 'slice' || state.activePanel === 'eraser' ? state.activePanel : null;
  const selected = state.selectedObjectIds.join();
  const [mode, setMode] = useState<Mode>('split');
  const [v, setV] = useState<Vals>(DEFAULTS);
  const [restore, setRestore] = useState(false);
  const [param, setParam] = useState<Param>('feather');
  const [preset, setPreset] = useState('Knife');
  const [expandedLocal, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const [round, setRound] = useState(0);
  const [erased, setErased] = useState(false);
  const [invert, setInvert] = useState(false);
  const [hasShape, setHasShape] = useState(true); // false while a drawn cut tool has nothing valid to apply yet
  const live = useRef({ mode, v, restore, invert });
  live.current = { mode, v, restore, invert };
  // Desktop only: the eraser's quick controls render into the top properties
  // bar, so they share this component's state instead of duplicating it.
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setTopSlot(desktop && tool === 'eraser' ? document.getElementById('desktop-eraser-options') : null);
  }, [desktop, tool]);
  const api = useRef<{ preset(k: string): void; reset(): void; apply(): void; draw(): void } | null>(null);
  // Docked panels are permanent inspectors: the studio drawer is always open (same as 3D).
  const expanded = expandedLocal || desktop;
  const drawTool = DRAW_TOOLS[preset];
  const shapeKind: Kind = drawTool?.kind ?? 'bezier';
  const params = tool === 'eraser' ? ERASER_PARAMS : KIND_PARAMS[shapeKind];
  const activeParam: Param = params.includes(param) ? param : params[0];

  /* Fresh session every time the tool opens: collapsed strip, default values, Knife (no cut drawn yet). */
  useEffect(() => {
    setExpanded(false);
    if (tool === 'slice') { setV((cur) => ({ ...cur, ...SLICE_DEFAULTS })); setMode('split'); setPreset('Knife'); setParam('feather'); setInvert(false); setHasShape(false); }
    if (tool === 'eraser') setParam('size');
  }, [tool]);

  useEffect(() => api.current?.draw(), [mode, v, invert]);
  useEffect(() => { setErased(false); }, [tool, selected, round]);

  useEffect(() => {
    const fc = controller.getCanvas();
    const target = fc?.getActiveObjects().length === 1 ? fc.getActiveObject() as FabricObject : null;
    if (!tool || !fc || !target) return;
    let dead = false, cleanup = () => {};

    (async () => {
      const isImage = target.type === 'image';
      const sx = Math.abs(target.scaleX), sy = Math.abs(target.scaleY);
      const ux = isImage ? 1 : sx, uy = isImage ? 1 : sy, mult = isImage ? 1 : 2;
      const copy = await target.clone();
      if (dead) return;
      bakeAbsoluteClip(target, copy);
      copy.set({ angle: 0, flipX: false, flipY: false, scaleX: ux, scaleY: uy, opacity: 1, shadow: null, globalCompositeOperation: 'source-over' });
      const src = copy.toCanvasElement({ multiplier: mult, enableRetinaScaling: false });
      const W = src.width, H = src.height;
      const center = target.getCenterPoint();
      const place = {
        originX: 'center' as const, originY: 'center' as const, left: center.x, top: center.y,
        angle: target.angle, flipX: target.flipX, flipY: target.flipY,
        scaleX: sx / (ux * mult), scaleY: sy / (uy * mult),
        opacity: target.opacity, shadow: target.shadow,
      };
      const matrix = new FabricImage(src, place).calcTransformMatrix();
      const mask = make(W, H), mc = mask.getContext('2d')!;
      const work = make(W, H), wc = work.getContext('2d')!;
      let base = PRESETS.Arch(), dirty = false;
      /* Active cutting tool + the shape drawn for it (all in 0..1 object space). */
      let kind: Kind = 'knife';
      let lasso: { pts: XY[]; open: boolean } | null = null;
      let knife: [XY, XY] | null = null;
      let poly: { pts: XY[]; closed: boolean } = { pts: [], closed: false };
      let hover: XY | null = null; // polygon rubber-band target, in object pixels
      const nodesNow = () => effective(base, xf(live.current.v, W, H));
      /* Only the knife line follows Slice Angle / Position; drawn loops and polygons are placed directly. */
      const tfNow = (): Xf => (kind === 'knife' ? xf(live.current.v, W, H) : { a: 0, s: 1, ox: 0, oy: 0, W, H });
      const norm = (q: XY): XY => [q[0] / W, q[1] / H];
      const regionNow = (): Region | null => {
        if (kind === 'bezier') return { kind: 'bezier', nodes: nodesNow() };
        if (kind === 'freehand') return lasso && !lasso.open && lasso.pts.length >= 3 ? { kind: 'poly', pts: lasso.pts } : null;
        if (kind === 'polygon') return poly.closed && poly.pts.length >= 3 ? { kind: 'poly', pts: poly.pts } : null;
        if (!knife) return null;
        const t = tfNow(), pts = halfPlane(fwdP(knife[0], t), fwdP(knife[1], t), W, H);
        return pts ? { kind: 'poly', pts } : null;
      };
      const syncShape = () => setHasShape(regionNow() !== null);
      const fill = () => { mc.clearRect(0, 0, W, H); mc.fillRect(0, 0, W, H); };
      fill();

      const el = document.createElement('canvas');
      el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;z-index:20;cursor:crosshair';
      fc.wrapperEl.appendChild(el);
      /* The original is never edited before Apply. While a preview replaces it, only its on-screen
         paint is skipped (exports and thumbnails still see it). Its own `render` carries the 3D,
         shadow and effect hooks, so it is put back exactly as found, never just deleted. */
      const hadOwnRender = Object.prototype.hasOwnProperty.call(target, 'render');
      const originalRender = target.render;
      let hidden = false;
      target.render = function (this: FabricObject, ctx: CanvasRenderingContext2D) {
        if (hidden && ctx === fc.getContext()) return;
        originalRender.call(this, ctx);
      };
      const setHidden = (next: boolean) => {
        if (hidden === next) return;
        hidden = next;
        fc.requestRenderAll();
      };
      const total = () => util.multiplyTransformMatrices(fc.viewportTransform, matrix);

      /* The layers a cut produces. Preview and Apply both use this, so what is shown is what is saved. */
      const layer = (canvas: HTMLCanvasElement, dx: number, dy: number, split: boolean) => {
        const at = new Point(dx, dy).transform(matrix);
        const img = new FabricImage(canvas, { ...place, left: at.x, top: at.y });
        carryLayerState(target, img, { fx: ux * mult, fy: uy * mult, split });
        return img;
      };
      const slice = (region: Region, forApply: boolean): FabricImage[] | null => {
        const { mode, v, invert } = live.current;
        if (mode !== 'split') return [layer(cut(src, region, v.feather, (mode === 'out') !== invert), 0, 0, false)];
        const m = total(), gap = (v.gap / Math.hypot(m[0], m[1])) * (invert ? -1 : 1); // Invert swaps the push direction
        const parts = [false, true].map((keep) => {
          const half = cut(src, region, v.feather, keep);
          // Cropping scans every pixel, so only Apply does it (and uses it to reject a missed cut).
          return forApply ? trim(half) : { canvas: half, dx: 0, dy: 0 };
        });
        if (parts.some((p) => !p)) return null;
        return parts.map((p, k) => layer(p!.canvas, p!.dx + (k ? gap : -gap), p!.dy + (k ? gap : -gap), true));
      };
      let cache: { key: string; layers: FabricImage[] } | null = null;
      const previewLayers = (region: Region) => {
        const { mode, v, invert } = live.current;
        const key = JSON.stringify([region, mode, v.feather, invert, mode === 'split' ? [v.gap, total()[0], total()[1]] : 0]);
        if (cache?.key !== key) {
          const layers = slice(region, false) ?? [];
          install3DRenderHooks(layers);
          layers.forEach((img) => { Object.assign(img, { canvas: fc }); img.setCoords(); });
          cache = { key, layers };
        }
        return cache.layers;
      };

      const draw = () => {
        if (!fc.getObjects().includes(target)) return; // e.g. undo reloaded the canvas
        const dpr = fc.getRetinaScaling();
        const pw = Math.round(fc.getWidth() * dpr), ph = Math.round(fc.getHeight() * dpr);
        if (el.width !== pw) el.width = pw;
        if (el.height !== ph) el.height = ph;
        const c = el.getContext('2d')!, m = total();
        const unit = 1 / Math.hypot(m[0], m[1]);
        const toObjectSpace = () => {
          c.setTransform(m[0] * dpr, m[1] * dpr, m[2] * dpr, m[3] * dpr, m[4] * dpr, m[5] * dpr);
          c.translate(-W / 2, -H / 2);
        };
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, el.width, el.height);
        if (tool === 'eraser') {
          setHidden(true);
          toObjectSpace();
          c.globalAlpha = target.opacity;
          wc.globalCompositeOperation = 'copy'; wc.drawImage(src, 0, 0);
          wc.globalCompositeOperation = 'destination-in'; wc.drawImage(mask, 0, 0);
          c.drawImage(work, 0, 0);
          return;
        }
        // With no cut defined the real layer stays on screen, untouched.
        const region = regionNow();
        const layers = region ? previewLayers(region) : [];
        setHidden(layers.length > 0);
        const vt = fc.viewportTransform;
        for (const img of layers) {
          c.setTransform(vt[0] * dpr, vt[1] * dpr, vt[2] * dpr, vt[3] * dpr, vt[4] * dpr, vt[5] * dpr);
          c.save(); img.render(c); c.restore();
        }
        toObjectSpace();
        c.globalAlpha = 1;
        c.strokeStyle = c.fillStyle = '#00F5FF';
        c.lineWidth = 2 * unit;
        const dot = (q: XY, r = 8) => { c.beginPath(); c.arc(q[0] * W, q[1] * H, r * unit, 0, 7); c.fill(); };
        const line = (pts: XY[], close: boolean) => {
          c.beginPath();
          pts.forEach((q, k) => (k ? c.lineTo(q[0] * W, q[1] * H) : c.moveTo(q[0] * W, q[1] * H)));
          if (close) c.closePath();
          c.stroke();
        };
        if (kind === 'bezier') {
          const nodes = nodesNow();
          trace(c, nodes, W, H); c.stroke();
          for (const a of nodes) {
            c.beginPath(); c.moveTo(a.i[0] * W, a.i[1] * H); c.lineTo(a.p[0] * W, a.p[1] * H);
            c.lineTo(a.o[0] * W, a.o[1] * H); c.stroke();
            for (const [q, r] of [[a.p, 8], [a.i, 5], [a.o, 5]] as [XY, number][]) dot(q, r);
          }
        } else if (kind === 'knife' && knife) {
          const t = tfNow(), a = fwdP(knife[0], t), b = fwdP(knife[1], t);
          const dx = (b[0] - a[0]) * W, dy = (b[1] - a[1]) * H, len = Math.hypot(dx, dy);
          if (len > 0.5) { // faint dashed guide showing where the cut continues past the end points
            const ux = dx / len, uy = dy / len, L = (W + H) * 2;
            c.save();
            c.globalAlpha = 0.55; c.setLineDash([8 * unit, 6 * unit]);
            c.beginPath(); c.moveTo(a[0] * W - ux * L, a[1] * H - uy * L); c.lineTo(b[0] * W + ux * L, b[1] * H + uy * L); c.stroke();
            c.restore();
          }
          line([a, b], false);
          dot(a); dot(b);
        } else if (kind === 'freehand' && lasso) {
          line(lasso.pts, !lasso.open);
          dot(lasso.pts[0]);
        } else if (kind === 'polygon' && poly.pts.length) {
          line(poly.pts, poly.closed);
          if (!poly.closed && hover) {
            const last = poly.pts[poly.pts.length - 1];
            c.save();
            c.globalAlpha = 0.6; c.setLineDash([6 * unit, 5 * unit]);
            c.beginPath(); c.moveTo(last[0] * W, last[1] * H); c.lineTo(hover[0], hover[1]); c.stroke();
            c.restore();
          }
          // The first point grows into a larger "close here" target once the shape can be closed.
          poly.pts.forEach((q, k) => dot(q, k === 0 && !poly.closed && poly.pts.length >= 3 ? 11 : 8));
        }
      };

      const local = (e: PointerEvent): XY => {
        const r = el.getBoundingClientRect();
        const p = new Point((e.clientX - r.left) * fc.getWidth() / r.width, (e.clientY - r.top) * fc.getHeight() / r.height)
          .transform(util.invertTransform(total()));
        return [p.x + W / 2, p.y + H / 2];
      };

      let drag: ((q: XY) => void) | null = null;
      let finish: (() => void) | null = null; // runs once when the current gesture ends
      el.onpointerdown = (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        const start = local(e);
        if (tool === 'eraser') {
          const { v, restore } = live.current;
          const m = total(), size = v.size / Math.hypot(m[0], m[1]);
          const soft = size * (1 - v.hardness / 100) / 2 + v.softness / Math.hypot(m[0], m[1]);
          const base = make(W, H); base.getContext('2d')!.drawImage(mask, 0, 0);
          // Tolerance < 100: only pixels close to the colour under the first touch are affected.
          let matte: HTMLCanvasElement | null = null;
          if (v.tolerance < 100) {
            const sx = Math.min(W - 1, Math.max(0, Math.floor(start[0]))), sy = Math.min(H - 1, Math.max(0, Math.floor(start[1])));
            const px = src.getContext('2d')!.getImageData(0, 0, W, H).data;
            const k = (sy * W + sx) * 4, limit = (v.tolerance / 100) * 441.7;
            matte = make(W, H);
            const mctx = matte.getContext('2d')!, md = mctx.createImageData(W, H);
            for (let q = 0; q < W * H; q++) {
              const o = q * 4;
              const dr = px[o] - px[k], dg = px[o + 1] - px[k + 1], db = px[o + 2] - px[k + 2];
              md.data[o + 3] = Math.sqrt(dr * dr + dg * dg + db * db) <= limit ? 255 : 0;
            }
            mctx.putImageData(md, 0, 0);
          }
          const stroke = make(W, H), sc = stroke.getContext('2d')!;
          const pts = [start];
          drag = (q) => {
            pts.push(q);
            sc.save();
            sc.clearRect(0, 0, W, H);
            sc.filter = `blur(${soft / 2}px)`;
            sc.strokeStyle = '#000';
            sc.lineCap = sc.lineJoin = 'round';
            sc.lineWidth = Math.max(1, size - soft);
            sc.beginPath(); sc.moveTo(...pts[0]);
            pts.forEach((p) => sc.lineTo(...p));
            sc.stroke(); sc.restore();
            if (matte) {
              sc.globalCompositeOperation = 'destination-in';
              sc.drawImage(matte, 0, 0);
              sc.globalCompositeOperation = 'source-over';
            }
            mc.save();
            mc.clearRect(0, 0, W, H); mc.drawImage(base, 0, 0);
            mc.globalCompositeOperation = restore ? 'source-over' : 'destination-out';
            mc.globalAlpha = v.opacity / 100;
            mc.drawImage(stroke, 0, 0);
            mc.restore();
            dirty = true;
            setErased(true);
          };
          drag(start); draw();
          return;
        }
        const m = total(), reach = 22 / Math.hypot(m[0], m[1]);

        if (kind !== 'bezier') {
          /* Index of the point (given in displayed 0..1 space) within reach of the touch, or -1. */
          const nearest = (pts: XY[]) => {
            let best = reach, at = -1;
            pts.forEach((p, k) => {
              const d = Math.hypot(p[0] * W - start[0], p[1] * H - start[1]);
              if (d <= best) { best = d; at = k; }
            });
            return at;
          };

          if (kind === 'knife') {
            const t = tfNow(), prev = knife;
            const at = knife ? nearest(knife.map((p) => fwdP(p, t))) : -1;
            if (knife && at >= 0) {
              const ends = knife;
              drag = (q) => { ends[at] = invP(q, t); };
            } else {
              const s = invP(start, t), ends: [XY, XY] = [s, [s[0], s[1]]];
              knife = ends;
              drag = (q) => { ends[1] = invP(q, t); };
              // A bare tap must not wipe a line that was already drawn.
              finish = () => {
                if (Math.hypot((ends[1][0] - ends[0][0]) * W, (ends[1][1] - ends[0][1]) * H) < 4) knife = prev;
                syncShape();
              };
            }
            finish = finish ?? syncShape;
            draw();
            return;
          }

          if (kind === 'freehand') {
            const prev = lasso, stroke = { pts: [norm(start)], open: true };
            const step = 3 / Math.hypot(m[0], m[1]); // sample roughly every 3 screen px
            let last = start;
            lasso = stroke;
            setHasShape(false);
            drag = (q) => {
              if (Math.hypot(q[0] - last[0], q[1] - last[1]) < step) return;
              stroke.pts.push(norm(q)); last = q;
            };
            finish = () => {
              stroke.open = false;
              if (stroke.pts.length < 3 || area(stroke.pts) < 0.001) lasso = prev; // stray tap / scribble: keep the old loop
              syncShape();
            };
            draw();
            return;
          }

          /* Polygon: sharp straight-edge vertices. */
          const at = nearest(poly.pts);
          if (poly.closed) {
            if (at >= 0) { const pts = poly.pts; drag = (q) => { pts[at] = norm(q); }; }
            else poly = { pts: [norm(start)], closed: false }; // click away from the shape starts a new one
          } else if (at === 0 && poly.pts.length >= 3) {
            poly.closed = true; hover = null; // click the first point to close
          } else if (at >= 0) {
            const pts = poly.pts; drag = (q) => { pts[at] = norm(q); };
          } else poly.pts.push(norm(start));
          finish = syncShape;
          syncShape();
          draw();
          return;
        }

        const shown = nodesNow();
        let best = reach, hitIdx = -1, hitKey: keyof Node = 'p';
        for (let idx = 0; idx < shown.length; idx++) for (const key of ['i', 'o', 'p'] as const) {
          const d = Math.hypot(shown[idx][key][0] * W - start[0], shown[idx][key][1] * H - start[1]);
          if (d <= best) { best = d; hitIdx = idx; hitKey = key; }
        }
        if (hitIdx < 0) return;
        const idx = hitIdx, key = hitKey;
        drag = (q) => {
          const t = xf(live.current.v, W, H), a = base[idx];
          if (key === 'p') {
            const next = invP(q, t), dx = next[0] - a.p[0], dy = next[1] - a.p[1];
            for (const h of [a.i, a.o]) { h[0] += dx; h[1] += dy; }
            a.p = next;
            return;
          }
          const pp = fwdP(a.p, t);
          const [dx, dy] = rot(q[0] - pp[0] * W, q[1] - pp[1] * H, -t.a);
          const s = Math.max(t.s, 0.05);
          a[key] = [a.p[0] + dx / s / W, a.p[1] + dy / s / H];
        };
      };
      el.onpointermove = (e) => {
        if (drag) { drag(local(e)); draw(); return; }
        if (tool === 'slice' && kind === 'polygon' && !poly.closed && poly.pts.length) { hover = local(e); draw(); }
      };
      el.onpointerup = el.onpointercancel = () => {
        drag = null;
        if (finish) { const done = finish; finish = null; done(); draw(); }
      };
      el.onpointerleave = () => { if (hover) { hover = null; draw(); } };
      el.ondblclick = (e) => {
        if (tool !== 'slice' || kind !== 'polygon' || poly.closed || poly.pts.length < 3) return;
        e.preventDefault();
        poly.closed = true; hover = null;
        syncShape(); draw();
      };

      const apply = () => {
        if (tool === 'eraser' && !dirty) return;
        const region = tool === 'slice' ? regionNow() : null;
        if (tool === 'slice' && !region) return; // no valid cut drawn yet
        const made = region ? slice(region, true) : [new FabricImage(work, { ...place })];
        if (!made) { window.alert('Move the path so it crosses the object.'); return; }
        const index = fc.getObjects().indexOf(target);
        if (index < 0) return;
        if (!region) Object.assign(made[0], { name: (target as { name?: string }).name });
        controller.pushUndoNow(); // flush any pending edit so Undo lands on the exact pre-slice state
        cleanup();
        fc.discardActiveObject();
        fc.remove(target);
        made.forEach((img, k) => {
          // The first result keeps the source layer's identity; extra pieces get their own.
          const t = target as FabricObject & { id?: string; _uid?: string };
          const keep = tool === 'slice' && k === 0;
          Object.assign(img, {
            id: (keep && t.id) || crypto.randomUUID(),
            ...(tool === 'slice' ? { _uid: (keep && t._uid) || `obj_${crypto.randomUUID()}` } : {}),
          });
          fc.insertAt(index + k, img);
        });
        install3DRenderHooks(made);
        fc.setActiveObject(made[made.length - 1]);
        fc.requestRenderAll();
        controller.pushUndoNow();
        controller.syncObjects();
        dispatch({ type: 'CLOSE_PANEL' });
      };

      cleanup = () => {
        fc.off('after:render', draw);
        el.remove();
        if (hadOwnRender) target.render = originalRender;
        else delete (target as { render?: unknown }).render;
        hidden = false;
        target.dirty = true;
        api.current = null;
        setReady(false);
        fc.requestRenderAll();
      };
      api.current = {
        draw, apply,
        preset: (k) => {
          const d = DRAW_TOOLS[k];
          if (d) kind = d.kind; else { kind = 'bezier'; base = PRESETS[k](); }
          hover = null;
          el.style.cursor = kind === 'bezier' ? '' : 'crosshair';
          syncShape();
          draw();
        },
        reset: () => {
          base = PRESETS.Arch(); kind = 'knife';
          lasso = null; knife = null; poly = { pts: [], closed: false }; hover = null;
          el.style.cursor = 'crosshair';
          syncShape(); fill(); dirty = false; setErased(false); draw();
        },
      };
      fc.on('after:render', draw);
      fc.requestRenderAll();
      // Every (re)start of the engine begins on the Knife, so keep the panel controls in step with it.
      if (tool === 'slice') { setPreset('Knife'); setInvert(false); }
      syncShape();
      setReady(true);
    })().catch(() => cleanup());

    return () => { dead = true; cleanup(); };
  }, [tool, selected, round]);

  if (!tool) return null;
  const ActiveIcon = PARAMS[activeParam].icon;
  const fmt = (k: Param) => `${v[k]}${PARAMS[k].unit}`;
  const setVal = (k: Param, n: number) => setV((cur) => ({ ...cur, [k]: n }));
  const gapOff = (k: Param) => k === 'gap' && mode !== 'split';
  const sliderOff = !ready || (tool === 'slice' && gapOff(activeParam));
  const canApply = ready && (tool === 'slice' ? hasShape : erased);
  const canReset = ready && (tool === 'slice' || erased);
  const cancel = () => { setRound(round + 1); dispatch({ type: 'CLOSE_PANEL' }); };
  const reset = () => {
    api.current?.reset();
    if (tool === 'slice') { setV((cur) => ({ ...cur, ...SLICE_DEFAULTS })); setMode('split'); setPreset('Knife'); setParam('feather'); setInvert(false); }
  };
  const chip = (on = false) => `shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${on
    ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-[#00F5FF]/40 hover:text-[#00F5FF]'} disabled:cursor-not-allowed disabled:opacity-40`;

  const modeButtons = tool === 'slice'
    ? [
      ...MODES.map((m) => (
        <button key={m.id} className={chip(mode === m.id)} disabled={!ready} onClick={() => setMode(m.id)}>{m.label}</button>)),
      <button key="invert" className={`${chip(invert)} inline-flex items-center gap-1`} disabled={!ready} aria-pressed={invert}
        title="Flip the cut region" onClick={() => setInvert((on) => !on)} data-testid="slice-invert">
        <ArrowLeftRight size={12} />Invert
      </button>,
    ]
    : [false, true].map((r) => (
      <button key={String(r)} className={chip(restore === r)} onClick={() => setRestore(r)}>{r ? 'Restore' : 'Erase'}</button>));

  const sliderRow = (k: Param) => (
    <div key={k} className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">{PARAMS[k].label}</span>
        <span className="font-mono text-[11px] text-primary">{fmt(k)}</span>
      </div>
      <Slider min={PARAMS[k].min} max={PARAMS[k].max} step={1} value={[v[k]]}
        onValueChange={([n]) => setVal(k, n)} disabled={!ready || gapOff(k)} />
    </div>
  );

  return (
    <DockableTray
      floatingClassName="pointer-events-auto absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="slice-panel"
    >
      {topSlot && createPortal(
        <>
          {(['size', 'opacity'] as const).map((k) => (
            <label key={k} className="flex flex-shrink-0 items-center gap-1.5 text-[11px] text-[#8b95a5]">
              {PARAMS[k].label}
              <input type="range" min={PARAMS[k].min} max={PARAMS[k].max} value={v[k]} disabled={!ready}
                onChange={(e) => setVal(k, Number(e.target.value))} className="w-24 accent-[#00f2fe] disabled:opacity-40" />
              <span className="w-10 font-mono text-white">{fmt(k)}</span>
            </label>
          ))}
          <button type="button" className={chip()} disabled={!canReset} onClick={reset} data-testid="toolbar-eraser-reset">Reset</button>
          <button type="button" className={chip(true)} disabled={!canApply} onClick={() => api.current?.apply()} data-testid="toolbar-eraser-apply">Apply</button>
          {!ready && <span className="whitespace-nowrap text-[11px] text-[#8b95a5]">Select one layer to erase</span>}
        </>,
        topSlot,
      )}
      {/* Studio drawer — opens above the strip (always open in the desktop dock) */}
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ${expanded ? 'mb-2 max-h-[min(72vh,650px)] overflow-y-auto opacity-100' : 'pointer-events-none max-h-0 opacity-0'}`}
        style={{ background: '#11141A', border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent', boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none' }}
      >
        <div className="space-y-4 px-4 pb-4 pt-3">
          <div className="flex items-center gap-2">
            <Scissors size={14} className="text-primary" />
            <span className="text-xs font-semibold text-primary">{tool === 'slice' ? 'Slice Studio' : 'Eraser Studio'}</span>
          </div>
          {!ready && <p className="text-xs text-slate-400">Select one object to start.</p>}

          <div className="space-y-2">
            <span className="text-[11px] text-muted-foreground">{tool === 'slice' ? 'Slice mode' : 'Brush mode'}</span>
            <div className="flex flex-wrap gap-2">{modeButtons}</div>
          </div>

          {tool === 'slice' && (
            <div className="space-y-2 border-t border-border pt-3">
              <span className="text-[11px] text-muted-foreground">Curve shape / cut mode</span>
              <div className="grid grid-cols-2 gap-2">
                {Object.keys(PRESETS).map((k) => (
                  <button key={k} className={chip(preset === k)} disabled={!ready}
                    onClick={() => { setPreset(k); api.current?.preset(k); }}>{k}</button>))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(DRAW_TOOLS).map(([k, d]) => {
                  const Icon = d.icon;
                  return (
                    <button key={k} className={`${chip(preset === k)} inline-flex items-center justify-center gap-1`} disabled={!ready}
                      title={d.title} aria-label={d.title} data-testid={`slice-tool-${d.kind}`}
                      onClick={() => { setPreset(k); api.current?.preset(k); }}>
                      <Icon size={12} />{k}
                    </button>
                  );
                })}
              </div>
              {drawTool && <p className="text-[11px] leading-snug text-slate-400">{drawTool.hint}</p>}
            </div>
          )}

          <div className="space-y-3 border-t border-border pt-3">{params.map(sliderRow)}</div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <button className={`${chip()} inline-flex items-center gap-1`} disabled={!canReset} onClick={reset} data-testid="eraser-reset"><RotateCcw size={12} />Reset</button>
            <button className={chip()} onClick={cancel}>Cancel</button>
            <button className={chip(true)} disabled={!canApply} onClick={() => api.current?.apply()} data-testid="eraser-apply">Apply</button>
          </div>
        </div>
      </div>

      {/* Quick-strip — same capsule as the 3D strip */}
      <div className="w-full rounded-2xl border px-2.5 py-2.5"
        style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}>
        <div className="flex w-full items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary hover:bg-primary/10"
                aria-label={`${tool === 'slice' ? 'Slice' : 'Eraser'} parameter: ${PARAMS[activeParam].label}`} title={PARAMS[activeParam].label}>
                <ActiveIcon size={14} />
                <ChevronDown size={11} className="shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} className="w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">{tool === 'slice' ? 'Slice parameter' : 'Eraser parameter'}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={activeParam} onValueChange={(n) => setParam(n as Param)}>
                {params.map((k) => {
                  const Icon = PARAMS[k].icon;
                  return (
                    <DropdownMenuRadioItem key={k} value={k} className="gap-2 text-xs data-[state=checked]:text-primary">
                      <Icon size={14} className="text-primary" /><span>{PARAMS[k].label}</span>
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="min-w-0 w-full flex-1">
            <Slider min={PARAMS[activeParam].min} max={PARAMS[activeParam].max} step={1} value={[v[activeParam]]}
              onValueChange={([n]) => setVal(activeParam, n)} disabled={sliderOff} className="w-full" />
          </div>
          <span className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary">{fmt(activeParam)}</span>
          {/* Slice & Eraser: modes + Reset/Cancel/Apply live in the studio drawer, so the strip stays single-row like the 3D strip. */}
          <button onClick={() => setExpanded((open) => !open)} data-dock-toggle="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10"
            aria-label={expanded ? `Collapse ${tool} controls` : `Expand ${tool} controls`}>
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>
    </DockableTray>
  );
}
