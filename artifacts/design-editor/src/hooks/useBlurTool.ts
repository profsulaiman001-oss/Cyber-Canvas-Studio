import { useCallback, useEffect, useRef, useState } from 'react';
import { Point, util, type FabricImage, type FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  DEFAULT_FOCUS,
  FOCUS_LEVELS,
  FOCUS_PREVIEW_PIXELS,
  MAX_BLUR_TOOL_PIXELS,
  MAX_SIZE,
  MAX_TRANSITION,
  MIN_SIZE,
  applyLevel,
  blurredPremult,
  buildAmountMap,
  gaussianBlurPremult,
  premultiplyInPlace,
  readPixels,
  stampBlur,
  toImageData,
  transitionOf,
  unpremultiplyInPlace,
  type FocusGeometry,
  type FocusShape,
  type RegionMap,
} from '@/lib/blurEngine';

/** Tools that take over the canvas pointer: starting one leaves the Blur tool. */
const INTERRUPTING_TOOLS = ['pen', 'brush', '3d'];

const ACCENT = '#00F5FF';
const HINT_NOT_RASTER = 'Select an image layer or rasterize first';
const NEED_IMAGE = 'Select an image layer to use Focus Blur';

export type BlurMode = 'brush' | 'focus';

export interface BlurSettings {
  mode: BlurMode;
  /** Brush diameter in design px. */
  size: number;
  /** Brush strength, percent. */
  strength: number;
  /** Brush hardness, percent (0 = soft round, 100 = hard round). */
  hardness: number;
  shape: FocusShape;
  /** Focus blur radius, px. */
  radius: number;
  /** Focus transition, percent. */
  feather: number;
  /** Blur inside the focus area instead of outside. */
  invert: boolean;
}

export const DEFAULT_BLUR_SETTINGS: BlurSettings = {
  mode: 'brush',
  size: 40,
  strength: 50,
  hardness: 50,
  shape: 'radial',
  radius: 16,
  feather: 50,
  invert: false,
};

export const BLUR_LIMITS = {
  size: { min: 5, max: 150 },
  strength: { min: 1, max: 100 },
  hardness: { min: 0, max: 100 },
  radius: { min: 0, max: 50 },
  feather: { min: 0, max: 100 },
} as const;

export interface BlurUiState {
  message: string | null;
  /** Focus mode has a live preview on a selected image. */
  ready: boolean;
  /** Apply is running. */
  busy: boolean;
}

export interface BlurTool {
  settings: BlurSettings;
  ui: BlurUiState;
  update: (patch: Partial<BlurSettings>) => void;
  reset: () => void;
  apply: () => void;
  close: () => void;
}

type ImageSource = HTMLImageElement | HTMLCanvasElement;
type HookedCanvas = HTMLCanvasElement & { __spxInvalidate?: () => void };

interface FocusSession {
  img: FabricImage;
  originalElement: ImageSource;
  prevSize: { width: number; height: number };
  W: number;
  H: number;
  map: RegionMap;
  /** Proxy (preview) size and scale. */
  pw: number;
  ph: number;
  p: number;
  base: Uint8ClampedArray;
  out: Uint8ClampedArray;
  levels: Uint8ClampedArray[] | null;
  levelKey: string;
  work: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  pc: HTMLCanvasElement;
  mc: HTMLCanvasElement;
  maskImg: ImageData;
}

interface BrushSession {
  img: FabricImage;
  work: HookedCanvas;
  ctx: CanvasRenderingContext2D;
  scratch: { small: HTMLCanvasElement; patch: HTMLCanvasElement; mask: HTMLCanvasElement };
}

const make = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });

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

/** Averaged design-px per bitmap-px of the layer (handles scaled / zoomed images). */
const layerScale = (img: FabricImage): number => {
  const s = img.getObjectScaling();
  return Math.max(1e-3, Math.sqrt(Math.abs(s.x * s.y)));
};

/** Scene point -> pixel of the image's own bitmap (unclamped, crop aware). */
function sceneToBitmap(img: FabricImage, scene: Point) {
  const local = util.transformPoint(scene, util.invertTransform(img.calcTransformMatrix()));
  return { x: local.x + img.width / 2 + (img.cropX || 0), y: local.y + img.height / 2 + (img.cropY || 0) };
}

function sceneToRegion(img: FabricImage, scene: Point) {
  const local = util.transformPoint(scene, util.invertTransform(img.calcTransformMatrix()));
  return { x: local.x + img.width / 2, y: local.y + img.height / 2 };
}

function regionToScene(img: FabricImage, rx: number, ry: number): Point {
  return util.transformPoint(new Point(rx - img.width / 2, ry - img.height / 2), img.calcTransformMatrix());
}

