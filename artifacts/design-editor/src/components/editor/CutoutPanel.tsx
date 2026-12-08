import { useEffect, useRef, useState } from 'react';
import { FabricImage, util, Point, type FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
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
  const [v, setV] = useState({ feather: 0, size: 40, hardness: 80, opacity: 100 });
  const [restore, setRestore] = useState(false);
  const [param, setParam] = useState<keyof typeof v | null>(null);
  const [ready, setReady] = useState(false);
  const [round, setRound] = useState(0);
  const live = useRef({ mode, v, restore });
  live.current = { mode, v, restore };
  const api = useRef<{ preset(k: string): void; reset(): void; apply(): void; draw(): void } | null>(null);

  useEffect(() => api.current?.draw(), [mode, v]);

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
      let nodes = PRESETS.Arch(), dirty = false;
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
          const gap = 8 * unit;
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
          const soft = size * (1 - v.hardness / 100) / 2;
          const base = make(W, H); base.getContext('2d')!.drawImage(mask, 0, 0);
          const pts = [start];
          drag = (q) => {
            pts.push(q);
            mc.save();
            mc.clearRect(0, 0, W, H); mc.drawImage(base, 0, 0);
            mc.globalCompositeOperation = restore ? 'source-over' : 'destination-out';
            mc.globalAlpha = v.opacity / 100;
            mc.filter = `blur(${soft / 2}px)`;
            mc.lineCap = mc.lineJoin = 'round';
            mc.lineWidth = Math.max(1, size - soft);
            mc.beginPath(); mc.moveTo(...pts[0]);
            pts.forEach((p) => mc.lineTo(...p));
            mc.stroke(); mc.restore();
            dirty = true;
          };
          drag(start); draw();
          return;
        }
        const m = total(), reach = 22 / Math.hypot(m[0], m[1]);
        let best = reach, hit: [Node, keyof Node] | null = null;
        for (const a of nodes) for (const key of ['i', 'o', 'p'] as const) {
          const d = Math.hypot(a[key][0] * W - start[0], a[key][1] * H - start[1]);
          if (d <= best) { best = d; hit = [a, key]; }
        }
        if (!hit) return;
        const [a, key] = hit;
        drag = (q) => {
          const next: XY = [q[0] / W, q[1] / H];
          if (key !== 'p') { a[key] = next; return; }
          const dx = next[0] - a.p[0], dy = next[1] - a.p[1];
          for (const h of [a.i, a.o]) { h[0] += dx; h[1] += dy; }
          a.p = next;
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
        const made = parts.length
          ? parts.map((p, k) => add(p!.canvas, index + k, p!.dx, p!.dy))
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
        preset: (k) => { nodes = PRESETS[k](); draw(); },
        reset: () => { nodes = PRESETS.Arch(); fill(); dirty = false; draw(); },
      };
      fc.on('after:render', draw);
      fc.requestRenderAll();
      setReady(true);
    })().catch(() => cleanup());

    return () => { dead = true; cleanup(); };
  }, [tool, selected, round]);

  if (!tool) return null;
  const params: (keyof typeof v)[] = tool === 'slice' ? ['feather'] : ['size', 'hardness', 'opacity'];
  const btn = (on = false) => `shrink-0 rounded-lg border px-3 py-1.5 text-xs capitalize ${on
    ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 text-slate-300'}`;
  const slider = (k: keyof typeof v) => (
    <label key={k} className="flex items-center gap-2 text-xs capitalize text-slate-300">
      <span className="w-16">{k}</span>
      <input type="range" className="flex-1 accent-[#00F5FF]" value={v[k]}
        min={k === 'size' ? 4 : k === 'opacity' ? 1 : 0} max={k === 'feather' ? 40 : k === 'size' ? 150 : 100}
        onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />
      <span className="w-8 text-right">{v[k]}</span>
    </label>
  );

  return (
    <div className={desktop ? 'space-y-3 p-3'
      : 'pointer-events-auto absolute inset-x-2 bottom-2 z-30 space-y-2 rounded-xl border border-white/10 bg-[#11141A] p-2'}>
      {!ready && <p className="text-xs text-slate-400">Select one object to start.</p>}
      <div className="flex gap-2 overflow-x-auto">
        {tool === 'slice'
          ? (['in', 'out', 'split'] as Mode[]).map((m) => (
            <button key={m} className={btn(mode === m)} onClick={() => setMode(m)}>{m === 'split' ? 'Split' : `Mask ${m}`}</button>))
          : [false, true].map((r) => (
            <button key={String(r)} className={btn(restore === r)} onClick={() => setRestore(r)}>{r ? 'Restore' : 'Erase'}</button>))}
        {!desktop && params.map((k) => (
          <button key={k} className={btn(param === k)} onClick={() => setParam(param === k ? null : k)}>{k} {v[k]}</button>))}
      </div>
      {tool === 'slice' && (
        <div className="flex gap-2 overflow-x-auto">
          {Object.keys(PRESETS).map((k) => <button key={k} className={btn()} onClick={() => api.current?.preset(k)}>{k}</button>)}
        </div>
      )}
      {desktop ? params.map(slider) : param && params.includes(param) && slider(param)}
      <div className="flex justify-end gap-2">
        <button className={btn()} disabled={!ready} onClick={() => api.current?.reset()}>Reset</button>
        <button className={btn()} onClick={() => { setRound(round + 1); dispatch({ type: 'CLOSE_PANEL' }); }}>Cancel</button>
        <button className={btn(true)} disabled={!ready} onClick={() => api.current?.apply()}>Apply</button>
      </div>
    </div>
  );
}
