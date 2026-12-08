import { useCallback, useEffect, useRef, useState } from 'react';
import { Point, util, type FabricImage, type FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  createBackgroundRemover,
  type BgRemoveParams,
  type BgRemoveResult,
  type BgSample,
} from '@/lib/backgroundRemoval';
import BgWorker from '@/lib/backgroundRemoval.worker.ts?worker&inline';

/** Largest source bitmap the tool edits; protects low-memory Android WebViews. */
const MAX_SOURCE_PIXELS = 16_000_000;
/** The matte is computed at this size at most, then scaled onto the full image. */
const MAX_WORK_PIXELS = 1_400_000;
const INTERRUPTING_TOOLS = ['pen', 'brush', '3d'];
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_MS = 700;

type ImageSource = HTMLImageElement | HTMLCanvasElement;

export const DEFAULT_BG_PARAMS: BgRemoveParams = {
  mode: 'auto',
  sensitivity: 30,
  feather: 20,
  refine: 35,
};

export interface BackgroundRemoverTool {
  params: BgRemoveParams;
  /** An image is selected and being previewed. */
  hasImage: boolean;
  /** The preview is being computed or the result is being saved. */
  busy: boolean;
  /** The preview removes something and can be applied. */
  canApply: boolean;
  sampleCount: number;
  message: string | null;
  update: (patch: Partial<BgRemoveParams>) => void;
  reset: () => void;
  apply: () => Promise<void>;
  cancel: () => void;
}

interface Session {
  img: FabricImage;
  original: ImageSource;
  size: { width: number; height: number };
  /** Visible (cropped) part of the source bitmap. */
  crop: { x: number; y: number; width: number; height: number };
  preview: HTMLCanvasElement;
  maskCanvas: HTMLCanvasElement;
  edgeCanvas: HTMLCanvasElement;
  pixels: Uint8ClampedArray;
  worker: Worker | null;
  local: ReturnType<typeof createBackgroundRemover> | null;
  samples: BgSample[];
  running: boolean;
  /** Settings changed while a run was in flight. */
  stale: boolean;
  applying: boolean;
}

interface UiState {
  hasImage: boolean;
  busy: boolean;
  canApply: boolean;
  sampleCount: number;
  message: string | null;
}

const IDLE: UiState = { hasImage: false, busy: false, canApply: false, sampleCount: 0, message: null };

const elementOf = (img: FabricImage): ImageSource | null => {
  const anyImg = img as unknown as { _originalElement?: ImageSource };
  return anyImg._originalElement ?? (img.getElement() as ImageSource | null);
};

const makeCanvas = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

const context = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return ctx;
};

/** Encodes asynchronously so a large result does not freeze the UI. */
const encodeToImage = (canvas: HTMLCanvasElement) => new Promise<HTMLImageElement>((resolve, reject) => {
  canvas.toBlob((blob) => {
    if (!blob) { reject(new Error('Encoding failed')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Encoding failed'));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Decoding failed'));
      image.src = reader.result as string;
    };
    reader.readAsDataURL(blob);
  }, 'image/png');
});

/**
 * Editor-level Background Remover session, shared by the mobile strip and the
 * desktop dock.
 *
 * While previewing, the image draws from a temporary canvas whose toDataURL()
 * returns the ORIGINAL pixels, so history, autosave and document tabs never
 * persist an unapplied preview. Apply swaps in the result as one undo step.
 */
