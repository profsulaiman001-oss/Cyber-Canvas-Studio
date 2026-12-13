import { FabricImage, type Canvas, type FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { getBackgroundDef, renderBackgroundCanvas } from '@/data/backgroundLibrary';

/** Longest side (px) of the baked bitmap: crisp at 2x export, still light on phones. */
const MAX_RENDER = 2048;
const MIN_RENDER = 1600;

/** Marker stored in `_sourceName` (already serialized into undo history and `.spx`). */
const BG_MARK = 'Spiexel Background';

type BgMeta = FabricObject & { _name?: string; _isCustomName?: boolean; _uid?: string; _sourceName?: string };

const isBackgroundLayer = (o: FabricObject): boolean =>
  typeof (o as BgMeta)._sourceName === 'string' && (o as BgMeta)._sourceName!.startsWith(BG_MARK);

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode background'));
    img.src = src;
  });
}

/** Lets the "busy" state paint before the synchronous canvas work starts. */
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Paints a procedural background offscreen (no network) and places it as a
 * full-artboard image layer at the very bottom of the stack. The layer is
 * locked so it never steals taps from your design (unlock it from the Layers
 * panel to move or resize it). Adding another background replaces the
 * previous one, and the whole swap is a single Undo step. The bitmap is a
 * normal Fabric image, so undo/redo, project saves and `.spx` archives
 * (which pack it as a JPEG asset) work with no special handling.
 */
export async function addBackgroundLayer(
  controller: CanvasController,
  id: string,
  design: { width: number; height: number },
): Promise<boolean> {
  const def = getBackgroundDef(id);
  const canvasBefore = controller.getCanvas();
  if (!def || !canvasBefore) return false;

  await nextFrame();

  const dw = Math.max(1, design.width);
  const dh = Math.max(1, design.height);
  const longest = Math.min(MAX_RENDER, Math.max(MIN_RENDER, Math.max(dw, dh)));
  const k = longest / Math.max(dw, dh);
  const bitmap = renderBackgroundCanvas(id, Math.round(dw * k), Math.round(dh * k));
  if (!bitmap) return false;

  let element: HTMLImageElement;
  try {
    element = await loadImage(bitmap.toDataURL('image/jpeg', 0.92));
  } catch {
    return false;
  }

  // The tab/canvas may have been switched or disposed while rendering.
  const canvas: Canvas | null = controller.getCanvas();
  if (!canvas || canvas !== canvasBefore) return false;

  const img = new FabricImage(element, { objectCaching: false });
  img.set({
    left: 0,
    top: 0,
    scaleX: dw / (img.width || 1),
    scaleY: dh / (img.height || 1),
    selectable: false,
    evented: false,
  });
  img.setCoords();

  const meta = img as BgMeta;
  meta._name = `Background · ${def.name}`;
  meta._isCustomName = true;
  meta._sourceName = `${BG_MARK} · ${def.name}`;
  meta._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  // Swap out any earlier background layer so repeated taps never stack.
  canvas.getObjects().filter(isBackgroundLayer).forEach((old) => canvas.remove(old));

  canvas.add(img);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (canvas as any).sendObjectToBack(img);
  canvas.requestRenderAll();
  controller.syncObjects();
  return true;
}
