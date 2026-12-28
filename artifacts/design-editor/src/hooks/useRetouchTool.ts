import { useEffect, useRef, useState } from 'react';
import { FabricImage, Point, util, type FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { MAX_COLOR_TOOL_PIXELS } from '@/lib/colorReplace';
import { fixRedEye, patch, spotHeal, tracePath, type Pt } from '@/lib/retouch';

export type RetouchKind = 'heal' | 'patch' | 'redeye';
const DEFAULTS = {
  kind: 'heal' as RetouchKind,
  size: 32, hardness: 50, strength: 100,
  patchMode: 'source' as 'source' | 'destination',
  pupil: 30, darken: 50,
};
export type RetouchSettings = typeof DEFAULTS;

type Source = HTMLImageElement | HTMLCanvasElement;
const elementOf = (img: FabricImage) =>
  ((img as unknown as { _originalElement?: Source })._originalElement ?? img.getElement()) as Source;

const copy = (el: Source) => {
  const c = document.createElement('canvas');
  c.width = (el as HTMLImageElement).naturalWidth || el.width;
  c.height = (el as HTMLImageElement).naturalHeight || el.height;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(el, 0, 0);
  return c;
};

/** Design space -> bitmap pixel (crop, rotation and flip aware). */
const toPixel = (img: FabricImage, p: Point): Pt => {
  const l = util.transformPoint(p, util.invertTransform(img.calcTransformMatrix()));
  return { x: l.x + img.width / 2 + (img.cropX || 0), y: l.y + img.height / 2 + (img.cropY || 0) };
};
const inImage = (img: FabricImage, p: Point) => {
  const q = toPixel(img, p);
  const x = q.x - (img.cropX || 0), y = q.y - (img.cropY || 0);
  return x >= 0 && y >= 0 && x < img.width && y < img.height;
};

interface Edit { img: FabricImage; original: Source; size: { width: number; height: number }; work: HTMLCanvasElement }

export function useRetouchTool(controller: CanvasController, suspended: boolean) {
  const { state, dispatch } = useEditor();
  const [settings, setSettings] = useState(DEFAULTS);
  const [message, setMessage] = useState<string | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const open = state.activePanel === 'retouch';
  const interrupted = ['pen', 'brush', '3d'].includes(state.activeTool);
  const active = open && !suspended && !interrupted && state.activeTool !== 'pan';

  useEffect(() => {
    if (open && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [open, interrupted, dispatch]);

  const selected = controller.selectedObject;
  const needsRaster = !!selected && selected.type !== 'image';

  const rasterize = async () => {
    const canvas = controllerRef.current.getCanvas();
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj || obj.type === 'image') return;
    controllerRef.current.pushUndoNow();
    const box = obj.getBoundingRect();
    const el = obj.toCanvasElement({ multiplier: 2, enableRetinaScaling: false });
    const img = new FabricImage(el, {
      originX: 'center', originY: 'center',
      left: box.left + box.width / 2, top: box.top + box.height / 2,
      scaleX: 0.5, scaleY: 0.5,
    });
    const { id, name } = obj as unknown as { id?: string; name?: string };
    Object.assign(img, { id, name });
    const index = canvas.getObjects().indexOf(obj);
    canvas.remove(obj);
    canvas.insertAt(index, img);
    canvas.setActiveObject(img);
    canvas.requestRenderAll();
    controllerRef.current.pushUndoNow();
    controllerRef.current.syncObjects();
    setMessage(null);
  };

  useEffect(() => {
    if (!active) return;
    const canvas = controllerRef.current.getCanvas();
    const wrapper = canvas?.wrapperEl;
    if (!canvas || !wrapper) return;

    let edit: Edit | null = null;
    let pointer: number | null = null;
    let raf = 0;
    let queue: Point[] = [];
    let last: Point | null = null;
    let lasso: { img: FabricImage; pts: Point[]; closed: boolean } | null = null;
    let drag: Point | null = null;
    let delta = new Point(0, 0);
    let hover: Point | null = null;

    const hit = (p: Point): FabricImage | null => {
      const current = canvas.getActiveObject();
      const list = [...canvas.getObjects()].reverse() as FabricObject[];
      if (current) list.unshift(current);
      for (const o of list) {
        if (!o.visible || o.selectable === false) continue;
        if (o.type === 'image') {
          if (inImage(o as FabricImage, p)) return o as FabricImage;
        } else if (o.containsPoint(p)) {
          canvas.setActiveObject(o);
          canvas.requestRenderAll();
          setMessage('This layer isn’t an image. Select an image layer, or rasterize this one.');
          return null;
        }
      }
      setMessage('Select an image layer to retouch.');
      return null;
    };

    const begin = (img: FabricImage): boolean => {
      try {
        const original = elementOf(img);
        const w = (original as HTMLImageElement).naturalWidth || original.width;
        const h = (original as HTMLImageElement).naturalHeight || original.height;
        if (w * h > MAX_COLOR_TOOL_PIXELS) {
          setMessage('This image is too large to retouch. Crop or downscale it first.');
          return false;
        }
        controllerRef.current.pushUndoNow(); // flush pending edits: this is the undo point
        const work = copy(original);
        work.getContext('2d')!.getImageData(0, 0, 1, 1); // throws if cross-origin
        const size = { width: img.width, height: img.height };
        // Autosave must not persist a half-finished stroke.
        let src: string | null = null;
        work.toDataURL = () => (src ??= original instanceof HTMLCanvasElement ? original.toDataURL() : original.src);
        img.setElement(work, size);
        canvas.setActiveObject(img);
        edit = { img, original, size, work };
        setMessage(null);
        return true;
      } catch {
        setMessage('This image can’t be read. Re-import it from your device.');
        return false;
      }
    };

    const refresh = () => {
      if (!edit) return;
      edit.img.dirty = true;
      if (edit.img.filters?.length) edit.img.applyFilters();
      canvas.requestRenderAll();
    };

    const finish = (keep: boolean) => {
      const e = edit;
      if (!e) return;
      edit = null;
      if (!canvas.getObjects().includes(e.img)) return;
      if (!keep) {
        e.img.setElement(e.original, e.size);
      } else {
        // Encode once, then reuse for every later history snapshot.
        let src: string | null = null;
        e.work.toDataURL = () => (src ??= HTMLCanvasElement.prototype.toDataURL.call(e.work));
      }
      e.img.dirty = true;
      if (e.img.filters?.length) e.img.applyFilters();
      canvas.requestRenderAll();
      if (keep) {
        controllerRef.current.pushUndoNow();
        controllerRef.current.syncObjects();
      }
    };

    /** Brush ring and lasso outline, drawn on Fabric's top (interaction) layer. */
    const overlay = () => {
      const ctx = canvas.contextTop;
      canvas.clearContext(ctx);
      const vt = canvas.viewportTransform;
      const s = settingsRef.current;
      ctx.save();
      ctx.strokeStyle = '#00F5FF';
      ctx.lineWidth = 1.5;
      if (s.kind === 'patch' && lasso) {
        ctx.setLineDash([5, 4]);
        const off = drag && s.patchMode === 'destination' ? delta : new Point(0, 0);
        const screen = lasso.pts.map((p) => p.add(off).transform(vt));
        tracePath(ctx, screen);
        ctx.stroke();
        if (drag && s.patchMode === 'source') {
          tracePath(ctx, lasso.pts.map((p) => p.add(delta).transform(vt)));
          ctx.stroke();
        }
      } else if (s.kind !== 'patch' && hover) {
        const c = hover.transform(vt);
        ctx.beginPath();
        ctx.arc(c.x, c.y, ((s.kind === 'heal' ? s.size : s.pupil) / 2) * vt[0], 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const paintPatch = (final: boolean) => {
      if (!edit || !lasso) return;
      const { img, original, work } = edit;
      const poly = lasso.pts.map((p) => toPixel(img, p));
      const a = toPixel(img, lasso.pts[0]);
      const b = toPixel(img, lasso.pts[0].add(delta));
      const d = { x: b.x - a.x, y: b.y - a.y };
      const dest = settingsRef.current.patchMode === 'destination';
      patch(
        work.getContext('2d')!,
        copy(original),
        dest ? poly.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) : poly,
        dest ? { x: -d.x, y: -d.y } : d,
        final,
      );
      refresh();
    };

    const flush = () => {
      raf = 0;
      const s = settingsRef.current;
      if (edit && s.kind === 'patch') paintPatch(false);
      else if (edit) {
        const ctx = edit.work.getContext('2d')!;
        const scale = edit.img.getObjectScaling();
        const unit = Math.sqrt(Math.abs(scale.x * scale.y)) || 1;
        for (const p of queue) {
          const q = toPixel(edit.img, p);
          if (s.kind === 'heal') spotHeal(ctx, q.x, q.y, s.size / 2 / unit, s.hardness / 100, s.strength / 100);
          else fixRedEye(ctx, q.x, q.y, s.pupil / 2 / unit, s.darken / 100);
        }
        queue = [];
        refresh();
      }
      overlay();
    };
    const schedule = () => { raf ||= requestAnimationFrame(flush); };

    const abort = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      queue = [];
      pointer = null;
      drag = null;
      lasso = null;
      finish(false);
      overlay();
    };

    const down = (e: PointerEvent) => {
      e.stopPropagation();
      if (e.button > 0) return;
      if (pointer !== null) return abort(); // second finger: cancel the stroke
      const p = canvas.getScenePoint(e);
      const s = settingsRef.current;
      hover = p;
      if (s.kind === 'patch' && lasso?.closed) {
        const inside = isInside(p, lasso.pts);
        if (inside && begin(lasso.img)) {
          pointer = e.pointerId;
          drag = p;
          delta = new Point(0, 0);
          return;
        }
        lasso = null;
      }
      const img = hit(p);
      if (!img) return overlay();
      pointer = e.pointerId;
      if (s.kind === 'patch') {
        lasso = { img, pts: [p], closed: false };
      } else if (begin(img)) {
        last = p;
        queue = [p];
        schedule();
      } else pointer = null;
    };

    const move = (e: PointerEvent) => {
      const s = settingsRef.current;
      const p = canvas.getScenePoint(e);
      if (pointer === null) {
        if (e.pointerType === 'mouse' && s.kind !== 'patch' && e.target === canvas.upperCanvasEl) {
          hover = p;
          schedule();
        }
        return;
      }
      if (e.pointerId !== pointer) return;
      hover = p;
      if (drag) delta = p.subtract(drag);
      else if (s.kind === 'patch') lasso?.pts.push(p);
      else if (last) {
        const spacing = Math.max(1, (s.kind === 'heal' ? s.size : s.pupil) * 0.2);
        const dist = last.distanceFrom(p);
        const n = Math.floor(dist / spacing);
        for (let i = 1; i <= n; i++) queue.push(last.lerp(p, (i * spacing) / dist));
        if (n) last = queue[queue.length - 1];
      }
      schedule();
    };

    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      cancelAnimationFrame(raf);
      raf = 0;
      if (drag) {
        const moved = Math.hypot(delta.x, delta.y) > 2;
        if (moved) paintPatch(true);
        finish(moved);
        drag = null;
        lasso = null;
      } else if (settingsRef.current.kind === 'patch') {
        if (lasso && lasso.pts.length > 5) lasso.closed = true;
        else lasso = null;
      } else {
        flush();
        finish(true);
      }
      if (e.pointerType !== 'mouse') hover = null;
      overlay();
    };

    const swallow = (e: Event) => {
      if ('touches' in e && (e as TouchEvent).touches.length > 1) return; // keep pinch zoom
      e.stopPropagation();
    };

    const cursor = canvas.upperCanvasEl.style.cursor;
    canvas.upperCanvasEl.style.cursor = 'crosshair';
    wrapper.addEventListener('pointerdown', down, true);
    wrapper.addEventListener('mousedown', swallow, true);
    wrapper.addEventListener('touchstart', swallow, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', abort, true);
    return () => {
      wrapper.removeEventListener('pointerdown', down, true);
      wrapper.removeEventListener('mousedown', swallow, true);
      wrapper.removeEventListener('touchstart', swallow, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', abort, true);
      abort();
      canvas.upperCanvasEl.style.cursor = cursor;
    };
    // A tool or mode switch restarts the session, dropping any pending lasso.
  }, [active, settings.kind, settings.patchMode]);

  return {
    settings,
    message,
    needsRaster,
    rasterize,
    update: (p: Partial<RetouchSettings>) => {
      if (p.kind) setMessage(null);
      setSettings((s) => ({ ...s, ...p }));
    },
    close: () => dispatch({ type: 'CLOSE_PANEL' }),
  };
}
export type RetouchTool = ReturnType<typeof useRetouchTool>;

function isInside(p: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