function pixelAlphaAt(img: FabricImage, scene: Point): number {
  const el = elementOf(img);
  if (!el) return 0;
  const b = sceneToBitmap(img, scene);
  const r = sceneToRegion(img, scene);
  if (r.x < 0 || r.y < 0 || r.x >= img.width || r.y >= img.height) return -1;
  try {
    const c = make(1, 1);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 255;
    ctx.drawImage(el, Math.floor(b.x), Math.floor(b.y), 1, 1, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[3];
  } catch {
    return 255;
  }
}

/** Remembers the encoded PNG so repeated history snapshots don't re-encode a big bitmap. */
function installDataUrlCache(c: HookedCanvas) {
  const native = HTMLCanvasElement.prototype.toDataURL;
  let cached: string | null = null;
  (c as unknown as { toDataURL: (...a: unknown[]) => string }).toDataURL = (...args: unknown[]) => {
    if (args.length === 0 || args[0] === undefined || args[0] === 'image/png') {
      if (cached === null) cached = native.call(c);
      return cached;
    }
    return (native as (...a: unknown[]) => string).apply(c, args);
  };
  c.__spxInvalidate = () => { cached = null; };
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Owns the Blur tool (Blur Brush + Focus / Lens Blur) at editor level so the
 * same state works in the desktop dock and the mobile tray.
 *
 * Blur Brush paints straight into the image's bitmap and records ONE undo step
 * per stroke. Focus blur previews on a temporary working <canvas> whose
 * toDataURL() reports the ORIGINAL pixels, so history / autosave can never
 * persist an unapplied preview; Apply bakes it and records one undo step.
 */
export function useBlurTool(controller: CanvasController, suspended: boolean): BlurTool {
  const { state, dispatch } = useEditor();
  const [settings, setSettings] = useState<BlurSettings>(DEFAULT_BLUR_SETTINGS);
  const [ui, setUi] = useState<BlurUiState>({ message: null, ready: false, busy: false });
  /** After Apply the preview stays off until the user touches a control again. */
  const [focusIdle, setFocusIdle] = useState(false);

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const focusRef = useRef<FocusSession | null>(null);
  const brushRef = useRef<BrushSession | null>(null);
  const geomRef = useRef<Record<FocusShape, FocusGeometry>>({
    radial: { ...DEFAULT_FOCUS.radial },
    linear: { ...DEFAULT_FOCUS.linear },
  });
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const repaintRef = useRef<number | null>(null);
  const messageTimerRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const focusIdleRef = useRef(false);
  focusIdleRef.current = focusIdle;

  const panelOpen = state.activePanel === 'blur';
  const interrupted = INTERRUPTING_TOOLS.includes(state.activeTool);
  const wantActive = panelOpen && !suspended && !interrupted;
  const armed = wantActive && state.activeTool !== 'pan';
  const selected = controller.selectedObject;
  const selectedImage = imageOf(selected);
  const mode = settings.mode;

  useEffect(() => {
    if (panelOpen && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [panelOpen, interrupted, dispatch]);

  /* ───────────── helpers ───────────── */

  const flash = useCallback((message: string, ms = 2800) => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    setUi((p) => ({ ...p, message }));
    messageTimerRef.current = window.setTimeout(() => {
      messageTimerRef.current = null;
      setUi((p) => (p.message === message ? { ...p, message: null } : p));
    }, ms);
  }, []);

  const clearFlash = useCallback(() => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setUi((p) => (p.message ? { ...p, message: null } : p));
  }, []);

  /* ───────────── overlay (reticle + focus handles) ───────────── */

  /** Handle positions (scene space) for the current focus geometry. */
  const focusHandles = useCallback((s: FocusSession) => {
    const st = settingsRef.current;
    const g = geomRef.current[st.shape];
    const rw = s.img.width;
    const rh = s.img.height;
    const base = Math.min(rw, rh);
    const cx = g.cx * rw;
    const cy = g.cy * rh;
    const T = transitionOf(st.feather);
    const at = (x: number, y: number) => regionToScene(s.img, x, y);
    if (st.shape === 'radial') {
      return {
        center: at(cx, cy),
        size: at(cx + g.size * base, cy),
        feather: at(cx - (g.size + T) * base, cy),
      } as Record<string, Point>;
    }
    const rad = (g.angle * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const nx = -uy;
    const ny = ux;
    const s0 = 0.2 * base;
    const s1 = 0.32 * base;
    return {
      center: at(cx, cy),
      size: at(cx - ux * s0 + nx * g.size * base, cy - uy * s0 + ny * g.size * base),
      feather: at(cx - ux * s0 + nx * (g.size + T) * base, cy - uy * s0 + ny * (g.size + T) * base),
      rotate: at(cx + ux * s1, cy + uy * s1),
    } as Record<string, Point>;
  }, []);

  const drawOverlay = useCallback(() => {
    const canvas = controllerRef.current.getCanvas();
    const el = overlayRef.current;
    if (!canvas || !el) return;
    const w = canvas.getWidth();
    const h = canvas.getHeight();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const st = settingsRef.current;
    const vpt = canvas.viewportTransform;
    const zoom = canvas.getZoom();
    const css = (pt: Point) => util.transformPoint(pt, vpt);

    if (st.mode === 'brush') {
      const hv = hoverRef.current;
      if (!hv) return;
      const r = (st.size * zoom) / 2;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.arc(hv.x, hv.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hv.x, hv.y, r, 0, Math.PI * 2); ctx.stroke();
      // Inner ring: where the full-strength core ends (soft tips show a smaller ring).
      const core = r * Math.min(1, st.hardness / 100);
      if (core > 3 && core < r - 2) {
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(0,245,255,0.85)';
        ctx.beginPath(); ctx.arc(hv.x, hv.y, core, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = ACCENT;
      ctx.beginPath(); ctx.arc(hv.x, hv.y, 1.8, 0, Math.PI * 2); ctx.fill();
      return;
    }

    const s = focusRef.current;
    if (!s || !canvas.getObjects().includes(s.img)) return;
    const g = geomRef.current[st.shape];
    const rw = s.img.width;
    const rh = s.img.height;
    const base = Math.min(rw, rh);
    const cx = g.cx * rw;
    const cy = g.cy * rh;
    const T = transitionOf(st.feather);
    const toCss = (x: number, y: number) => css(regionToScene(s.img, x, y));

    ctx.save();
    // Clip to the picture so lines never spill over the artboard.
    const quad = [toCss(0, 0), toCss(rw, 0), toCss(rw, rh), toCss(0, rh)];
    ctx.beginPath();
    quad.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
    ctx.closePath();
    ctx.clip();

    const strokePath = (pts: Point[], style: string, width: number, dash: number[] = []) => {
      ctx.setLineDash(dash);
      ctx.lineWidth = width + 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y))); ctx.stroke();
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.beginPath(); pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y))); ctx.stroke();
      ctx.setLineDash([]);
    };

    if (st.shape === 'radial') {
      const ring = (R: number) => {
        const pts: Point[] = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          pts.push(toCss(cx + Math.cos(a) * R, cy + Math.sin(a) * R));
        }
        return pts;
      };
      strokePath(ring((g.size + T) * base), 'rgba(255,255,255,0.9)', 1.5, [6, 5]);
      strokePath(ring(g.size * base), ACCENT, 2);
    } else {
      const rad = (g.angle * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const nx = -uy;
      const ny = ux;
      const L = (rw + rh) * 1.5;
      const line = (off: number) => [
        toCss(cx + nx * off - ux * L, cy + ny * off - uy * L),
        toCss(cx + nx * off + ux * L, cy + ny * off + uy * L),
      ];
      for (const side of [-1, 1]) {
        strokePath(line(side * (g.size + T) * base), 'rgba(255,255,255,0.9)', 1.5, [6, 5]);
        strokePath(line(side * g.size * base), ACCENT, 2);
      }
      strokePath(line(0), 'rgba(0,245,255,0.35)', 1, [2, 6]);
    }
    ctx.restore();

    const handles = focusHandles(s);
    for (const [id, pt] of Object.entries(handles)) {
      const c = css(pt);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0d1117';
      ctx.fillStyle = id === 'center' ? ACCENT : id === 'feather' ? '#11141A' : '#ffffff';
      ctx.beginPath(); ctx.arc(c.x, c.y, id === 'center' ? 8 : 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = id === 'feather' ? '#ffffff' : '#0d1117';
      if (id === 'center') {
        ctx.beginPath(); ctx.moveTo(c.x - 3.5, c.y); ctx.lineTo(c.x + 3.5, c.y); ctx.moveTo(c.x, c.y - 3.5); ctx.lineTo(c.x, c.y + 3.5); ctx.stroke();
      } else if (id === 'feather') {
        ctx.beginPath(); ctx.arc(c.x, c.y, 7, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }, [focusHandles]);

  /* ───────────── Focus / Lens Blur: preview ───────────── */

  const renderFocus = useCallback(() => {
    const s = focusRef.current;
    const canvas = controllerRef.current.getCanvas();
    if (!s || !canvas || !canvas.getObjects().includes(s.img)) return;
    const st = settingsRef.current;
    const g = geomRef.current[st.shape];
    const sigmaBmp = (st.radius * 0.6) / layerScale(s.img);
    const sigmaProxy = sigmaBmp * s.p;

    if (st.radius <= 0 || sigmaProxy < 0.45) {
      s.ctx.globalCompositeOperation = 'copy';
      s.ctx.drawImage(s.originalElement, 0, 0);
      s.ctx.globalCompositeOperation = 'source-over';
    } else {
      const key = sigmaProxy.toFixed(2);
      if (!s.levels || s.levelKey !== key) {
        s.levels = Array.from({ length: FOCUS_LEVELS }, (_, i) =>
          gaussianBlurPremult(s.base, s.pw, s.ph, (sigmaProxy * (i + 1)) / FOCUS_LEVELS));
        s.levelKey = key;
      }
      const amount = buildAmountMap(s.map, s.pw, s.ph, st.shape, g, st.feather, st.invert);
      s.out.set(s.base);
      for (let k = 1; k <= FOCUS_LEVELS; k++) applyLevel(s.out, s.levels[k - 1], amount, k);
      unpremultiplyInPlace(s.out);
      const outImg = toImageData(s.out, s.pw, s.ph);
      if (s.p >= 0.999) {
        s.ctx.putImageData(outImg, 0, 0);
      } else {
        // Large image: the blurred proxy is laid over the full-resolution original,
        // so the sharp zone stays pixel-perfect while you drag.
        const md = s.maskImg.data;
        for (let i = 0; i < amount.length; i++) md[i * 4 + 3] = Math.min(255, amount[i] * 5);
        const pctx = s.pc.getContext('2d')!;
        const mctx = s.mc.getContext('2d')!;
        mctx.putImageData(s.maskImg, 0, 0);
        pctx.globalCompositeOperation = 'source-over';
        pctx.putImageData(outImg, 0, 0);
        pctx.globalCompositeOperation = 'destination-in';
        pctx.drawImage(s.mc, 0, 0);
        pctx.globalCompositeOperation = 'source-over';
        const c = s.ctx;
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
        c.globalCompositeOperation = 'copy';
        c.drawImage(s.originalElement, 0, 0);
        c.globalCompositeOperation = 'destination-out';
        c.drawImage(s.mc, 0, 0, s.W, s.H);
        c.globalCompositeOperation = 'lighter';
        c.drawImage(s.pc, 0, 0, s.W, s.H);
        c.globalCompositeOperation = 'source-over';
      }
    }
    s.img.dirty = true;
    if (s.img.filters && s.img.filters.length > 0) s.img.applyFilters();
    canvas.requestRenderAll();
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      renderFocus();
      drawOverlay();
    });
  }, [drawOverlay, renderFocus]);

  const discardFocus = useCallback((restore: boolean) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const s = focusRef.current;
    focusRef.current = null;
    if (s && restore) {
      const canvas = controllerRef.current.getCanvas();
      if (canvas && canvas.getObjects().includes(s.img)) {
        s.img.setElement(s.originalElement, s.prevSize);
        s.img.dirty = true;
        canvas.requestRenderAll();
      }
    }
    setUi((p) => (p.ready ? { ...p, ready: false } : p));
    drawOverlay();
  }, [drawOverlay]);

  const startFocus = useCallback((img: FabricImage) => {
    const canvas = controllerRef.current.getCanvas();
    const el = elementOf(img);
    if (!canvas || !el) return;
    const { width: W, height: H } = elementSize(el);
    if (W * H > MAX_BLUR_TOOL_PIXELS) {
      flash('This image is too large for Lens Blur. Crop or downscale it first.', 4200);
      return;
    }
    const p = Math.min(1, Math.sqrt(FOCUS_PREVIEW_PIXELS / (W * H)));
    const pw = Math.max(1, Math.round(W * p));
    const ph = Math.max(1, Math.round(H * p));
    try {
      const px = readPixels(el, pw, ph);
      premultiplyInPlace(px.data);
      const work = make(W, H);
      const ctx = work.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(el, 0, 0);
      // Serialisation (history, autosave, tab capture) keeps seeing the original pixels.
      let originalSrc: string | null = null;
      (work as unknown as { toDataURL: () => string }).toDataURL = () => {
        if (originalSrc === null) originalSrc = el instanceof HTMLCanvasElement ? el.toDataURL() : el.src;
        return originalSrc;
      };
      const prevSize = { width: img.width, height: img.height };
      const session: FocusSession = {
        img,
        originalElement: el,
        prevSize,
        W,
        H,
        map: { width: W, height: H, cropX: img.cropX || 0, cropY: img.cropY || 0, regionW: img.width, regionH: img.height },
        pw,
        ph,
        p,
        base: px.data,
        out: new Uint8ClampedArray(px.data.length),
        levels: null,
        levelKey: '',
        work,
        ctx,
        pc: make(pw, ph),
        mc: make(pw, ph),
        maskImg: new ImageData(pw, ph),
      };
      img.setElement(work, prevSize);
      focusRef.current = session;
      setUi((prev) => ({ ...prev, ready: true, message: null }));
      renderFocus();
      drawOverlay();
    } catch {
      flash('This image cannot be read (cross-origin source). Re-import it from your device.', 4200);
    }
  }, [drawOverlay, flash, renderFocus]);

  /* ───────────── Focus / Lens Blur: apply ───────────── */

  const apply = useCallback(async () => {
    const s = focusRef.current;
    const canvas = controllerRef.current.getCanvas();
    if (!s || !canvas || busyRef.current || !canvas.getObjects().includes(s.img)) return;
    const st = settingsRef.current;
    if (st.mode !== 'focus') return;
    if (st.radius <= 0) { flash('Raise Blur Radius above 0 to apply.'); return; }
    busyRef.current = true;
    setUi((p) => ({ ...p, busy: true, message: null }));
    try {
      await nextFrame();
      await yieldToUi();
      const g = geomRef.current[st.shape];
      const sigma = (st.radius * 0.6) / layerScale(s.img);
      const amount = buildAmountMap(s.map, s.W, s.H, st.shape, g, st.feather, st.invert);
      const full = readPixels(s.originalElement, s.W, s.H);
      premultiplyInPlace(full.data);
      const out = full.data;
      for (let k = 1; k <= FOCUS_LEVELS; k++) {
        await yieldToUi();
        if (focusRef.current !== s) return; // user left the tool mid-way
        const level = blurredPremult(s.originalElement, s.W, s.H, (sigma * k) / FOCUS_LEVELS);
        applyLevel(out, level, amount, k);
      }
      unpremultiplyInPlace(out);
      s.ctx.globalCompositeOperation = 'copy';
      s.ctx.putImageData(toImageData(out, s.W, s.H), 0, 0);
      s.ctx.globalCompositeOperation = 'source-over';
      installDataUrlCache(s.work as HookedCanvas); // real pixels from now on
      focusRef.current = null;
      s.img.dirty = true;
      if (s.img.filters && s.img.filters.length > 0) s.img.applyFilters();
      canvas.requestRenderAll();
      controllerRef.current.pushUndoNow();
      controllerRef.current.syncObjects();
      setFocusIdle(true);
      setUi({ message: 'Applied. Adjust any control to blur another area.', ready: false, busy: false });
      drawOverlay();
    } catch {
      flash('Could not apply the blur on this device. Try a smaller image.', 4200);
    } finally {
      busyRef.current = false;
      setUi((p) => (p.busy ? { ...p, busy: false } : p));
    }
  }, [drawOverlay, flash]);

  /* ───────────── Blur Brush ───────────── */

  const ensureBrush = useCallback((img: FabricImage): BrushSession | null => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return null;
    const cur = brushRef.current;
    if (cur && cur.img === img && canvas.getObjects().includes(img)
      && (img as unknown as { _originalElement?: unknown })._originalElement === cur.work) {
      return cur;
    }
    const el = elementOf(img);
    if (!el) return null;
    const { width: W, height: H } = elementSize(el);
    if (W * H > MAX_BLUR_TOOL_PIXELS) {
      flash('This image is too large for the Blur Brush. Crop or downscale it first.', 4200);
      return null;
    }
    try {
      const work = make(W, H) as HookedCanvas;
      const ctx = work.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(el, 0, 0);
      installDataUrlCache(work);
      img.setElement(work, { width: img.width, height: img.height });
      const session: BrushSession = {
        img,
        work,
        ctx,
        scratch: { small: make(8, 8), patch: make(8, 8), mask: make(8, 8) },
      };
      brushRef.current = session;
      return session;
    } catch {
      flash('This image cannot be read (cross-origin source). Re-import it from your device.', 4200);
      return null;
    }
  }, [flash]);

  const schedulePaintRender = useCallback((img: FabricImage) => {
    if (repaintRef.current !== null) return;
    repaintRef.current = requestAnimationFrame(() => {
      repaintRef.current = null;
      const canvas = controllerRef.current.getCanvas();
      if (!canvas) return;
      img.dirty = true;
      if (img.filters && img.filters.length > 0) img.applyFilters();
      canvas.requestRenderAll();
    });
  }, []);

  /** Picks the layer a brush stroke lands on, or null (with a hint). */
  const resolveBrushTarget = useCallback((scene: Point): FabricImage | null => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return null;
    const active = canvas.getActiveObject();
    const activeImg = imageOf(active);
    if (activeImg && activeImg.visible) return activeImg;
    const objs = canvas.getObjects();
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (!o.visible || o.selectable === false) continue;
      if (!o.containsPoint(scene)) continue;
      const im = imageOf(o);
      if (im) {
        if (pixelAlphaAt(im, scene) <= 8) continue; // see-through pixel: look further down
        canvas.setActiveObject(im);
        return im;
      }
      flash(HINT_NOT_RASTER);
      return null;
    }
    flash(HINT_NOT_RASTER);
    return null;
  }, [flash]);

  /* ───────────── pointer interception ───────────── */

  useEffect(() => {
    if (!armed) return;
    const canvas = controllerRef.current.getCanvas();
    const wrapper = canvas?.wrapperEl;
    if (!canvas || !wrapper) return;

    const overlay = document.createElement('canvas');
    overlay.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:20';
    wrapper.appendChild(overlay);
    overlayRef.current = overlay;

    const prevCursors = { def: canvas.defaultCursor, hover: canvas.hoverCursor, move: canvas.moveCursor };
    const setCursor = () => {
      const cursor = settingsRef.current.mode === 'brush' ? 'none' : 'move';
      canvas.defaultCursor = cursor;
      canvas.hoverCursor = cursor;
      canvas.moveCursor = cursor;
      canvas.upperCanvasEl.style.cursor = cursor;
    };
    setCursor();

    const cssOf = (e: PointerEvent) => {
      const r = wrapper.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (canvas.getWidth() / (r.width || 1)), y: (e.clientY - r.top) * (canvas.getHeight() / (r.height || 1)) };
    };

    const pointers = new Set<number>();
    let multi = false;
    let lastPointerType = 'mouse';

    /* ---- brush stroke state ---- */
    interface Stroke {
      id: number;
      sess: BrushSession;
      lastX: number;
      lastY: number;
      carry: number;
      bmpRadius: number;
      sigma: number;
      alpha: number;
      hardness: number;
      spacing: number;
    }
    let stroke: Stroke | null = null;
    /* ---- focus drag state ---- */
    let drag: { id: number; kind: string; lastScene: Point } | null = null;

    const stampAt = (st: Stroke, x: number, y: number) => {
      stampBlur(st.sess.ctx, {
        x, y, radius: st.bmpRadius, sigma: st.sigma, alpha: st.alpha, hardness: st.hardness,
      }, st.sess.scratch);
    };

    const strokeTo = (st: Stroke, x: number, y: number) => {
      const dx = x - st.lastX;
      const dy = y - st.lastY;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.01) return;
      const step = Math.max(st.spacing, dist / 60);
      let d = step - st.carry;
      let stamped = 0;
      let lastStamp = 0;
      while (d <= dist) {
        stampAt(st, st.lastX + (dx * d) / dist, st.lastY + (dy * d) / dist);
        lastStamp = d;
        stamped++;
        d += step;
      }
      st.carry = stamped ? dist - lastStamp : st.carry + dist;
      st.lastX = x;
      st.lastY = y;
      st.sess.work.__spxInvalidate?.();
      schedulePaintRender(st.sess.img);
    };

    const beginStroke = (e: PointerEvent): boolean => {
      const scene = canvas.getScenePoint(e);
      const img = resolveBrushTarget(scene);
      if (!img) return true; // handled (hint shown), nothing to paint
      const sess = ensureBrush(img);
      if (!sess) return true;
      clearFlash();
      const st = settingsRef.current;
      const scale = layerScale(img);
      const toBmp = 1 / scale;
      const s = st.strength / 100;
      const sigmaDesign = Math.min(0.6 + s * 9, Math.max(0.8, st.size * 0.35));
      const radius = Math.max(1, (st.size / 2) * toBmp);
      const b = sceneToBitmap(img, scene);
      stroke = {
        id: e.pointerId,
        sess,
        lastX: b.x,
        lastY: b.y,
        carry: 0,
        bmpRadius: radius,
        sigma: Math.max(0.7, sigmaDesign * toBmp),
        alpha: 0.2 + 0.6 * s,
        hardness: st.hardness / 100,
        spacing: Math.max(1, radius * 2 * 0.18),
      };
      stampAt(stroke, b.x, b.y);
      sess.work.__spxInvalidate?.();
      schedulePaintRender(img);
      return true;
    };

    const endStroke = () => {
      const st = stroke;
      stroke = null;
      if (!st) return;
      const c = controllerRef.current;
      const cv = c.getCanvas();
      if (!cv || !cv.getObjects().includes(st.sess.img)) return;
      st.sess.work.__spxInvalidate?.();
      c.pushUndoNow(); // exactly one history step per stroke
      c.syncObjects();
    };

    /* ---- focus helpers ---- */
    const hitFocus = (scene: Point): string | null => {
      const s = focusRef.current;
      if (!s || !canvas.getObjects().includes(s.img)) return null;
      const zoom = canvas.getZoom() || 1;
      const reach = (touch: boolean) => (touch ? 26 : 15) / zoom;
      const touch = lastPointerType !== 'mouse';
      const handles = focusHandles(s);
      let best: string | null = null;
      let bestD = reach(touch);
      for (const [id, pt] of Object.entries(handles)) {
        const d = Math.hypot(pt.x - scene.x, pt.y - scene.y);
        if (d <= bestD) { best = id; bestD = d; }
      }
      if (best) return best;
      const r = sceneToRegion(s.img, scene);
      if (r.x >= 0 && r.y >= 0 && r.x < s.img.width && r.y < s.img.height) return 'move';
      return null;
    };
    const dragFocus = (kind: string, scene: Point, prev: Point) => {
      const s = focusRef.current;
      if (!s) return;
      const st = settingsRef.current;
      const g = geomRef.current[st.shape];
      const rw = s.img.width;
      const rh = s.img.height;
      const base = Math.min(rw, rh);
      const p = sceneToRegion(s.img, scene);
      const q = sceneToRegion(s.img, prev);
      const cx = g.cx * rw;
      const cy = g.cy * rh;
      if (kind === 'move' || kind === 'center') {
        g.cx = Math.min(1, Math.max(0, g.cx + (p.x - q.x) / rw));
        g.cy = Math.min(1, Math.max(0, g.cy + (p.y - q.y) / rh));
      } else if (kind === 'rotate') {
        g.angle = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI;
      } else {
        // 'size' / 'feather': distance from the centre (radial) or from the centre line (linear)
        let dist: number;
        if (st.shape === 'radial') {
          dist = Math.hypot(p.x - cx, p.y - cy) / base;
        } else {
          const rad = (g.angle * Math.PI) / 180;
          dist = Math.abs((p.x - cx) * -Math.sin(rad) + (p.y - cy) * Math.cos(rad)) / base;
        }
        if (kind === 'size') {
          g.size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, dist));
        } else {
          const T = Math.min(MAX_TRANSITION, Math.max(0, dist - g.size));
          const feather = Math.round((T / MAX_TRANSITION) * 100);
          if (feather !== settingsRef.current.feather) {
            const next = { ...settingsRef.current, feather };
            settingsRef.current = next;
            setSettings(next);
          }
        }
      }
      scheduleRender();
    };

    /* ---- event handlers ---- */
    const wouldIntercept = (e: PointerEvent): boolean => {
      if (e.pointerType === 'mouse' && e.button !== 0) return false;
      const st = settingsRef.current;
      if (st.mode === 'brush') return true;
      const s = focusRef.current;
      if (!s) return false;
      return hitFocus(canvas.getScenePoint(e)) !== null;
    };

    const onDown = (e: PointerEvent) => {
      lastPointerType = e.pointerType || 'mouse';
      pointers.add(e.pointerId);
      if (pointers.size > 1) {
        // A second finger means pinch / pan: let the canvas have it, keep what is painted.
        multi = true;
        endStroke();
        drag = null;
        return;
      }
      if (multi || !wouldIntercept(e)) return;
      e.stopPropagation(); // keep Fabric from selecting / dragging while we edit
      e.preventDefault();
      const st = settingsRef.current;
      if (st.mode === 'brush') {
        hoverRef.current = cssOf(e);
        beginStroke(e);
        drawOverlay();
      } else {
        const scene = canvas.getScenePoint(e);
        const kind = hitFocus(scene);
        if (kind) drag = { id: e.pointerId, kind, lastScene: scene };
      }
    };

    const swallow = (e: Event) => {
      const me = e as MouseEvent;
      if (multi || me.button !== 0) return;
      if (settingsRef.current.mode === 'brush') { e.stopPropagation(); return; }
      if (focusRef.current && hitFocus(canvas.getScenePoint(me as unknown as PointerEvent)) !== null) e.stopPropagation();
    };

    const onMove = (e: PointerEvent) => {
      const st = settingsRef.current;
      if (st.mode === 'brush') {
        const inside = wrapper.contains(e.target as Node) || e.target === wrapper;
        if (inside || stroke) {
          hoverRef.current = cssOf(e);
          drawOverlay();
        }
      }
      if (stroke && e.pointerId === stroke.id) {
        const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        const list = evs.length ? evs : [e];
        for (const ev of list) {
          const b = sceneToBitmap(stroke.sess.img, canvas.getScenePoint(ev));
          strokeTo(stroke, b.x, b.y);
        }
      } else if (drag && e.pointerId === drag.id) {
        const scene = canvas.getScenePoint(e);
        dragFocus(drag.kind, scene, drag.lastScene);
        drag.lastScene = scene;
      }
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (stroke && e.pointerId === stroke.id) {
        endStroke();
        if (e.pointerType !== 'mouse') { hoverRef.current = null; drawOverlay(); }
      }
      if (drag && e.pointerId === drag.id) drag = null;
      if (pointers.size === 0) multi = false;
    };

    const onLeave = () => {
      if (stroke) return;
      hoverRef.current = null;
      drawOverlay();
    };

    const onRemoved = (opt: { target?: FabricObject }) => {
      const s = focusRef.current;
      if (s && opt.target === s.img) discardFocus(false);
    };

    wrapper.addEventListener('pointerdown', onDown, true);
    wrapper.addEventListener('mousedown', swallow, true);
    wrapper.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    canvas.on('after:render', drawOverlay);
    canvas.on('object:removed', onRemoved);
    drawOverlay();

    return () => {
      wrapper.removeEventListener('pointerdown', onDown, true);
      wrapper.removeEventListener('mousedown', swallow, true);
      wrapper.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      canvas.off('after:render', drawOverlay);
      canvas.off('object:removed', onRemoved);
      endStroke();
      overlay.remove();
      overlayRef.current = null;
      hoverRef.current = null;
      canvas.defaultCursor = prevCursors.def;
      canvas.hoverCursor = prevCursors.hover;
      canvas.moveCursor = prevCursors.move;
      canvas.upperCanvasEl.style.cursor = '';
    };
  }, [
    armed, clearFlash, discardFocus, drawOverlay, ensureBrush, focusHandles,
    resolveBrushTarget, scheduleRender, schedulePaintRender,
  ]);

  // Cursor + overlay follow the active mode.
  useEffect(() => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas || !armed) return;
    const cursor = mode === 'brush' ? 'none' : 'move';
    canvas.defaultCursor = cursor;
    canvas.hoverCursor = cursor;
    canvas.moveCursor = cursor;
    canvas.upperCanvasEl.style.cursor = cursor;
    drawOverlay();
  }, [armed, mode, drawOverlay]);

  /* ───────────── Focus session lifecycle ───────────── */

  const wantFocus = wantActive && mode === 'focus';
  useEffect(() => {
    if (!wantFocus) {
      discardFocus(true);
      return;
    }
    if (!selectedImage) {
      discardFocus(true);
      setUi((p) => (p.message === NEED_IMAGE ? p : { ...p, message: NEED_IMAGE }));
      return;
    }
    if (focusIdle) { discardFocus(true); return; }
    const cur = focusRef.current;
    if (cur && cur.img === selectedImage) return;
    discardFocus(true);
    setUi((p) => (p.message === NEED_IMAGE ? { ...p, message: null } : p));
    startFocus(selectedImage);
  }, [wantFocus, selectedImage, focusIdle, discardFocus, startFocus]);

  // A different selection starts a fresh focus preview.
  useEffect(() => { setFocusIdle(false); }, [selectedImage]);

  // Leaving the tool drops any unapplied preview and any stale hint.
  useEffect(() => {
    if (!wantActive) {
      discardFocus(true);
      clearFlash();
      setFocusIdle(false);
    }
  }, [wantActive, discardFocus, clearFlash]);

  // Editor unmount: never leave a working canvas behind.
  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    if (repaintRef.current !== null) cancelAnimationFrame(repaintRef.current);
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    const s = focusRef.current;
    focusRef.current = null;
    const canvas = controllerRef.current.getCanvas();
    if (s && canvas && canvas.getObjects().includes(s.img)) {
      s.img.setElement(s.originalElement, s.prevSize);
    }
  }, []);

  /* ───────────── public API ───────────── */

  const update = useCallback((patch: Partial<BlurSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    if (next.mode === 'focus') {
      if (focusIdleRef.current) { focusIdleRef.current = false; setFocusIdle(false); }
      if (focusRef.current) scheduleRender();
      else drawOverlay();
    } else {
      drawOverlay();
    }
  }, [drawOverlay, scheduleRender]);
  const reset = useCallback(() => {
    geomRef.current = { radial: { ...DEFAULT_FOCUS.radial }, linear: { ...DEFAULT_FOCUS.linear } };
    const next = {
      ...settingsRef.current,
      radius: DEFAULT_BLUR_SETTINGS.radius,
      feather: DEFAULT_BLUR_SETTINGS.feather,
      invert: DEFAULT_BLUR_SETTINGS.invert,
    };
    settingsRef.current = next;
    setSettings(next);
    clearFlash();
    if (focusIdleRef.current) { focusIdleRef.current = false; setFocusIdle(false); }
    if (focusRef.current) scheduleRender();
    else drawOverlay();
  }, [clearFlash, drawOverlay, scheduleRender]);

  const close = useCallback(() => {
    discardFocus(true);
    dispatch({ type: 'CLOSE_PANEL' });
  }, [discardFocus, dispatch]);

  return { settings, ui, update, reset, apply: () => { void apply(); }, close };
}
