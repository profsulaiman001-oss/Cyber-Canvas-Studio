import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { FlipHorizontal, FlipVertical, RotateCcw, RotateCw, SkipForward, X } from 'lucide-react';
import { FabricImage, FabricObject } from 'fabric';
import { useIsDesktop } from '@/hooks/useIsDesktop';

type HandleId = 'tl' | 'tm' | 'tr' | 'ml' | 'mr' | 'bl' | 'bm' | 'br' | 'move';
type CropMode = 'image' | 'fill' | 'raster';
type ARPreset = { label: string; value: [number, number] | null };

const AR_PRESETS: ARPreset[] = [
  { label: 'Free', value: null },
  { label: '1:1', value: [1, 1] },
  { label: '3:4', value: [3, 4] },
  { label: '4:5', value: [4, 5] },
  { label: '16:9', value: [16, 9] },
  { label: '9:16', value: [9, 16] },
];

type CropEdges = { left: number; top: number; right: number; bottom: number };

/**
 * Resize the crop box (percent coordinates of the source image) while the
 * aspect ratio is locked. All 8 handles go through here so the width/height
 * coupling, minimum size and image-bound clamping are solved together:
 * the driving dimension is clamped first, the coupled dimension is derived
 * from it, and the edges are rebuilt from the anchor so the box never
 * collapses or jumps at a boundary.
 *
 * `ratio` below is in percent space: widthPct / heightPct, i.e. the pixel
 * aspect ratio corrected for the source's own proportions.
 * Returns null when the inputs are invalid (caller keeps the current box).
 */
function resizeWithLockedRatio(
  handle: Exclude<HandleId, 'move'>,
  aspect: [number, number],
  naturalW: number,
  naturalH: number,
  start: CropEdges,
  dxPct: number,
  dyPct: number,
  minPct: number,
): CropEdges | null {
  const [arW, arH] = aspect;
  const pixelRatio = arW / arH;
  const ratio = pixelRatio * (naturalH / naturalW);
  if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isFinite(dxPct) || !Number.isFinite(dyPct)) {
    return null;
  }
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  const startW = Math.max(0.0001, 100 - start.left - start.right);
  const startH = Math.max(0.0001, 100 - start.top - start.bottom);
  // Smallest box where both sides are >= minPct (percent of the source).
  const minW = Math.max(minPct, minPct * ratio);
  const minH = minW / ratio;

  let width: number;
  let height: number;
  let left: number;
  let top: number;

  if (handle === 'tl' || handle === 'tr' || handle === 'bl' || handle === 'br') {
    const isLeft = handle === 'tl' || handle === 'bl';
    const isTop = handle === 'tl' || handle === 'tr';
    const anchorX = isLeft ? start.left + startW : start.left;
    const anchorY = isTop ? start.top + startH : start.top;
    const deltaW = isLeft ? -dxPct : dxPct;
    const deltaH = isTop ? -dyPct : dyPct;
    const widthFromX = startW + deltaW;
    const widthFromY = (startH + deltaH) * ratio;
    // Follow whichever axis the finger/cursor moved further (in width units).
    const requestedW = Math.abs(deltaW) >= Math.abs(deltaH * ratio) ? widthFromX : widthFromY;
    const maxW = Math.min(isLeft ? anchorX : 100 - anchorX, (isTop ? anchorY : 100 - anchorY) * ratio);
    if (!(maxW > 0)) return null;
    width = clamp(requestedW, Math.min(minW, maxW), maxW);
    height = width / ratio;
    left = isLeft ? anchorX - width : anchorX;
    top = isTop ? anchorY - height : anchorY;
  } else if (handle === 'tm' || handle === 'bm') {
    // Height is driven by the pointer; width follows (width = height * ratio)
    // and stays centred on the original box.
    const anchorY = handle === 'tm' ? start.top + startH : start.top;
    const requestedH = handle === 'tm' ? startH - dyPct : startH + dyPct;
    const maxH = Math.min(handle === 'tm' ? anchorY : 100 - anchorY, 100 / ratio);
    if (!(maxH > 0)) return null;
    height = clamp(requestedH, Math.min(minH, maxH), maxH);
    width = height * ratio;
    top = handle === 'tm' ? anchorY - height : anchorY;
    const centerX = start.left + startW / 2;
    left = clamp(centerX - width / 2, 0, Math.max(0, 100 - width));
  } else {
    // 'ml' | 'mr': width is driven by the pointer; height follows
    // (height = width / ratio) and stays centred on the original box.
    const anchorX = handle === 'ml' ? start.left + startW : start.left;
    const requestedW = handle === 'ml' ? startW - dxPct : startW + dxPct;
    const maxW = Math.min(handle === 'ml' ? anchorX : 100 - anchorX, 100 * ratio);
    if (!(maxW > 0)) return null;
    width = clamp(requestedW, Math.min(minW, maxW), maxW);
    height = width / ratio;
    left = handle === 'ml' ? anchorX - width : anchorX;
    const centerY = start.top + startH / 2;
    top = clamp(centerY - height / 2, 0, Math.max(0, 100 - height));
  }

  // Rebuild all four edges together from the final box.
  left = clamp(left, 0, 100 - width);
  top = clamp(top, 0, 100 - height);
  return {
    left,
    top,
    right: Math.max(0, 100 - left - width),
    bottom: Math.max(0, 100 - top - height),
  };
}

function readLocalImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Could not read local image'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Local image data is empty'));
        return;
      }
      const img = new Image();
      // Do not set crossOrigin for data URLs. A local data URL is already
      // same-origin and setting this can make browsers reject the image.
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode local image'));
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export interface CropModalProps {
  open: boolean;
  onClose: () => void;
  mode: CropMode;
  fabricObj?: FabricObject | null;
  file?: File | null;
  dataUrl?: string;
  sourceW?: number;
  sourceH?: number;
  onApplyImage?: (cropX: number, cropY: number, cropW: number, cropH: number, circular: boolean) => void;
  onApplyFill?: (canvas: HTMLCanvasElement, circular: boolean) => void;
  onApplyRaster?: (
    canvas: HTMLCanvasElement,
    circular: boolean,
    cropX: number,
    cropY: number,
    cropW: number,
    cropH: number,
  ) => void;
  onFlipH?: () => void;
  onFlipV?: () => void;
  onRotate90?: () => void;
  /**
   * Desktop only. The layer being cropped (stays on the canvas during the
   * session) and the dock element the CROP panel is portalled into. When both
   * are present on a desktop viewport the crop runs as a docked session with
   * only a frame on the canvas; otherwise the popup is used.
   */
  targetObj?: FabricObject | null;
  dockHost?: HTMLElement | null;
  /** Design units per source pixel for `raster` mode (matches the apply math). */
  rasterScale?: { x: number; y: number };
}

type FrameGeom = {
  cx: number; cy: number; w: number; h: number; angle: number;
  clip: { left: number; top: number; width: number; height: number };
};

