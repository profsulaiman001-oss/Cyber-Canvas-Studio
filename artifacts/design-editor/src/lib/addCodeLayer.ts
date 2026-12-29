import { FabricText, Group, Path, Point, Rect, type FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { buildCode, type CodeSpec } from './codeGen';

export type CodeObject = FabricObject & { _spxCode?: CodeSpec };

/** Layer state that must survive an in-place update of an existing code. */
const KEEP = [
  'scaleX', 'scaleY', 'angle', 'flipX', 'flipY', 'skewX', 'skewY', 'opacity', 'visible', 'shadow', 'clipPath',
  'globalCompositeOperation', 'selectable', 'evented', 'lockMovementX', 'lockMovementY', 'lockRotation',
  'lockScalingX', 'lockScalingY', '_uid', '_name', '_isCustomName', '_layerTag', '_texture', '_depth3d',
  '_innerShadow', '_glow', '_dropShadowOff', '_contactShadow', '_castShadow', '_perspective', 'animation',
];

/** Inserts a new vector code layer, or rebuilds `target` in place. One undo step either way. */
export function placeCode(controller: CanvasController, spec: CodeSpec, target?: CodeObject | null): void {
  const canvas = controller.getCanvas();
  if (!canvas) return;
  const geo = buildCode(spec);
  const corner = { originX: 'left' as const, originY: 'top' as const, strokeWidth: 0 };
  const parts: FabricObject[] = [
    new Rect({ ...corner, left: 0, top: 0, width: geo.width, height: geo.height, fill: spec.transparent ? 'transparent' : spec.bg }),
  ];
  const bars = new Path(geo.path, { strokeWidth: 0, fill: spec.fg });
  // Keep the path where its coordinates say, inside the quiet zone.
  bars.setPositionByOrigin(bars.pathOffset, 'center', 'center');
  parts.push(bars);
  if (geo.text) {
    parts.push(new FabricText(geo.text.value, {
      left: geo.text.x, top: geo.text.y, originX: 'center', originY: 'top',
      fontFamily: 'monospace', fontSize: geo.text.size, fill: spec.fg,
    }));
  }
  const group = new Group(parts) as Group & CodeObject & Record<string, unknown>;
  group._spxCode = { ...spec };

  const old = target && canvas.getObjects().includes(target) ? target : null;
  if (old) {
    const source = old as unknown as Record<string, unknown>;
    for (const key of KEEP) if (source[key] !== undefined) (group as Record<string, unknown>)[key] = source[key];
    group.setPositionByOrigin(old.getCenterPoint(), 'center', 'center');
    canvas.insertAt(canvas.getObjects().indexOf(old), group);
    canvas.remove(old);
  } else {
    group._name = spec.kind === 'qr' ? 'QR Code' : 'Barcode';
    group._isCustomName = true;
    group._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const zoom = canvas.getZoom();
    const vt = canvas.viewportTransform;
    group.setPositionByOrigin(
      new Point((canvas.width / 2 - vt[4]) / zoom, (canvas.height / 2 - vt[5]) / zoom),
      'center', 'center',
    );
    canvas.add(group);
  }
  group.setCoords();
  canvas.setActiveObject(group);
  canvas.requestRenderAll();
  controller.syncObjects();
  controller.pushUndoNow();
}
