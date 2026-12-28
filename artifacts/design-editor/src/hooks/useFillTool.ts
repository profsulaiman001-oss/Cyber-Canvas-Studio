import { useEffect, useRef, useState } from 'react';
import { FabricImage, Point, util } from 'fabric';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { MAX_COLOR_TOOL_PIXELS } from '@/lib/colorReplace';
import { fillMask, paintGradient, type GradientType } from '@/lib/fill';

export type FillKind = 'gradient' | 'bucket';
type Source = HTMLImageElement | HTMLCanvasElement;

const elementOf = (img: FabricImage) =>
  ((img as unknown as { _originalElement?: Source })._originalElement ?? img.getElement()) as Source;

const toPixel = (img: FabricImage, p: Point) => {
  const l = util.transformPoint(p, util.invertTransform(img.calcTransformMatrix()));
  return { x: l.x + img.width / 2 + (img.cropX || 0), y: l.y + img.height / 2 + (img.cropY || 0) };
};
const cropOf = (img: FabricImage) => ({
  x: Math.round(img.cropX || 0), y: Math.round(img.cropY || 0),
  width: Math.round(img.width), height: Math.round(img.height),
});
const canvasOf = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height });

export function useFillTool(controller: CanvasController, suspended: boolean, rasterize: () => Promise<void>) {
  const { state, dispatch } = useEditor();
  const [settings, setSettings] = useState({
    kind: 'gradient' as FillKind,
    type: 'linear' as GradientType,
    start: state.brushColor,
    end: '#7C3AED',
    color: null as string | null, // null follows the foreground colour
    tolerance: 32,
    contiguous: true,
    blend: 'source-over' as GlobalCompositeOperation,
    opacity: 100,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const color = settings.color ?? state.brushColor;
  const settingsRef = useRef({ ...settings, color });
  settingsRef.current = { ...settings, color };
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const busyRef = useRef(false);

  const open = state.activePanel === 'fill';
  const interrupted = ['pen', 'brush', '3d'].includes(state.activeTool);
  const active = open && !suspended && !interrupted && state.activeTool !== 'pan';

  useEffect(() => {
    if (open && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [open, interrupted, dispatch]);

  const needsRaster = !!controller.selectedObject && controller.selectedObject.type !== 'image';

  useEffect(() => {
    if (!active) return;
    const canvas = controllerRef.current.getCanvas();
    const wrapper = canvas?.wrapperEl;
    if (!canvas || !wrapper) return;
    let drag: { id: number; img: FabricImage; a: Point; b: Point } | null = null;

    const hit = (p: Point): FabricImage | null => {
      const current = canvas.getActiveObject();
      const list = [...canvas.getObjects()].reverse();
      if (current) list.unshift(current);
      for (const o of list) {
        if (!o.visible || o.selectable === false) continue;
        if (o.type === 'image') {
          const img = o as FabricImage;
          const q = toPixel(img, p), c = cropOf(img);
          if (q.x >= c.x && q.y >= c.y && q.x < c.x + c.width && q.y < c.y + c.height) return img;
        } else if (o.containsPoint(p)) {
          canvas.setActiveObject(o);
          canvas.requestRenderAll();
          setMessage('This layer isn’t a raster layer. Select an image layer, or rasterize this one.');
          return null;
        }
      }
      setMessage('Select a raster/image layer to fill.');
      return null;
    };

    /** Runs `paint` on a copy of the layer and commits it as one undo step. */
    const commit = async (img: FabricImage, paint: (work: HTMLCanvasElement) => void | Promise<void>) => {
      const original = elementOf(img);
      const w = (original as HTMLImageElement).naturalWidth || original.width;
      const h = (original as HTMLImageElement).naturalHeight || original.height;
      if (w * h > MAX_COLOR_TOOL_PIXELS) return setMessage('This image is too large to fill. Crop or downscale it first.');
      busyRef.current = true;
      setBusy(true);
      setMessage(null);
      try {
        const work = canvasOf(w, h);
        const ctx = work.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(original, 0, 0);
        ctx.getImageData(0, 0, 1, 1); // throws if cross-origin
        await paint(work);
        // The layer may have been deleted, undone or replaced while filling.
        if (!canvas.getObjects().includes(img) || elementOf(img) !== original) return;
        controllerRef.current.pushUndoNow();
        let src: string | null = null;
        work.toDataURL = () => (src ??= HTMLCanvasElement.prototype.toDataURL.call(work));
        img.setElement(work, { width: img.width, height: img.height });
        img.dirty = true;
        if (img.filters?.length) img.applyFilters();
        canvas.setActiveObject(img);
        canvas.requestRenderAll();
        controllerRef.current.pushUndoNow();
        controllerRef.current.syncObjects();
      } catch {
        setMessage('Couldn’t fill this layer. Re-import the image and try again.');
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    };

    const blendOnto = (work: HTMLCanvasElement, layer: HTMLCanvasElement, x = 0, y = 0) => {
      const ctx = work.getContext('2d')!;
      ctx.save();
      ctx.globalAlpha = settingsRef.current.opacity / 100;
      ctx.globalCompositeOperation = settingsRef.current.blend;
      ctx.drawImage(layer, x, y);
      ctx.restore();
    };

    const gradient = (img: FabricImage, a: Point, b: Point) => commit(img, (work) => {
      const s = settingsRef.current;
      const layer = canvasOf(work.width, work.height);
      const o = toPixel(img, new Point(0, 0));
      const x = toPixel(img, new Point(1, 0));
      const y = toPixel(img, new Point(0, 1));
      paintGradient(layer.getContext('2d')!, s.type, a, b, s.start, s.end,
        [x.x - o.x, x.y - o.y, y.x - o.x, y.y - o.y, o.x, o.y], cropOf(img));
      blendOnto(work, layer);
    });

    const bucket = (img: FabricImage, p: Point) => commit(img, async (work) => {
      const s = settingsRef.current;
      const c = cropOf(img);
      const q = toPixel(img, p);
      const pixels = work.getContext('2d')!.getImageData(c.x, c.y, c.width, c.height);
      const clamp = (v: number, max: number) => Math.min(max - 1, Math.max(0, Math.floor(v)));
      const mask = await fillMask(pixels.data, c.width, c.height,
        clamp(q.x - c.x, c.width), clamp(q.y - c.y, c.height), s.tolerance, s.contiguous);
      const layer = canvasOf(c.width, c.height);
      const ctx = layer.getContext('2d')!;
      ctx.fillStyle = s.color;
      ctx.fillRect(0, 0, c.width, c.height);
      const fill = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < mask.length; i++) if (!mask[i]) fill.data[i * 4 + 3] = 0;
      ctx.putImageData(fill, 0, 0);
      blendOnto(work, layer, c.x, c.y);
    });

    const clear = () => canvas.clearContext(canvas.contextTop);
    const guide = () => {
      clear();
      if (!drag || settingsRef.current.kind !== 'gradient') return;
      const ctx = canvas.contextTop;
      const vt = canvas.viewportTransform;
      const a = drag.a.transform(vt), b = drag.b.transform(vt);
      ctx.save();
      for (const [stroke, width] of [['rgba(0,0,0,0.6)', 3.5], ['#00F5FF', 1.5]] as const) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    const abort = () => { drag = null; clear(); };

    const down = (e: PointerEvent) => {
      e.stopPropagation();
      if (e.button > 0) return;
      if (drag) return abort(); // second finger cancels
      if (busyRef.current) return;
      const p = canvas.getScenePoint(e);
      const img = hit(p);
      if (img) drag = { id: e.pointerId, img, a: p, b: p };
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== drag?.id) return;
      drag.b = canvas.getScenePoint(e);
      guide();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== drag?.id) return;
      const { img, a } = drag;
      const b = canvas.getScenePoint(e);
      abort();
      const moved = a.distanceFrom(b) * canvas.viewportTransform[0];
      if (settingsRef.current.kind === 'bucket') {
        if (moved < 10) void bucket(img, a);
      } else if (moved >= 3) void gradient(img, a, b);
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
  }, [active, settings.kind]);

  return {
    settings: { ...settings, color },
    message,
    busy,
    needsRaster,
    rasterize: async () => { await rasterize(); setMessage(null); },
    update: (p: Partial<typeof settings>) => {
      if (p.kind) setMessage(null);
      setSettings((s) => ({ ...s, ...p }));
    },
    close: () => dispatch({ type: 'CLOSE_PANEL' }),
  };
}
export type FillTool = ReturnType<typeof useFillTool>;
