import { useCallback, useEffect, useRef, useState } from 'react';
import { Point, util, type FabricImage, type FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  MAX_COLOR_TOOL_PIXELS,
  applyColorOp,
  rgbToHex,
  type ColorEraserMode,
  type ColorOpParams,
} from '@/lib/colorReplace';
import {
  createLayerColorSession,
  sampleLayer,
  type LayerColorSession,
  type LayerSample,
} from '@/lib/colorLayers';

/** Tools that take over the canvas pointer: starting one leaves the Color Eraser. */
const INTERRUPTING_TOOLS = ['pen', 'brush', '3d'];

const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_MS = 700;
/** Forgiveness (CSS px) for tapping thin text and strokes. */
const NEAR_MISS_PX = 8;
const NO_MATCH = 'No matching color in this layer. Try raising Tolerance.';

type ImageSource = HTMLImageElement | HTMLCanvasElement;

export interface ColorEraserSettings {
  mode: ColorEraserMode;
  tolerance: number;
  softness: number;
  contiguous: boolean;
  replacement: string;
  shading: number;
  opacity: number;
}

export const DEFAULT_COLOR_ERASER_SETTINGS: ColorEraserSettings = {
  mode: 'erase',
  tolerance: 25,
  softness: 30,
  contiguous: false,
  replacement: '#00F5FF',
  shading: 70,
  opacity: 100,
};

export interface ColorEraserUiState {
  /** Sampled colour, or null until the user taps the canvas. */
  target: { hex: string } | null;
  /** A live (not yet applied) preview is showing. */
  dirty: boolean;
  message: string | null;
}

export interface ColorEraserTool {
  settings: ColorEraserSettings;
  ui: ColorEraserUiState;
  update: (patch: Partial<ColorEraserSettings>) => void;
  reset: () => void;
  apply: () => void;
  close: () => void;
}

interface Session {
  img: FabricImage;
  originalElement: ImageSource;
  prevSize: { width: number; height: number };
  width: number;
  height: number;
  base: Uint8ClampedArray;
  out: ImageData;
  work: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  seedX: number;
  seedY: number;
}

const imageOf = (obj: FabricObject | null | undefined): FabricImage | null =>
  obj && obj.type === 'image' ? (obj as FabricImage) : null;

const elementOf = (img: FabricImage): ImageSource | null => {
  const anyImg = img as unknown as { _originalElement?: ImageSource };
  return anyImg._originalElement ?? (img.getElement() as ImageSource | null);
};

const elementSize = (el: ImageSource) => ({
  width: (el as HTMLImageElement).naturalWidth || el.width,
  height: (el as HTMLImageElement).naturalHeight || el.height,
});

/** Maps a design-space point to a pixel of the image's own bitmap (crop aware). */
function pointToPixel(img: FabricImage, scene: Point, el: ImageSource) {
  const local = util.transformPoint(scene, util.invertTransform(img.calcTransformMatrix()));
  const lx = local.x + img.width / 2;
  const ly = local.y + img.height / 2;
  if (lx < 0 || ly < 0 || lx >= img.width || ly >= img.height) return null;
  const size = elementSize(el);
  const px = Math.floor(lx + (img.cropX || 0));
  const py = Math.floor(ly + (img.cropY || 0));
  if (px < 0 || py < 0 || px >= size.width || py >= size.height) return null;
  return { px, py };
}

function pixelAlpha(el: ImageSource, px: number, py: number): number {
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 255;
    ctx.drawImage(el, px, py, 1, 1, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[3];
  } catch {
    return 255;
  }
}

/**
 * Owns the Color Eraser / Replacer session at editor level so the same state
 * works in the desktop dock and the mobile tray.
 *
 * Preview strategy: the tapped image gets a temporary working <canvas> as its
 * element. That canvas reports the ORIGINAL pixels from toDataURL(), so no
 * history snapshot, autosave or tab capture can ever persist an unapplied
 * preview. Apply makes the working canvas permanent and records one undo step.
 *
 * Shapes, vectors, text and groups preview on their own paint values instead
 * (see lib/colorLayers), with the same guarantees.
 */