export function useBackgroundRemoverTool(controller: CanvasController, suspended: boolean): BackgroundRemoverTool {
  const { state, dispatch } = useEditor();
  const [params, setParams] = useState<BgRemoveParams>(DEFAULT_BG_PARAMS);
  const [ui, setUi] = useState<UiState>(IDLE);

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const sessionRef = useRef<Session | null>(null);

  const panelOpen = state.activePanel === 'backgroundRemover';
  const interrupted = INTERRUPTING_TOOLS.includes(state.activeTool);
  const wantActive = panelOpen && !suspended && !interrupted;
  const tapEnabled = wantActive && params.mode === 'tap' && state.activeTool !== 'pan' && ui.hasImage;
  const selected = controller.selectedObject;

  useEffect(() => {
    if (panelOpen && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [panelOpen, interrupted, dispatch]);

  const refresh = (img: FabricImage, element: ImageSource, size: Session['size']) => {
    // setElement drops cached textures and re-applies any Adjust filters.
    img.setElement(element, size);
    img.dirty = true;
    controllerRef.current.getCanvas()?.requestRenderAll();
  };

  const discard = useCallback(() => {
    const s = sessionRef.current;
    sessionRef.current = null;
    if (s) {
      s.worker?.terminate();
      refresh(s.img, s.original, s.size);
    }
    setUi(IDLE);
  }, []);

  const paint = (s: Session, result: BgRemoveResult) => {
    const { width, height } = s.maskCanvas;
    context(s.maskCanvas).putImageData(new ImageData(new Uint8ClampedArray(result.mask), width, height), 0, 0);
    context(s.edgeCanvas).putImageData(new ImageData(new Uint8ClampedArray(result.edge), width, height), 0, 0);
    const ctx = context(s.preview);
    const { x, y, width: cw, height: ch } = s.crop;
    ctx.clearRect(0, 0, s.preview.width, s.preview.height);
    ctx.drawImage(s.original, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cw, ch);
    ctx.clip();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(s.edgeCanvas, x, y, cw, ch);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(s.maskCanvas, x, y, cw, ch);
    ctx.restore();
    refresh(s.img, s.preview, s.size);
  };

  const compute = useCallback(function compute(s: Session) {
    if (sessionRef.current !== s || s.applying) return;
    if (s.running) { s.stale = true; return; }
    s.running = true;
    s.stale = false;
    setUi((p) => ({ ...p, busy: true, canApply: false }));

    const finish = (result: BgRemoveResult) => {
      if (sessionRef.current !== s) return;
      s.running = false;
      paint(s, result);
      if (s.stale) { compute(s); return; }
      const waiting = paramsRef.current.mode === 'tap' && s.samples.length === 0;
      const nothing = result.removed < 0.001;
      setUi({
        hasImage: true,
        busy: false,
        canApply: !nothing,
        sampleCount: s.samples.length,
        message: waiting ? 'Tap the background colour on the image.'
          : nothing ? 'Nothing matched. Raise Sensitivity or try Tap Color Sample.'
          : result.removed > 0.97 ? 'Almost everything was removed. Lower Sensitivity.'
          : null,
      });
    };

    const runLocally = () => {
      // Fallback for WebViews that refuse to start the worker.
      setTimeout(() => {
        if (sessionRef.current !== s) return;
        s.local ??= createBackgroundRemover(s.pixels, s.maskCanvas.width, s.maskCanvas.height);
        finish(s.local(paramsRef.current, s.samples));
      }, 16);
    };

    if (!s.worker) { runLocally(); return; }
    s.worker.onmessage = (e: MessageEvent<BgRemoveResult>) => finish(e.data);
    s.worker.onerror = () => {
      s.worker?.terminate();
      s.worker = null;
      runLocally();
    };
    s.worker.postMessage({ type: 'run', params: paramsRef.current, samples: s.samples });
  }, []);

  const start = useCallback((img: FabricImage) => {
    const original = elementOf(img);
    if (!original) return;
    const sourceW = (original as HTMLImageElement).naturalWidth || original.width;
    const sourceH = (original as HTMLImageElement).naturalHeight || original.height;
    if (sourceW * sourceH > MAX_SOURCE_PIXELS) {
      setUi({ ...IDLE, message: 'This image is too large. Crop or downscale it first.' });
      return;
    }
    try {
      const x = Math.max(0, Math.round(img.cropX || 0));
      const y = Math.max(0, Math.round(img.cropY || 0));
      const crop = {
        x,
        y,
        width: Math.max(1, Math.min(sourceW - x, Math.round(img.width))),
        height: Math.max(1, Math.min(sourceH - y, Math.round(img.height))),
      };
      const scale = Math.min(1, Math.sqrt(MAX_WORK_PIXELS / (crop.width * crop.height)));
      const width = Math.max(1, Math.round(crop.width * scale));
      const height = Math.max(1, Math.round(crop.height * scale));
      const small = makeCanvas(width, height);
      const smallCtx = context(small);
      smallCtx.drawImage(original, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
      const pixels = smallCtx.getImageData(0, 0, width, height).data;

      const preview = makeCanvas(sourceW, sourceH);
      context(preview).drawImage(original, 0, 0);
      let originalSrc: string | null = null;
      (preview as unknown as { toDataURL: () => string }).toDataURL = () => {
        originalSrc ??= original instanceof HTMLCanvasElement ? original.toDataURL() : original.src;
        return originalSrc;
      };

      let worker: Worker | null = null;
      try {
        worker = new BgWorker();
        worker.postMessage({ type: 'load', data: pixels, width, height });
      } catch {
        worker = null;
      }

      const session: Session = {
        img,
        original,
        size: { width: img.width, height: img.height },
        crop,
        preview,
        maskCanvas: makeCanvas(width, height),
        edgeCanvas: makeCanvas(width, height),
        pixels,
        worker,
        local: null,
        samples: [],
        running: false,
        stale: false,
        applying: false,
      };
      sessionRef.current = session;
      setUi({ ...IDLE, hasImage: true, busy: true });
      compute(session);
    } catch {
      setUi({ ...IDLE, message: 'This image cannot be read. Re-import it from your device.' });
    }
  }, [compute]);

  // Follow the selection while the tool is open; restore the original otherwise.
  useEffect(() => {
    const canvas = controllerRef.current.getCanvas();
    const img = wantActive && selected?.type === 'image' && canvas?.getObjects().includes(selected)
      ? (selected as FabricImage)
      : null;
    if (img && sessionRef.current?.img === img) return;
    discard();
    if (img) start(img);
  }, [wantActive, selected, start, discard]);

  // Deleted, cut, or replaced by undo/redo or a tab switch.
  useEffect(() => {
    const canvas = controllerRef.current.getCanvas();
    if (!panelOpen || !canvas) return;
    const onRemoved = (e: { target?: FabricObject }) => {
      if (sessionRef.current && e.target === sessionRef.current.img) discard();
    };
    canvas.on('object:removed', onRemoved);
    return () => { canvas.off('object:removed', onRemoved); };
  }, [panelOpen, discard]);

  useEffect(() => discard, [discard]);

  const addSample = useCallback((e: PointerEvent) => {
    const s = sessionRef.current;
    const canvas = controllerRef.current.getCanvas();
    if (!s || !canvas || s.applying) return;
    const local = util.transformPoint(
      canvas.getScenePoint(e) as Point,
      util.invertTransform(s.img.calcTransformMatrix()),
    );
    const u = local.x / s.img.width + 0.5;
    const v = local.y / s.img.height + 0.5;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) {
      setUi((p) => ({ ...p, message: 'Tap inside the selected image.' }));
      return;
    }
    const x = Math.floor(u * s.maskCanvas.width);
    const y = Math.floor(v * s.maskCanvas.height);
    if (s.pixels[(y * s.maskCanvas.width + x) * 4 + 3] < 8) return;
    s.samples = [...s.samples, { x, y }].slice(-8);
    setUi((p) => ({ ...p, sampleCount: s.samples.length, message: null }));
    compute(s);
  }, [compute]);

  // In Tap Color Sample mode a tap picks a colour instead of selecting/dragging.
  useEffect(() => {
    if (!tapEnabled) return;
    const canvas = controllerRef.current.getCanvas();
    const wrapper = canvas?.wrapperEl;
    if (!canvas || !wrapper) return;
    canvas.upperCanvasEl.style.cursor = 'crosshair';

    const pointers = new Map<number, { x: number; y: number; t: number }>();
    let multi = false;
    const onDown = (e: PointerEvent) => {
      e.stopPropagation();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      if (pointers.size > 1) multi = true;
    };
    const swallow = (e: Event) => e.stopPropagation();
    const onUp = (e: PointerEvent) => {
      const down = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size > 0) return;
      const wasMulti = multi;
      multi = false;
      if (down && !wasMulti
        && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= TAP_MAX_MOVE_PX
        && performance.now() - down.t <= TAP_MAX_MS) addSample(e);
    };
    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) multi = false;
    };
    wrapper.addEventListener('pointerdown', onDown, true);
    wrapper.addEventListener('mousedown', swallow, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      wrapper.removeEventListener('pointerdown', onDown, true);
      wrapper.removeEventListener('mousedown', swallow, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      canvas.upperCanvasEl.style.cursor = '';
    };
  }, [tapEnabled, addSample]);

  const update = useCallback((patch: Partial<BgRemoveParams>) => {
    const next = { ...paramsRef.current, ...patch };
    paramsRef.current = next;
    setParams(next);
    if (sessionRef.current) compute(sessionRef.current);
  }, [compute]);

  /** Default settings, no tapped colours, preview recomputed from the original. */
  const reset = useCallback(() => {
    if (sessionRef.current) sessionRef.current.samples = [];
    setUi((p) => ({ ...p, sampleCount: 0 }));
    update({ ...DEFAULT_BG_PARAMS, mode: paramsRef.current.mode });
  }, [update]);

  const apply = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || s.running || s.applying) return;
    s.applying = true;
    setUi((p) => ({ ...p, busy: true, canApply: false }));
    try {
      const result = await encodeToImage(s.preview);
      if (sessionRef.current !== s) return; // cancelled while encoding
      sessionRef.current = null;
      s.worker?.terminate();
      refresh(s.img, result, s.size);
      controllerRef.current.pushUndoNow();
      controllerRef.current.syncObjects();
      setUi(IDLE);
      dispatch({ type: 'CLOSE_PANEL' });
    } catch {
      s.applying = false;
      setUi((p) => ({ ...p, busy: false, canApply: true, message: 'Could not save the result. Try a smaller image.' }));
    }
  }, [dispatch]);

  const cancel = useCallback(() => {
    discard();
    dispatch({ type: 'CLOSE_PANEL' });
  }, [discard, dispatch]);

  return { params, ...ui, update, reset, apply, cancel };
}