const ACCENT = '#00F5FF';
const HIDE_SCROLLBAR = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export default function CropModal({
  open, onClose, mode,
  fabricObj, file, dataUrl, sourceW = 1, sourceH = 1,
  onApplyImage, onApplyFill, onApplyRaster,
  onFlipH, onFlipV, onRotate90,
  targetObj = null, dockHost = null, rasterScale,
}: CropModalProps) {

  const isDesktop = useIsDesktop();
  const desktopDocked = isDesktop && mode !== 'fill' && !!dockHost && !!targetObj;

  const [previewSrc, setPreviewSrc] = useState('');
  const [naturalW, setNaturalW] = useState(1);
  const [naturalH, setNaturalH] = useState(1);

  const [left, setLeft]     = useState(0);
  const [top, setTop]       = useState(0);
  const [right, setRight]   = useState(0);
  const [bottom, setBottom] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<[number, number] | null>(null);
  const [circular, setCircular] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [frame, setFrame] = useState<FrameGeom | null>(null);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });

  const initialCropRef = useRef<{ cropX: number; cropY: number; w: number; h: number } | null>(null);
  const angle0Ref = useRef(0);
  const frameAngleRef = useRef(0);
  const applyRef = useRef<() => void>(() => {});
  const geomInputs = useRef({ mode, rotation, flipX, flipY, rasterScale });
  geomInputs.current = { mode, rotation, flipX, flipY, rasterScale };

  const containerRef = useRef<HTMLDivElement>(null);
  const dragHandle   = useRef<HandleId | null>(null);
  const dragPointerId = useRef<number | null>(null);
  const dragFrame = useRef<number | null>(null);
  const pendingPointer = useRef<{ x: number; y: number } | null>(null);
  const dragStart = useRef({
    startX: 0,
    startY: 0,
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    initialWidth: 100,
    initialHeight: 100,
  });
  const basePreviewSrc = useRef('');
  const baseNaturalSize = useRef({ width: 1, height: 1 });
  const transformRequestRef = useRef(0);

  const renderTransformedPreview = useCallback((
    nextFlipX: boolean,
    nextFlipY: boolean,
    nextRotation: number,
  ) => {
    const source = basePreviewSrc.current;
    if (!source) return;
    const { width, height } = baseNaturalSize.current;
    const radians = (nextRotation * Math.PI) / 180;
    const rotated = nextRotation % 180 !== 0;
    const outputW = rotated ? height : width;
    const outputH = rotated ? width : height;
    const img = new Image();
    const requestId = ++transformRequestRef.current;
    img.onload = () => {
      if (requestId !== transformRequestRef.current) return;
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(outputW));
      cv.height = Math.max(1, Math.round(outputH));
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.translate(cv.width / 2, cv.height / 2);
      ctx.rotate(radians);
      ctx.scale(nextFlipX ? -1 : 1, nextFlipY ? -1 : 1);
      ctx.drawImage(img, -width / 2, -height / 2, width, height);
      setPreviewSrc(cv.toDataURL('image/jpeg', 0.88));
      setNaturalW(outputW);
      setNaturalH(outputH);
    };
    img.src = source;
  }, []);

  const rotateCropClockwise = useCallback((
    oldW: number,
    oldH: number,
    oldLeft: number,
    oldTop: number,
    oldRight: number,
    oldBottom: number,
  ) => {
    const x1 = (oldLeft / 100) * oldW;
    const y1 = (oldTop / 100) * oldH;
    const x2 = ((100 - oldRight) / 100) * oldW;
    const y2 = ((100 - oldBottom) / 100) * oldH;
    // A clockwise quarter-turn maps (x, y) to (oldH - y, x).
    const newX1 = oldH - y2;
    const newY1 = x1;
    const newX2 = oldH - y1;
    const newY2 = x2;
    setLeft(Math.max(0, Math.min(100, (newX1 / oldH) * 100)));
    setTop(Math.max(0, Math.min(100, (newY1 / oldW) * 100)));
    setRight(Math.max(0, Math.min(100, 100 - (newX2 / oldH) * 100)));
    setBottom(Math.max(0, Math.min(100, 100 - (newY2 / oldW) * 100)));
  }, []);

  /* ── Load source image into preview ───────────────────────────────────── */
  useEffect(() => {
    if (!open) { setPreviewSrc(''); initialCropRef.current = null; return; }
    initialCropRef.current = null;
    angle0Ref.current = targetObj?.angle ?? fabricObj?.angle ?? 0;
    setLeft(0); setTop(0); setRight(0); setBottom(0);
    setAspectRatio(null); setCircular(false);
    setFlipX(false); setFlipY(false); setRotation(0);
    transformRequestRef.current += 1;

    if (mode === 'raster') {
      basePreviewSrc.current = dataUrl || '';
      baseNaturalSize.current = { width: sourceW || 1, height: sourceH || 1 };
      setPreviewSrc(dataUrl || '');
      setNaturalW(sourceW || 1);
      setNaturalH(sourceH || 1);
      return;
    }

    if (mode === 'image' && fabricObj) {
      const img = fabricObj as FabricImage;
      const imgEl = img.getElement?.() as HTMLImageElement | undefined;
      if (!imgEl) return;
      const nw = imgEl.naturalWidth || imgEl.width || 1;
      const nh = imgEl.naturalHeight || imgEl.height || 1;
      try {
        setNaturalW(nw); setNaturalH(nh);
        const cv = document.createElement('canvas');
        // Keep the source at native resolution. The preview is constrained by
        // CSS, while transformed/cropped output must not be based on a small
        // thumbnail.
        cv.width = Math.max(1, Math.round(nw));
        cv.height = Math.max(1, Math.round(nh));
        cv.getContext('2d')?.drawImage(imgEl, 0, 0, cv.width, cv.height);
        const source = cv.toDataURL('image/png');
        basePreviewSrc.current = source;
        baseNaturalSize.current = { width: nw, height: nh };
        setPreviewSrc(source);
        const cX = (img as FabricImage & { cropX?: number }).cropX ?? 0;
        const cY = (img as FabricImage & { cropY?: number }).cropY ?? 0;
        const visW = Math.min(nw - cX, img.width ?? nw);
        const visH = Math.min(nh - cY, img.height ?? nh);
        initialCropRef.current = { cropX: cX, cropY: cY, w: visW, h: visH };
        setLeft(Math.max(0, (cX / nw) * 100));
        setTop(Math.max(0, (cY / nh) * 100));
        setRight(Math.max(0, ((nw - cX - visW) / nw) * 100));
        setBottom(Math.max(0, ((nh - cY - visH) / nh) * 100));
      } catch {
        const source = (imgEl as HTMLImageElement).src || '';
        basePreviewSrc.current = source;
        baseNaturalSize.current = { width: nw, height: nh };
        setPreviewSrc(source);
      }
      return;
    }

    if (mode === 'fill' && file) {
      let cancelled = false;
      readLocalImage(file).then((img) => {
        if (cancelled) return;
        const nw = img.naturalWidth || 1;
        const nh = img.naturalHeight || 1;
        setNaturalW(nw); setNaturalH(nh);
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(nw));
        cv.height = Math.max(1, Math.round(nh));
        cv.getContext('2d')?.drawImage(img, 0, 0, cv.width, cv.height);
        const source = cv.toDataURL('image/png');
        basePreviewSrc.current = source;
        baseNaturalSize.current = { width: nw, height: nh };
        setPreviewSrc(source);
      }).catch(() => {
        if (!cancelled) {
          basePreviewSrc.current = '';
          setPreviewSrc('');
        }
      });
      return () => { cancelled = true; };
    }
    return undefined;
  }, [open, mode, fabricObj, file, dataUrl, sourceW, sourceH]);

  const handleTransform = useCallback((kind: 'flipX' | 'flipY' | 'rotate') => {
    const nextFlipX = kind === 'flipX' ? !flipX : flipX;
    const nextFlipY = kind === 'flipY' ? !flipY : flipY;
    const nextRotation = kind === 'rotate' ? (rotation + 90) % 360 : rotation;

    // Keep the selected content under the same visual focus when the source
    // is mirrored. A quarter-turn also swaps the source dimensions and maps
    // the crop rectangle into the new coordinate system.
    if (kind === 'flipX') {
      setLeft(right);
      setRight(left);
    } else if (kind === 'flipY') {
      setTop(bottom);
      setBottom(top);
    } else {
      rotateCropClockwise(naturalW, naturalH, left, top, right, bottom);
    }

    setFlipX(nextFlipX);
    setFlipY(nextFlipY);
    setRotation(nextRotation);
    renderTransformedPreview(nextFlipX, nextFlipY, nextRotation);
  }, [
    flipX, flipY, rotation, left, top, right, bottom, naturalW, naturalH,
    rotateCropClockwise, renderTransformedPreview,
  ]);

  /* Keep the preview sized to the space left by the modal chrome on mobile. */
  useEffect(() => {
    if (!open) return;
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, [open]);

  /* ── Center-crop to an aspect ratio ──────────────────────────────────── */
  const snapToAR = useCallback((ar: [number, number] | null) => {
    setAspectRatio(ar);
    if (!ar) return;
    const [arW, arH] = ar;
    const targetAR = arW / arH;
    const imgAR = naturalW / naturalH;
    if (targetAR > imgAR) {
      const visH = naturalW / targetAR / naturalH;
      const crop = ((1 - visH) / 2) * 100;
      setLeft(0); setRight(0);
      setTop(Math.max(0, crop)); setBottom(Math.max(0, crop));
    } else {
      const visW = naturalH * targetAR / naturalW;
      const crop = ((1 - visW) / 2) * 100;
      setTop(0); setBottom(0);
      setLeft(Math.max(0, crop)); setRight(Math.max(0, crop));
    }
  }, [naturalW, naturalH]);

  const toggleCircular = useCallback(() => {
    const next = !circular;
    setCircular(next);
    if (next) snapToAR([1, 1]);
  }, [circular, snapToAR]);

  /* ── Drag handles ────────────────────────────────────────────────────── */
  const startDrag = useCallback((h: HandleId, e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation();
    dragHandle.current = h;
    dragPointerId.current = e.pointerId;
    dragStart.current = {
      startX: e.clientX,
      startY: e.clientY,
      left,
      top,
      right,
      bottom,
      initialWidth: Math.max(1, 100 - left - right),
      initialHeight: Math.max(1, 100 - top - bottom),
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
  }, [left, top, right, bottom]);

  useEffect(() => {
    if (!open) return;
    const applyDrag = (cx: number, cy: number) => {
      if (!dragHandle.current || !containerRef.current) return;
      const cw = containerRef.current.clientWidth  || 1;
      const ch = containerRef.current.clientHeight || 1;
      const ds = dragStart.current;
      // On the desktop canvas the frame can be rotated with the layer, so the
      // pointer delta is rotated back into the frame's own axes first.
      const rad = (-frameAngleRef.current * Math.PI) / 180;
      const rawDx = cx - ds.startX;
      const rawDy = cy - ds.startY;
      const dx = rawDx * Math.cos(rad) - rawDy * Math.sin(rad);
      const dy = rawDx * Math.sin(rad) + rawDy * Math.cos(rad);
      const px = (dx / cw) * 100;
      const py = (dy / ch) * 100;
      const MIN = 5;
      const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
      const h = dragHandle.current;

      let nl = ds.left, nt = ds.top, nr = ds.right, nb = ds.bottom;

      if      (h === 'tl') { nl = clamp(ds.left + px, 0, 100 - ds.right - MIN); nt = clamp(ds.top + py, 0, 100 - ds.bottom - MIN); }
      else if (h === 'tm') { nt = clamp(ds.top + py, 0, 100 - ds.bottom - MIN); }
      else if (h === 'tr') { nr = clamp(ds.right - px, 0, 100 - ds.left - MIN); nt = clamp(ds.top + py, 0, 100 - ds.bottom - MIN); }
      else if (h === 'ml') { nl = clamp(ds.left + px, 0, 100 - ds.right - MIN); }
      else if (h === 'mr') { nr = clamp(ds.right - px, 0, 100 - ds.left - MIN); }
      else if (h === 'bl') { nl = clamp(ds.left + px, 0, 100 - ds.right - MIN); nb = clamp(ds.bottom - py, 0, 100 - ds.top - MIN); }
      else if (h === 'bm') { nb = clamp(ds.bottom - py, 0, 100 - ds.top - MIN); }
      else if (h === 'br') { nr = clamp(ds.right - px, 0, 100 - ds.left - MIN); nb = clamp(ds.bottom - py, 0, 100 - ds.top - MIN); }

       if (h === 'move') {
         const cropW = 100 - ds.left - ds.right;
         const cropH = 100 - ds.top - ds.bottom;
         nl = clamp(ds.left + px, 0, 100 - cropW);
         nt = clamp(ds.top + py, 0, 100 - cropH);
         nr = 100 - cropW - nl;
         nb = 100 - cropH - nt;
       } else if (aspectRatio !== null) {
         const locked = resizeWithLockedRatio(
           h as Exclude<HandleId, 'move'>,
           aspectRatio,
           naturalW,
           naturalH,
           { left: ds.left, top: ds.top, right: ds.right, bottom: ds.bottom },
           px,
           py,
           MIN,
         );
         if (!locked) return;
         nl = locked.left; nt = locked.top; nr = locked.right; nb = locked.bottom;
       }

      setLeft(nl); setTop(nt); setRight(nr); setBottom(nb);
    };
    const flushDrag = () => {
      dragFrame.current = null;
      const point = pendingPointer.current;
      pendingPointer.current = null;
      if (point) applyDrag(point.x, point.y);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragHandle.current || e.pointerId !== dragPointerId.current) return;
      e.preventDefault();
      pendingPointer.current = { x: e.clientX, y: e.clientY };
      if (dragFrame.current === null) {
        dragFrame.current = window.requestAnimationFrame(flushDrag);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== dragPointerId.current) return;
      if (dragFrame.current !== null) {
        window.cancelAnimationFrame(dragFrame.current);
        flushDrag();
      } else {
        applyDrag(e.clientX, e.clientY);
      }
      dragHandle.current = null;
      dragPointerId.current = null;
      pendingPointer.current = null;
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (dragFrame.current !== null) window.cancelAnimationFrame(dragFrame.current);
      dragFrame.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [open, naturalW, naturalH, aspectRatio]);

  /* ── Apply ───────────────────────────────────────────────────────────── */
  const handleApply = useCallback(() => {
    const renderCrop = (img: HTMLImageElement, sw: number, sh: number): HTMLCanvasElement => {
      const cx = Math.round(left / 100 * sw);
      const cy = Math.round(top  / 100 * sh);
      const cw = Math.max(1, Math.round((100 - left - right)  / 100 * sw));
      const ch = Math.max(1, Math.round((100 - top  - bottom) / 100 * sh));
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const ctx2d = cv.getContext('2d')!;
      if (circular) {
        ctx2d.beginPath();
        ctx2d.ellipse(cw / 2, ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
        ctx2d.clip();
      }
      ctx2d.drawImage(img, cx, cy, cw, ch, 0, 0, cw, ch);
      return cv;
    };

    if (mode === 'image' && fabricObj && (flipX || flipY || rotation !== 0)) {
      // Native Fabric cropX/cropY cannot express a crop made in the rotated
      // coordinate system. Return the transformed pixels instead so the
      // preview and the committed result are identical.
      const img = new Image();
      img.onload = () => {
        const cv = renderCrop(img, naturalW, naturalH);
        onApplyRaster?.(
          cv, circular,
          Math.round(left / 100 * naturalW),
          Math.round(top / 100 * naturalH),
          Math.max(1, Math.round((100 - left - right) / 100 * naturalW)),
          Math.max(1, Math.round((100 - top - bottom) / 100 * naturalH)),
        );
        onClose();
      };
      img.src = previewSrc;
      return;
    }

    if (mode === 'image' && fabricObj) {
      const cropX = Math.round(left  / 100 * naturalW);
      const cropY = Math.round(top   / 100 * naturalH);
      const cropW = Math.max(1, Math.round((100 - left - right)  / 100 * naturalW));
      const cropH = Math.max(1, Math.round((100 - top  - bottom) / 100 * naturalH));
      onApplyImage?.(cropX, cropY, cropW, cropH, circular);
      onClose();
      return;
    }

    if (mode === 'fill' && file) {
      readLocalImage(file).then((img) => {
        const cv = renderCrop(img, img.naturalWidth, img.naturalHeight);
        onApplyFill?.(cv, circular);
        onClose();
      }).catch(() => onClose());
      return;
    }

    if (mode === 'raster' && previewSrc) {
      const img = new Image();
      img.onload = () => {
        const cv = renderCrop(img, naturalW, naturalH);
        onApplyRaster?.(
          cv, circular,
          Math.round(left / 100 * naturalW),
          Math.round(top / 100 * naturalH),
          Math.max(1, Math.round((100 - left - right) / 100 * naturalW)),
          Math.max(1, Math.round((100 - top - bottom) / 100 * naturalH)),
        );
        onClose();
      };
      img.src = previewSrc;
      return;
    }

    onClose();
  }, [
    mode, fabricObj, file, dataUrl, previewSrc, left, top, right, bottom,
    naturalW, naturalH, circular, flipX, flipY, rotation,
    onApplyImage, onApplyFill, onApplyRaster, onClose,
  ]);

  const handleSkip = useCallback(() => {
    if (mode === 'fill' && file) {
      readLocalImage(file).then((img) => {
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        cv.getContext('2d')?.drawImage(img, 0, 0);
        onApplyFill?.(cv, false);
        onClose();
      }).catch(() => onClose());
    } else {
      onClose();
    }
  }, [mode, file, onApplyFill, onClose]);

  /* ── Reset: back to the state the session started in ──────────────────── */
  const handleReset = useCallback(() => {
    setLeft(0); setTop(0); setRight(0); setBottom(0);
    setAspectRatio(null); setCircular(false);
    if (mode === 'fill' || !(flipX || flipY || rotation !== 0)) return;
    // Undo the live transforms through the very same handlers that applied them.
    if (flipX) onFlipH?.();
    if (flipY) onFlipV?.();
    const turns = ((360 - rotation) % 360) / 90;
    for (let i = 0; i < turns; i += 1) onRotate90?.();
    setFlipX(false); setFlipY(false); setRotation(0);
    renderTransformedPreview(false, false, 0);
  }, [mode, flipX, flipY, rotation, onFlipH, onFlipV, onRotate90, renderTransformedPreview]);

  applyRef.current = handleApply;

  /* ── Desktop: follow the layer on the canvas (zoom / pan / move safe) ──── */
  useEffect(() => {
    if (!open || !desktopDocked || !targetObj) { setFrame(null); return undefined; }
    let raf = 0;
    const tick = () => {
      raf = window.requestAnimationFrame(tick);
      const obj = targetObj as FabricObject & { canvas?: unknown };
      const c = obj.canvas as unknown as {
        upperCanvasEl?: HTMLElement; getWidth?: () => number; viewportTransform?: number[];
      } | undefined;
      const surface = c?.upperCanvasEl?.closest('[data-canvas-surface]') as HTMLElement | null | undefined;
      const workspace = surface?.closest('[data-testid="canvas-workspace"]') as HTMLElement | null | undefined;
      if (!c || !surface || !workspace) return;
      const sRect = surface.getBoundingClientRect();
      const wRect = workspace.getBoundingClientRect();
      const logicalW = c.getWidth?.() || sRect.width || 1;
      const scale = sRect.width / logicalW;
      const vpt = c.viewportTransform ?? [1, 0, 0, 1, 0, 0];
      const gi = geomInputs.current;
      const base = baseNaturalSize.current;

      // Screen pixels per source pixel along the layer's own axes.
      const kx = gi.mode === 'raster' ? (gi.rasterScale?.x ?? 1) : Math.abs(obj.scaleX ?? 1);
      const ky = gi.mode === 'raster' ? (gi.rasterScale?.y ?? 1) : Math.abs(obj.scaleY ?? 1);
      const pxX = kx * vpt[0] * scale;
      const pxY = ky * vpt[3] * scale;

      const center = obj.getCenterPoint();
      let sx = center.x;
      let sy = center.y;
      const init = initialCropRef.current;
      if (gi.mode === 'image' && init && gi.rotation === 0 && !gi.flipX && !gi.flipY) {
        // An already-cropped image: the frame covers the full source, which is
        // offset from the visible layer's centre.
        const lx = (base.width / 2 - (init.cropX + init.w / 2)) * Math.abs(obj.scaleX ?? 1);
        const ly = (base.height / 2 - (init.cropY + init.h / 2)) * Math.abs(obj.scaleY ?? 1);
        const a = (angle0Ref.current * Math.PI) / 180;
        sx += lx * Math.cos(a) - ly * Math.sin(a);
        sy += lx * Math.sin(a) + ly * Math.cos(a);
      }

      const swapped = gi.rotation % 180 !== 0;
      const w = (swapped ? base.height * pxY : base.width * pxX);
      const h = (swapped ? base.width * pxX : base.height * pxY);
      const next: FrameGeom = {
        cx: sRect.left + (sx * vpt[0] + vpt[4]) * scale,
        cy: sRect.top + (sy * vpt[3] + vpt[5]) * scale,
        w, h,
        angle: angle0Ref.current,
        clip: { left: wRect.left, top: wRect.top, width: wRect.width, height: wRect.height },
      };
      setFrame((prev) => {
        if (
          prev
          && Math.abs(prev.cx - next.cx) < 0.25 && Math.abs(prev.cy - next.cy) < 0.25
          && Math.abs(prev.w - next.w) < 0.25 && Math.abs(prev.h - next.h) < 0.25
          && prev.angle === next.angle
          && prev.clip.left === next.clip.left && prev.clip.top === next.clip.top
          && prev.clip.width === next.clip.width && prev.clip.height === next.clip.height
        ) return prev;
        return next;
      });
    };
    tick();
    return () => { window.cancelAnimationFrame(raf); setFrame(null); };
  }, [open, desktopDocked, targetObj]);

  /* ── Popup: fit the preview into whatever room the stage has ──────────── */
  useEffect(() => {
    if (!stageEl || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setStage({ w: stageEl.clientWidth, h: stageEl.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stageEl);
    return () => ro.disconnect();
  }, [stageEl]);

  /* ── Desktop shortcuts: Enter applies, Escape cancels ─────────────────── */
  useEffect(() => {
    if (!open || !desktopDocked) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
      const swallow = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Escape') { swallow(); onClose(); return; }
      if (e.key === 'Enter') {
        if (tag === 'BUTTON') return; // let a focused button act on its own
        swallow(); applyRef.current(); return;
      }
      // Keep the global shortcuts from deleting, nudging or flipping the layer
      // underneath the session; the dock buttons are the way to flip.
      if (
        e.key === 'Delete' || e.key === 'Backspace' || e.key.startsWith('Arrow')
        || (e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'H' || e.key === 'V'))
      ) swallow();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, desktopDocked, onClose]);

  /* ── Derived ─────────────────────────────────────────────────────────── */
  const hasSrc = Boolean(previewSrc);
  const outW   = Math.max(1, Math.round((100 - left - right)  / 100 * naturalW));
  const outH   = Math.max(1, Math.round((100 - top  - bottom) / 100 * naturalH));
  const vMid   = top + (100 - top - bottom) / 2;
  const hMid   = left + (100 - left - right) / 2;

  frameAngleRef.current = desktopDocked ? (frame?.angle ?? 0) : 0;

  // Popup preview: fit the layer's true aspect ratio inside the stage with
  // generous padding, so nothing is ever squashed or stretched.
  const STAGE_PAD = 26;
  const fitW = Math.max(60, stage.w - STAGE_PAD * 2);
  const fitH = Math.max(60, stage.h - STAGE_PAD * 2);
  const previewScale = stage.w > 0
    ? Math.min(8, fitW / Math.max(1, naturalW), fitH / Math.max(1, naturalH))
    : Math.min(1, 280 / Math.max(1, naturalW), 220 / Math.max(1, naturalH));
  const previewDisplayW = Math.max(1, Math.round(naturalW * previewScale));
  const previewDisplayH = Math.max(1, Math.round(naturalH * previewScale));

  const brightClip = circular
    ? `ellipse(${(100 - left - right) / 2}% ${(100 - top - bottom) / 2}% at ${(left + (100 - left - right) / 2)}% ${(top + (100 - top - bottom) / 2)}%)`
    : `inset(${top}% ${right}% ${bottom}% ${left}%)`;

  const title = mode === 'image' ? 'Crop Image' : mode === 'fill' ? 'Crop Before Fill' : 'Crop Selection';
  const applyLabel = mode === 'fill' ? 'Apply & Fill' : 'Apply Crop';
  const outputLabel = `Output: ${outW} × ${outH} px${circular ? ' · circle' : ''}`;

  /* ── Shared building blocks (same state + handlers for both layouts) ──── */
  const ratioOptions: { label: string; active: boolean; pick: () => void }[] = [
    ...AR_PRESETS.map((p) => ({
      label: p.label,
      active: JSON.stringify(aspectRatio) === JSON.stringify(p.value) && !circular,
      pick: () => { setCircular(false); snapToAR(p.value); },
    })),
    { label: 'Circle', active: circular, pick: toggleCircular },
  ];

  const transformItems: { key: string; label: string; icon: React.ReactNode; run: () => void }[] = [
    ...(mode !== 'fill' ? [
      { key: 'flipH', label: 'Flip H', icon: <FlipHorizontal size={14} />, run: () => { handleTransform('flipX'); onFlipH?.(); } },
      { key: 'flipV', label: 'Flip V', icon: <FlipVertical size={14} />, run: () => { handleTransform('flipY'); onFlipV?.(); } },
      { key: 'rotate', label: 'Rotate', icon: <RotateCw size={14} />, run: () => { handleTransform('rotate'); onRotate90?.(); } },
    ] : []),
    { key: 'reset', label: 'Reset', icon: <RotateCcw size={14} />, run: handleReset },
    ...(mode === 'fill' ? [
      { key: 'skip', label: 'Skip Crop', icon: <SkipForward size={14} />, run: handleSkip },
    ] : []),
  ];

  const renderRatioPills = (variant: 'dock' | 'sheet') => ratioOptions.map(({ label, active, pick }) => (
    <button
      key={label}
      type="button"
      onClick={pick}
      aria-pressed={active}
      className={`${variant === 'sheet' ? 'h-8 px-3.5' : 'h-7 px-3'} shrink-0 whitespace-nowrap rounded-full border text-[11px] font-medium transition-colors`}
      style={{
        background: active ? 'rgba(0,245,255,0.14)' : 'rgba(255,255,255,0.04)',
        borderColor: active ? ACCENT : 'rgba(255,255,255,0.1)',
        color: active ? ACCENT : '#9aa4b2',
      }}
    >
      {label === 'Circle' ? '◯ Circle' : label}
    </button>
  ));

  const renderTransformBar = () => (
    <div
      className="grid overflow-hidden rounded-xl"
      style={{
        gridTemplateColumns: `repeat(${transformItems.length}, minmax(0, 1fr))`,
        border: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(255,255,255,0.03)',
      }}
    >
      {transformItems.map(({ key, label, icon, run }, i) => (
        <button
          key={key}
          type="button"
          onClick={run}
          className="flex h-9 min-w-0 items-center justify-center gap-1 whitespace-nowrap px-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[0.07] hover:text-white"
          style={{ borderLeft: i === 0 ? undefined : '1px solid rgba(255,255,255,0.08)' }}
        >
          <span style={{ color: ACCENT }}>{icon}</span>
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );

  /** Frame, mask, grid, L-bracket corners, edge midpoints. */
  const renderFrame = (variant: 'desktop' | 'mobile') => {
    const hit = variant === 'mobile' ? 44 : 30;
    const showGrid = dragging && !circular;
    const handleBase: React.CSSProperties = {
      position: 'absolute', width: hit, height: hit,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      border: 0, padding: 0, background: 'transparent',
      touchAction: 'none', userSelect: 'none', WebkitTapHighlightColor: 'transparent',
      zIndex: 10,
    };
    const handles: { id: HandleId; style: React.CSSProperties }[] = [
      { id: 'tl', style: { left: `${left}%`,  top: `${top}%`,    transform: 'translate(-50%,-50%)', cursor: 'nwse-resize' } },
      { id: 'tm', style: { left: `${hMid}%`,  top: `${top}%`,    transform: 'translate(-50%,-50%)', cursor: 'ns-resize' } },
      { id: 'tr', style: { right: `${right}%`, top: `${top}%`,   transform: 'translate(50%,-50%)',  cursor: 'nesw-resize' } },
      { id: 'bl', style: { left: `${left}%`,  bottom: `${bottom}%`, transform: 'translate(-50%,50%)', cursor: 'nesw-resize' } },
      { id: 'bm', style: { left: `${hMid}%`,  bottom: `${bottom}%`, transform: 'translate(-50%,50%)', cursor: 'ns-resize' } },
      { id: 'br', style: { right: `${right}%`, bottom: `${bottom}%`, transform: 'translate(50%,50%)',  cursor: 'nwse-resize' } },
      { id: 'ml', style: { left: `${left}%`,  top: `${vMid}%`,   transform: 'translate(-50%,-50%)', cursor: 'ew-resize' } },
      { id: 'mr', style: { right: `${right}%`, top: `${vMid}%`,  transform: 'translate(50%,-50%)',  cursor: 'ew-resize' } },
    ];
    const glow = 'drop-shadow(0 0 3px rgba(0,245,255,0.55))';
    const knob = (id: HandleId) => {
      if (id === 'tl' || id === 'tr' || id === 'bl' || id === 'br') {
        const len = variant === 'mobile' ? 20 : 16;
        const isTop = id[0] === 't';
        const isLeft = id[1] === 'l';
        const style: React.CSSProperties = {
          position: 'absolute', left: '50%', top: '50%', width: len, height: len,
          boxSizing: 'border-box', pointerEvents: 'none', filter: glow,
          transform: `translate(${isLeft ? '-1.5px' : 'calc(-100% + 1.5px)'}, ${isTop ? '-1.5px' : 'calc(-100% + 1.5px)'})`,
          [isTop ? 'borderTop' : 'borderBottom']: `3px solid ${ACCENT}`,
          [isLeft ? 'borderLeft' : 'borderRight']: `3px solid ${ACCENT}`,
        };
        return <span style={style} />;
      }
      const horizontal = id === 'tm' || id === 'bm';
      return (
        <span
          style={{
            width: horizontal ? 22 : 3, height: horizontal ? 3 : 22, borderRadius: 2,
            background: ACCENT, filter: glow, pointerEvents: 'none',
          }}
        />
      );
    };

    return (
      <>
        {/* Crop rectangle; on the canvas its shadow is the dark mask. */}
        <div
          style={{
            position: 'absolute',
            left: `${left}%`, top: `${top}%`, right: `${right}%`, bottom: `${bottom}%`,
            boxSizing: 'border-box',
            border: circular ? 'none' : `1px solid ${ACCENT}`,
            borderRadius: circular ? '50%' : 0,
            boxShadow: [
              variant === 'desktop' ? '0 0 0 4000px rgba(6,9,14,0.58)' : '',
              circular ? `inset 0 0 0 1px ${ACCENT}` : '',
            ].filter(Boolean).join(',') || undefined,
            pointerEvents: 'none',
          }}
        >
          <div style={{ position: 'absolute', inset: 0, opacity: showGrid ? 1 : 0, transition: 'opacity 160ms ease' }}>
            {[1, 2].map((i) => (
              <div key={`v${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i / 3) * 100}%`, width: 1, background: 'rgba(255,255,255,0.28)' }} />
            ))}
            {[1, 2].map((i) => (
              <div key={`h${i}`} style={{ position: 'absolute', left: 0, right: 0, top: `${(i / 3) * 100}%`, height: 1, background: 'rgba(255,255,255,0.28)' }} />
            ))}
          </div>
        </div>

        {/* The whole rectangle is a move target; handles sit above it. */}
        <div
          onPointerDown={(e) => startDrag('move', e)}
          style={{
            position: 'absolute',
            left: `${left}%`, top: `${top}%`,
            width: `${100 - left - right}%`, height: `${100 - top - bottom}%`,
            cursor: 'move', touchAction: 'none', userSelect: 'none', zIndex: 5,
          }}
          aria-label="Move crop selection"
          role="button"
          tabIndex={-1}
        />

        {handles.map(({ id, style }) => (
          <div
            key={id}
            style={{ ...handleBase, ...style }}
            onPointerDown={(e) => startDrag(id, e)}
            aria-label={`Move ${id} crop handle`}
            role="slider"
            tabIndex={-1}
          >
            {knob(id)}
          </div>
        ))}
      </>
    );
  };

  /* ═════════════ DESKTOP: docked CROP panel + frame on the canvas ═════════ */
  if (desktopDocked) {
    if (!open) return null;
    const panel = (
      <div className="min-w-0 max-w-full space-y-2.5 p-3" data-testid="dock-crop-panel">
        <div
          className="min-w-0 space-y-3 rounded-2xl p-3"
          style={{ background: '#11141A', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          {renderTransformBar()}
          <div className="flex flex-wrap gap-1.5">{renderRatioPills('dock')}</div>
          <p
            className="truncate rounded-lg px-2.5 py-1.5 text-[11px] tabular-nums text-slate-300"
            style={{ background: '#161B22', border: '1px solid rgba(255,255,255,0.06)' }}
            data-testid="crop-output"
          >
            {outputLabel}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.09]"
            data-testid="crop-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!hasSrc}
            className="h-9 flex-[1.4] rounded-lg px-3 text-xs font-semibold text-[#06090d] transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ background: ACCENT, boxShadow: '0 0 14px rgba(0,245,255,0.25)' }}
            data-testid="crop-apply"
          >
            {applyLabel}
          </button>
        </div>
        <p className="text-center text-[10px] text-muted-foreground">
          <kbd className="font-sans">Enter</kbd> applies · <kbd className="font-sans">Esc</kbd> cancels
        </p>
      </div>
    );

    const overlay = frame && hasSrc ? (
      <div
        data-crop-overlay
        style={{
          position: 'fixed',
          left: frame.clip.left, top: frame.clip.top,
          width: frame.clip.width, height: frame.clip.height,
          overflow: 'hidden', zIndex: 30, touchAction: 'none',
        }}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          ref={containerRef}
          style={{
            position: 'absolute',
            left: frame.cx - frame.clip.left - frame.w / 2,
            top: frame.cy - frame.clip.top - frame.h / 2,
            width: frame.w, height: frame.h,
            transform: `rotate(${frame.angle}deg)`,
            transformOrigin: '50% 50%',
          }}
        >
          {renderFrame('desktop')}
        </div>
      </div>
    ) : null;

    return (
      <>
        {createPortal(panel, dockHost as HTMLElement)}
        {overlay ? createPortal(overlay, document.body) : null}
      </>
    );
  }

  /* ═════════════ MOBILE / FILL: dark-glass popup box ═════════════════════ */
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          style={{ background: 'rgba(4,6,10,0.72)' }}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-[50%] top-[50%] z-50 flex w-[94vw] max-w-[420px] max-h-[88dvh] translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-2xl outline-none duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          style={{
            background: 'linear-gradient(180deg, #161B22 0%, #0f141c 100%)',
            border: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 24px 64px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.04)',
            boxSizing: 'border-box',
          }}
        >
          {/* Header */}
          <div
            className="flex h-12 shrink-0 items-center justify-between pl-4 pr-2"
            style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
          >
            <DialogPrimitive.Title className="truncate text-sm font-semibold text-slate-100">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close"
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              <X size={18} />
            </DialogPrimitive.Close>
          </div>

          {/* Preview stage */}
          <div
            ref={setStageEl}
            className="relative flex min-h-[140px] items-center justify-center overflow-hidden"
            style={{
              flex: '1 1 320px',
              backgroundColor: '#0B0E13',
              backgroundImage:
                'linear-gradient(45deg, rgba(255,255,255,0.035) 25%, transparent 25%, transparent 75%, rgba(255,255,255,0.035) 75%), linear-gradient(45deg, rgba(255,255,255,0.035) 25%, transparent 25%, transparent 75%, rgba(255,255,255,0.035) 75%)',
              backgroundSize: '16px 16px',
              backgroundPosition: '0 0, 8px 8px',
            }}
          >
            {hasSrc ? (
              <div
                ref={containerRef}
                className="relative select-none"
                style={{ width: previewDisplayW, height: previewDisplayH, flexShrink: 0 }}
              >
                {/* Dimmed base: the container already has the layer's aspect ratio */}
                <img
                  src={previewSrc}
                  alt=""
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: 0.3, pointerEvents: 'none', userSelect: 'none' }}
                />
                {/* Full-brightness image clipped to the crop zone */}
                <img
                  src={previewSrc}
                  alt=""
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', clipPath: brightClip, pointerEvents: 'none', userSelect: 'none' }}
                />
                {renderFrame('mobile')}
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">Loading…</div>
            )}
          </div>

          {/* Controls */}
          <div
            className="shrink-0 space-y-2.5 px-3.5 pb-3.5 pt-3"
            style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
          >
            <div className={`-mx-0.5 flex gap-1.5 overflow-x-auto px-0.5 ${HIDE_SCROLLBAR}`}>
              {renderRatioPills('sheet')}
            </div>
            {renderTransformBar()}
            <div className="flex items-center gap-2 pt-0.5">
              <p className="min-w-0 flex-1 truncate text-[11px] tabular-nums text-slate-400" data-testid="crop-output">
                {outputLabel}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.04] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.09]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={!hasSrc}
                className="h-9 shrink-0 whitespace-nowrap rounded-lg px-4 text-xs font-semibold text-[#06090d] transition-opacity hover:opacity-90 disabled:opacity-40"
                style={{ background: ACCENT, boxShadow: '0 0 14px rgba(0,245,255,0.25)' }}
              >
                {applyLabel}
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