export function useColorEraserTool(controller: CanvasController, suspended: boolean): ColorEraserTool {
  const { state, dispatch } = useEditor();
  const [settings, setSettings] = useState<ColorEraserSettings>(DEFAULT_COLOR_ERASER_SETTINGS);
  const [ui, setUi] = useState<ColorEraserUiState>({ target: null, dirty: false, message: null });

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const sessionRef = useRef<Session | null>(null);
  const layerRef = useRef<LayerColorSession | null>(null);
  const rafRef = useRef<number | null>(null);

  const panelOpen = state.activePanel === 'colorEraser';
  const interrupted = INTERRUPTING_TOOLS.includes(state.activeTool);
  const wantActive = panelOpen && !suspended && !interrupted;
  const tapEnabled = wantActive && state.activeTool !== 'pan';
  const selected = controller.selectedObject;

  useEffect(() => {
    if (panelOpen && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [panelOpen, interrupted, dispatch]);

  const cancelRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const render = useCallback(() => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return;
    const layer = layerRef.current;
    if (layer) {
      const message = layer.render({ ...settingsRef.current }) ? null : NO_MATCH;
      setUi((prev) => (prev.message === message ? prev : { ...prev, message }));
      canvas.requestRenderAll();
      return;
    }
    const s = sessionRef.current;
    if (!s) return;
    const p = settingsRef.current;
    const params: ColorOpParams = { ...p };
    applyColorOp(s.base, s.out.data, s.width, s.height, s.seedX, s.seedY, params);
    s.ctx.putImageData(s.out, 0, 0);
    s.img.dirty = true;
    if (s.img.filters && s.img.filters.length > 0) s.img.applyFilters();
    canvas.requestRenderAll();
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      render();
    });
  }, [render]);

  /** Drops the preview and puts the untouched original layer back. */
  const discard = useCallback((restore: boolean) => {
    cancelRaf();
    const s = sessionRef.current;
    sessionRef.current = null;
    const layer = layerRef.current;
    layerRef.current = null;
    if (layer) {
      layer.restore();
      controllerRef.current.getCanvas()?.requestRenderAll();
    }
    if (s && restore) {
      const canvas = controllerRef.current.getCanvas();
      if (canvas && canvas.getObjects().includes(s.img)) {
        s.img.setElement(s.originalElement, s.prevSize);
        s.img.dirty = true;
        canvas.requestRenderAll();
      }
    }
    setUi((prev) => (prev.target || prev.dirty ? { ...prev, target: null, dirty: false } : prev));
  }, []);

  const startOrRetarget = useCallback((img: FabricImage, el: ImageSource, px: number, py: number) => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return;
    let s = sessionRef.current;
    if (layerRef.current || (s && s.img !== img)) {
      discard(true);
      s = null;
    }
    if (!s) {
      const size = elementSize(el);
      if (size.width * size.height > MAX_COLOR_TOOL_PIXELS) {
        setUi((p) => ({ ...p, message: 'This image is too large for the color tool. Crop or downscale it first.' }));
        return;
      }
      let base: Uint8ClampedArray;
      let work: HTMLCanvasElement;
      let ctx: CanvasRenderingContext2D | null;
      try {
        const tmp = document.createElement('canvas');
        tmp.width = size.width;
        tmp.height = size.height;
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        if (!tctx) throw new Error('no 2d context');
        tctx.drawImage(el, 0, 0);
        base = new Uint8ClampedArray(tctx.getImageData(0, 0, size.width, size.height).data);
        work = document.createElement('canvas');
        work.width = size.width;
        work.height = size.height;
        ctx = work.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('no 2d context');
      } catch {
        setUi((p) => ({ ...p, message: 'This image cannot be read (cross-origin source). Re-import it from your device.' }));
        return;
      }
      // Serialisation (history, autosave, tab capture) must keep seeing the
      // original pixels until Apply removes this override.
      let originalSrc: string | null = null;
      (work as unknown as { toDataURL: () => string }).toDataURL = () => {
        if (originalSrc === null) {
          originalSrc = el instanceof HTMLCanvasElement ? el.toDataURL() : el.src;
        }
        return originalSrc;
      };
      const prevSize = { width: img.width, height: img.height };
      s = {
        img,
        originalElement: el,
        prevSize,
        width: size.width,
        height: size.height,
        base,
        out: ctx.createImageData(size.width, size.height),
        work,
        ctx,
        seedX: px,
        seedY: py,
      };
      ctx.putImageData(new ImageData(new Uint8ClampedArray(base), size.width, size.height), 0, 0);
      img.setElement(work, prevSize);
      sessionRef.current = s;
    }
    s.seedX = px;
    s.seedY = py;
    const i = (py * s.width + px) * 4;
    const hex = rgbToHex(s.base[i], s.base[i + 1], s.base[i + 2]);
    if (canvas.getActiveObject() !== img) canvas.setActiveObject(img);
    setUi({ target: { hex }, dirty: true, message: null });
    render();
  }, [discard, render]);

  const startLayer = useCallback((obj: FabricObject, sample: LayerSample) => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return;
    if (sessionRef.current || (layerRef.current && layerRef.current.root !== obj)) discard(true);
    const text = obj as FabricObject & { isEditing?: boolean; exitEditing?: () => void };
    if (text.isEditing) text.exitEditing?.();
    if (canvas.getActiveObject() !== obj) canvas.setActiveObject(obj);
    if (layerRef.current) layerRef.current.retarget(sample);
    else layerRef.current = createLayerColorSession(obj, sample);
    setUi({ target: { hex: rgbToHex(...sample.rgb) }, dirty: true, message: null });
    render();
  }, [discard, render]);

  const handleTap = useCallback((e: PointerEvent) => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return;
    const scene = canvas.getScenePoint(e);
    const usable = (o: FabricObject) => {
      const flags = o as FabricObject & { _isPenAux?: boolean; _isAuxLayer?: boolean };
      return o.visible && o.selectable !== false && !flags._isPenAux && !flags._isAuxLayer;
    };
    const active = canvas.getActiveObject();
    const objs = canvas.getObjects();
    const candidates = [...objs].reverse().filter((o) => o !== active);
    if (active && objs.includes(active)) candidates.unshift(active);

    // Sample original colours, not the live preview.
    layerRef.current?.suspend();

    // Exact hits first; then allow a near miss on thin glyphs and strokes.
    for (const radius of [0, NEAR_MISS_PX]) {
      for (const obj of candidates) {
        if (!usable(obj)) continue;
        const img = imageOf(obj);
        if (!img) {
          const sample = sampleLayer(canvas, obj, scene, radius);
          if (!sample) continue;
          startLayer(obj, sample);
          return;
        }
        if (radius) continue;
        const el = elementOf(img);
        if (!el) continue;
        const hit = pointToPixel(img, scene, el);
        if (!hit) continue;
        // Sample the untouched bitmap; transparent pixels fall through to the layer below.
        const s = sessionRef.current;
        const alpha = s && s.img === img ? s.base[(hit.py * s.width + hit.px) * 4 + 3] : pixelAlpha(el, hit.px, hit.py);
        if (alpha <= 8) continue;
        startOrRetarget(img, s && s.img === img ? s.originalElement : el, hit.px, hit.py);
        return;
      }
    }

    // Empty space: keep whatever preview was showing.
    if (layerRef.current) render();
  }, [startOrRetarget, startLayer, render]);

  // Tap interception: while the tool is armed the canvas belongs to it.
  useEffect(() => {
    if (!tapEnabled) return;
    const canvas = controllerRef.current.getCanvas();
    const wrapper = canvas?.wrapperEl;
    if (!canvas || !wrapper) return;

    const prevCursors = {
      def: canvas.defaultCursor,
      hover: canvas.hoverCursor,
      move: canvas.moveCursor,
    };
    canvas.defaultCursor = 'crosshair';
    canvas.hoverCursor = 'crosshair';
    canvas.moveCursor = 'crosshair';
    canvas.upperCanvasEl.style.cursor = 'crosshair';

    const pointers = new Map<number, { x: number; y: number; t: number }>();
    let multi = false;
    const onDown = (e: PointerEvent) => {
      e.stopPropagation(); // keep Fabric from selecting / dragging while sampling
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      if (pointers.size > 1) multi = true;
    };
    const swallow = (e: Event) => e.stopPropagation();
    const onUp = (e: PointerEvent) => {
      const start = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        const wasMulti = multi;
        multi = false;
        if (start && !wasMulti
          && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= TAP_MAX_MOVE_PX
          && performance.now() - start.t <= TAP_MAX_MS) {
          handleTap(e);
        }
      }
    };
    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) multi = false;
    };
    const onRemoved = (opt: { target?: FabricObject }) => {
      const s = sessionRef.current;
      if ((s && opt.target === s.img) || opt.target === layerRef.current?.root) discard(false);
    };

    wrapper.addEventListener('pointerdown', onDown, true);
    wrapper.addEventListener('mousedown', swallow, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    canvas.on('object:removed', onRemoved);
    return () => {
      wrapper.removeEventListener('pointerdown', onDown, true);
      wrapper.removeEventListener('mousedown', swallow, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      canvas.off('object:removed', onRemoved);
      canvas.defaultCursor = prevCursors.def;
      canvas.hoverCursor = prevCursors.hover;
      canvas.moveCursor = prevCursors.move;
      canvas.upperCanvasEl.style.cursor = '';
    };
  }, [tapEnabled, handleTap, discard]);

  // Leaving the tool (panel closed, tool switched, modal opened) drops any unapplied preview.
  useEffect(() => {
    if (!wantActive) {
      discard(true);
      setUi((p) => (p.message ? { ...p, message: null } : p));
    }
  }, [wantActive, discard]);

  // Deselecting / selecting something else also ends the pending preview.
  useEffect(() => {
    const previewed = sessionRef.current?.img ?? layerRef.current?.root;
    if (previewed && selected !== previewed) discard(true);
  }, [selected, discard]);

  // Editor unmount: never leave a working canvas behind.
  useEffect(() => () => {
    cancelRaf();
    layerRef.current?.restore();
    layerRef.current = null;
    const s = sessionRef.current;
    sessionRef.current = null;
    const canvas = controllerRef.current.getCanvas();
    if (s && canvas && canvas.getObjects().includes(s.img)) {
      s.img.setElement(s.originalElement, s.prevSize);
    }
  }, []);

  const update = useCallback((patch: Partial<ColorEraserSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    if (sessionRef.current || layerRef.current) scheduleRender();
  }, [scheduleRender]);

  const reset = useCallback(() => {
    discard(true);
    setUi({ target: null, dirty: false, message: null });
  }, [discard]);

  const apply = useCallback(() => {
    const s = sessionRef.current;
    const layer = layerRef.current;
    const canvas = controllerRef.current.getCanvas();
    const previewed = s?.img ?? layer?.root;
    if (!canvas || !previewed || !canvas.getObjects().includes(previewed)) return;
    cancelRaf();
    if (layer) {
      // Nothing matched: keep the session so Tolerance can still be adjusted.
      const changed = layer.render({ ...settingsRef.current });
      canvas.requestRenderAll();
      if (!changed) {
        setUi((p) => ({ ...p, message: NO_MATCH }));
        return;
      }
      layer.commit();
      layerRef.current = null;
    } else if (s) {
      render();
      delete (s.work as unknown as { toDataURL?: unknown }).toDataURL; // real pixels from now on
      sessionRef.current = null;
    }
    controllerRef.current.pushUndoNow();
    controllerRef.current.syncObjects();
    setUi({ target: null, dirty: false, message: 'Applied. Tap another color to keep going.' });
  }, [render]);

  const close = useCallback(() => {
    discard(true);
    dispatch({ type: 'CLOSE_PANEL' });
  }, [discard, dispatch]);

  return { settings, ui, update, reset, apply, close };
}
