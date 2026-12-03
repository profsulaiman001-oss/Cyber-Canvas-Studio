import { Path, type Canvas, type FabricObject, type PathProps } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  DEFAULT_STROKE_WIDTH,
  DEFAULT_VIEWBOX,
  VECTOR_DEFAULT_COLOR,
  type VectorAsset,
} from '@/data/vectorLibrary';

/** Same longest-side size the built-in shapes use (DEFAULT_SHAPE_SIZE in useFabricCanvas). */
const TARGET_SIZE = 180;

const NUMBER_RE = /-?\d*\.?\d+/g;

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Multiplies every coordinate in a path string. Library assets only use
 * absolute M/L/H/V/C/Q/Z commands (no arcs), so scaling plain numbers is exact.
 * Baking the scale into the path (instead of scaleX/scaleY) keeps stroke widths,
 * the node editor and the Style panel working in real canvas pixels.
 */
function scalePathData(d: string, k: number): string {
  return d.replace(NUMBER_RE, (n) => String(round(parseFloat(n) * k)));
}

function parseViewBox(viewBox: string): { w: number; h: number } {
  const parts = viewBox.trim().split(/[\s,]+/).map(Number);
  const w = parts[2];
  const h = parts[3];
  return {
    w: Number.isFinite(w) && w > 0 ? w : 100,
    h: Number.isFinite(h) && h > 0 ? h : 100,
  };
}

/** Center of the visible canvas area in design coordinates (mirrors getCenter in useFabricCanvas). */
function getViewCenter(canvas: Canvas) {
  const vt = canvas.viewportTransform;
  const zoom = canvas.getZoom();
  return {
    cx: (canvas.width / 2 - (vt ? vt[4] : 0)) / zoom,
    cy: (canvas.height / 2 - (vt ? vt[5] : 0)) / zoom,
  };
}

/** Mirrors centerObjectAt in useFabricCanvas. */
function centerObjectAt(obj: FabricObject, centerX: number, centerY: number): void {
  const bounds = obj.getBoundingRect();
  obj.set({
    left: (obj.left ?? 0) + centerX - (bounds.left + bounds.width / 2),
    top: (obj.top ?? 0) + centerY - (bounds.top + bounds.height / 2),
  });
  obj.setCoords();
}

/**
 * Adds a vector library asset to the active canvas as a normal editable
 * Fabric Path: centered in the current view, selected, named in the layers
 * panel, and recorded in undo/redo through the canvas `object:added` handler
 * (the same path every built-in shape adder uses).
 */
export function addVectorElement(controller: CanvasController, asset: VectorAsset): void {
  const canvas = controller.getCanvas();
  if (!canvas) return;

  const { w, h } = parseViewBox(asset.viewBox ?? DEFAULT_VIEWBOX);
  const k = TARGET_SIZE / Math.max(w, h);
  const d = scalePathData(asset.d, k);

  const isStroke = asset.style === 'stroke';
  const options: Partial<PathProps> = isStroke
    ? {
        fill: 'transparent',
        stroke: VECTOR_DEFAULT_COLOR,
        strokeWidth: round((asset.strokeWidth ?? DEFAULT_STROKE_WIDTH) * k),
        strokeUniform: true,
        strokeLineCap: 'round',
        strokeLineJoin: 'round',
      }
    : {
        fill: VECTOR_DEFAULT_COLOR,
        strokeWidth: 0,
        strokeUniform: true,
        ...(asset.evenodd ? { fillRule: 'evenodd' as const } : {}),
      };
  const obj: FabricObject = new Path(d, options);

  const { cx, cy } = getViewCenter(canvas);
  centerObjectAt(obj, cx, cy);

  // Same metadata tagObj() applies to built-in shapes, with the asset's own
  // name so the Layers panel shows "Seal Badge" instead of a generic label.
  const meta = obj as FabricObject & { _name: string; _isCustomName: boolean; _uid: string };
  meta._name = asset.name;
  meta._isCustomName = true;
  meta._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;

  canvas.add(obj);
  canvas.setActiveObject(obj);
  canvas.renderAll();
}
