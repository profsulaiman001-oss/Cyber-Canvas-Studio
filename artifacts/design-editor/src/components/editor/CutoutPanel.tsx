import { useEffect, useRef, useState } from 'react';
import { FabricImage, util, Point, type FabricObject } from 'fabric';
import {
  Check, ChevronDown, ChevronUp, Circle, Compass, Contrast, Eye, Feather, Layers, Move, MoveDiagonal, RotateCcw, Scissors, SlidersHorizontal, X,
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
import type { useFabricCanvas } from '@/hooks/useFabricCanvas';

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

/* keepInside=false removes the inside of the path. */
function cut(src: HTMLCanvasElement, nodes: Node[], feather: number, keepInside: boolean) {
  const mask = make(src.width, src.height), m = mask.getContext('2d')!;
  m.filter = `blur(${feather}px)`;
  trace(m, nodes, src.width, src.height);
  m.fill();
  const out = make(src.width, src.height), o = out.getContext('2d')!;
  o.drawImage(src, 0, 0);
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
  const [mode, setMode] = useState<Mode>('out');
  const [v, setV] = useState<Vals>(DEFAULTS);
  const [restore, setRestore] = useState(false);
  const [param, setParam] = useState<Param>('feather');
  const [preset, setPreset] = useState('Arch');
  const [expandedLocal, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const [round, setRound] = useState(0);
  const [erased, setErased] = useState(false);
  const live = useRef({ mode, v, restore });
  live.current = { mode, v, restore };
  const api = useRef<{ preset(k: string): void; reset(): void; apply(): void; draw(): void } | null>(null);
  // Docked panels are permanent inspectors: the studio drawer is always open (same as 3D).
  const expanded = expandedLocal || desktop;
  const params = tool === 'eraser' ? ERASER_PARAMS : SLICE_PARAMS;
  const activeParam: Param = params.includes(param) ? param : params[0];

  /* Fresh session every time the tool opens: collapsed strip, default values, Arch preset. */
  useEffect(() => {
    setExpanded(false);
    if (tool === 'slice') { setV((cur) => ({ ...cur, ...SLICE_DEFAULTS })); setPreset('Arch'); setParam('feather'); }
    if (tool === 'eraser') setParam('size');
  }, [tool]);

  useEffect(() => api.current?.draw(), [mode, v]);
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
      copy.set({ angle: 0, flipX: false, flipY: false, scaleX: ux, scaleY: uy, opacity: 1, shadow: null });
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
      const nodesNow = () => effective(base, xf(live.current.v, W, H));
      const fill = () => { mc.clearRect(0, 0, W, H); mc.fillRect(0, 0, W, H); };
      fill();

      const el = document.createElement('canvas');
      el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;z-index:20';
      fc.wrapperEl.appendChild(el);
      /* Instance-only override: hides the original without touching saved data. */
      target.render = () => {};
      const total = () => util.multiplyTransformMatrices(fc.viewportTransform, matrix);

      const draw = () => {
        if (!fc.getObjects().includes(target)) return; // e.g. undo reloaded the canvas
        if (el.width !== fc.getWidth()) el.width = fc.getWidth();
        if (el.height !== fc.getHeight()) el.height = fc.getHeight();
        const c = el.getContext('2d')!, m = total(), { mode, v } = live.current;
        const nodes = nodesNow();
        const unit = 1 / Math.hypot(m[0], m[1]);
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, el.width, el.height);
        c.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        c.translate(-W / 2, -H / 2);
        c.globalAlpha = target.opacity;
        if (tool === 'eraser') {
          wc.globalCompositeOperation = 'copy'; wc.drawImage(src, 0, 0);
          wc.globalCompositeOperation = 'destination-in'; wc.drawImage(mask, 0, 0);
          c.drawImage(work, 0, 0);
          return;
        }
        if (mode === 'split') {
          const gap = v.gap * unit;
          c.drawImage(cut(src, nodes, v.feather, false), -gap, -gap);
          c.drawImage(cut(src, nodes, v.feather, true), gap, gap);
        } else c.drawImage(cut(src, nodes, v.feather, mode === 'out'), 0, 0);
        c.globalAlpha = 1;
        c.strokeStyle = c.fillStyle = '#00F5FF';
        c.lineWidth = 2 * unit;
        trace(c, nodes, W, H); c.stroke();
        for (const a of nodes) {
          c.beginPath(); c.moveTo(a.i[0] * W, a.i[1] * H); c.lineTo(a.p[0] * W, a.p[1] * H);
          c.lineTo(a.o[0] * W, a.o[1] * H); c.stroke();
          for (const [q, r] of [[a.p, 8], [a.i, 5], [a.o, 5]] as [XY, number][]) {
            c.beginPath(); c.arc(q[0] * W, q[1] * H, r * unit, 0, 7); c.fill();
          }
        }
      };

      const local = (e: PointerEvent): XY => {
        const r = el.getBoundingClientRect();
        const p = new Point((e.clientX - r.left) * el.width / r.width, (e.clientY - r.top) * el.height / r.height)
          .transform(util.invertTransform(total()));
        return [p.x + W / 2, p.y + H / 2];
      };

      let drag: ((q: XY) => void) | null = null;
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
      el.onpointermove = (e) => { if (drag) { drag(local(e)); draw(); } };
      el.onpointerup = el.onpointercancel = () => { drag = null; };

      const add = (canvas: HTMLCanvasElement, index: number, dx = 0, dy = 0) => {
        const at = new Point(dx, dy).transform(matrix);
        const img = new FabricImage(canvas, { ...place, left: at.x, top: at.y });
        Object.assign(img, { id: crypto.randomUUID(), name: (target as { name?: string }).name });
        fc.insertAt(index, img);
        return img;
      };
      const apply = () => {
        const { mode, v } = live.current;
        if (tool === 'eraser' && !dirty) return;
        const nodes = nodesNow();
        const parts = tool === 'slice' && mode === 'split'
          ? [trim(cut(src, nodes, v.feather, false)), trim(cut(src, nodes, v.feather, true))]
          : [];
        if (parts.length && parts.some((p) => !p)) { window.alert('Move the path so it crosses the object.'); return; }
        const index = fc.getObjects().indexOf(target);
        if (index < 0) return;
        draw();
        const result = tool === 'eraser' ? work : cut(src, nodes, v.feather, mode === 'out');
        cleanup();
        fc.discardActiveObject();
        fc.remove(target);
        const mm = total(), gap = v.gap / Math.hypot(mm[0], mm[1]); // same offset the preview shows
        const made = parts.length
          ? parts.map((p, k) => add(p!.canvas, index + k, p!.dx + (k ? gap : -gap), p!.dy + (k ? gap : -gap)))
          : [add(result, index)];
        fc.setActiveObject(made[made.length - 1]);
        fc.requestRenderAll();
        controller.pushUndoNow();
        controller.syncObjects();
        dispatch({ type: 'CLOSE_PANEL' });
      };

      cleanup = () => {
        fc.off('after:render', draw);
        el.remove();
        delete (target as { render?: unknown }).render;
        api.current = null;
        setReady(false);
        fc.requestRenderAll();
      };
      api.current = {
        draw, apply,
        preset: (k) => { base = PRESETS[k](); draw(); },
        reset: () => { base = PRESETS.Arch(); fill(); dirty = false; setErased(false); draw(); },
      };
      fc.on('after:render', draw);
      fc.requestRenderAll();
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
  const canApply = ready && (tool === 'slice' || erased);
  const canReset = ready && (tool === 'slice' || erased);
  const cancel = () => { setRound(round + 1); dispatch({ type: 'CLOSE_PANEL' }); };
  const reset = () => {
    api.current?.reset();
    if (tool === 'slice') { setV((cur) => ({ ...cur, ...SLICE_DEFAULTS })); setPreset('Arch'); }
  };
  const chip = (on = false) => `shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${on
    ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-[#00F5FF]/40 hover:text-[#00F5FF]'} disabled:cursor-not-allowed disabled:opacity-40`;

  const modeButtons = tool === 'slice'
    ? MODES.map((m) => (
      <button key={m.id} className={chip(mode === m.id)} disabled={!ready} onClick={() => setMode(m.id)}>{m.label}</button>))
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
              <span className="text-[11px] text-muted-foreground">Curve shape</span>
              <div className="grid grid-cols-2 gap-2">
                {Object.keys(PRESETS).map((k) => (
                  <button key={k} className={chip(preset === k)} disabled={!ready}
                    onClick={() => { setPreset(k); api.current?.preset(k); }}>{k}</button>))}
              </div>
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
          {tool === 'eraser' && (
            <div className="flex shrink-0 items-center gap-1" data-dock-toggle="true">
              <div className="flex rounded-lg bg-white/[0.05] p-0.5" role="radiogroup" aria-label="Brush mode">
                {[false, true].map((r) => (
                  <button key={String(r)} role="radio" aria-checked={restore === r} onClick={() => setRestore(r)}
                    className="h-7 rounded-md px-1.5 text-[10px] font-semibold transition-colors"
                    style={{ color: restore === r ? '#0d1117' : 'rgba(255,255,255,0.7)', background: restore === r ? '#00F5FF' : 'transparent' }}>
                    {r ? 'Restore' : 'Erase'}
                  </button>))}
              </div>
              <button className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/5"
                onClick={cancel} aria-label="Cancel"><X size={14} /></button>
              <button className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF] disabled:opacity-40"
                disabled={!canApply} onClick={() => api.current?.apply()} aria-label="Apply"><Check size={14} /></button>
            </div>
          )}
          <button onClick={() => setExpanded((open) => !open)} data-dock-toggle="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10"
            aria-label={expanded ? `Collapse ${tool} controls` : `Expand ${tool} controls`}>
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>

        {/* Quick mode + Apply / Cancel (hidden in the dock, where the open drawer has them) */}
        {tool === 'slice' && <div className="mt-2 flex items-center gap-1.5" data-dock-toggle="true">
          <div className="flex min-w-0 flex-1 gap-1.5">{modeButtons}</div>
          <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/5"
            onClick={cancel} aria-label="Cancel"><X size={15} /></button>
          <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF] disabled:opacity-40"
            disabled={!canApply} onClick={() => api.current?.apply()} aria-label="Apply"><Check size={15} /></button>
        </div>}
      </div>
    </DockableTray>
  );
}
