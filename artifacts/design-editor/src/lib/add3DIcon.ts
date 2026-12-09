import { FabricImage, type Canvas, type FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { getThreeDIconDataUrl, getThreeDIconDef } from '@/data/threeDIconLibrary';

/** Longest side (px) of the PNG baked from the SVG recipe; enough for ~2× exports at the default placed size. */
const RASTER_SIZE = 512;
/** Longest side (design px) a freshly added icon is scaled to. */
const TARGET_SIZE = 220;

/** id → baked PNG data URL, so repeat taps never re-rasterize. */
const PNG_CACHE = new Map<string, string>();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode 3D icon'));
    img.src = src;
  });
}

/**
 * Rasterizes the offline SVG recipe into a PNG data URL (no network involved).
 * A baked bitmap is used on the canvas because it renders identically in every
 * WebView/Electron build and works with Fabric's image filters and exports.
 */
async function bakePng(id: string): Promise<string | null> {
  const cached = PNG_CACHE.get(id);
  if (cached) return cached;
  const svgUrl = getThreeDIconDataUrl(id);
  if (!svgUrl) return null;

  const svgImg = await loadImage(svgUrl);
  const nw = svgImg.naturalWidth || 1;
  const nh = svgImg.naturalHeight || 1;
  const k = RASTER_SIZE / Math.max(nw, nh);
  const w = Math.max(1, Math.round(nw * k));
  const h = Math.max(1, Math.round(nh * k));

  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(svgImg, 0, 0, w, h);
  const png = el.toDataURL('image/png');
  PNG_CACHE.set(id, png);
  return png;
}

/** Center of the visible canvas area in design coordinates (mirrors addVectorElement). */
function getViewCenter(canvas: Canvas) {
  const vt = canvas.viewportTransform;
  const zoom = canvas.getZoom();
  return {
    cx: (canvas.width / 2 - (vt ? vt[4] : 0)) / zoom,
    cy: (canvas.height / 2 - (vt ? vt[5] : 0)) / zoom,
    viewW: canvas.width / zoom,
    viewH: canvas.height / zoom,
  };
}

/**
 * Adds an offline 3D icon to the active canvas as a normal Fabric image:
 * centered in the current view, selected (handles/transform/layers work),
 * named in the Layers panel, and recorded in undo/redo by the canvas
 * `object:added` handler, exactly like the vector library and built-in shapes.
 */
export async function add3DIcon(controller: CanvasController, id: string): Promise<void> {
  const def = getThreeDIconDef(id);
  const canvasBefore = controller.getCanvas();
  if (!def || !canvasBefore) return;

  let png: string | null = null;
  try {
    png = await bakePng(id);
  } catch {
    png = null;
  }
  if (!png) return;

  let element: HTMLImageElement;
  try {
    element = await loadImage(png);
  } catch {
    return;
  }

  // The tab/canvas may have been switched or disposed while the bitmap decoded.
  const canvas = controller.getCanvas();
  if (!canvas || canvas !== canvasBefore) return;

  const img = new FabricImage(element);
  const { cx, cy, viewW, viewH } = getViewCenter(canvas);
  const longest = Math.max(img.width || 1, img.height || 1);
  const size = Math.min(TARGET_SIZE, Math.min(viewW, viewH) * 0.6);
  img.scale(size / longest);
  img.set({ left: cx - img.getScaledWidth() / 2, top: cy - img.getScaledHeight() / 2 });
  img.setCoords();

  const meta = img as FabricObject & {
    _name: string;
    _isCustomName: boolean;
    _uid: string;
    _sourceName: string;
  };
  meta._name = `${def.name} 3D Icon`;
  meta._isCustomName = true;
  meta._sourceName = `${def.name} 3D Icon`;
  meta._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  canvas.add(img);
  canvas.setActiveObject(img);
  canvas.renderAll();
}
