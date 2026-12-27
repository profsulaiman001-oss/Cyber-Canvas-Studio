/* Layer state for Slice Studio: what survives turning a layer into cut image layers. */
import { Shadow, util, type FabricObject } from 'fabric';

type Bag = Record<string, unknown>;

/* Settings that stay live on the new layers. Anything already painted into the cut pixels
   (fill, stroke, gradient, filters, corner radius, masks) is left out so it is not applied twice. */
const CARRIED = [
  '_depth3d', 'effect3D', '_contactShadow', '_castShadow', '_dropShadowOff', '_glow',
  '_innerShadow', 'innerShadow', '_texture', 'textEffects', 'animation', 'customProperties',
  'name', '_name', '_isCustomName', '_sourceName', 'globalCompositeOperation',
  'visible', 'selectable', 'evented',
  'lockMovementX', 'lockMovementY', 'lockRotation', 'lockScaling', 'lockScalingX', 'lockScalingY',
];
const TEXT_FX_LENGTHS = ['width', 'spread', 'distance', 'depth', 'paddingX', 'paddingY'];

const copyValue = <T,>(value: T): T =>
  (value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);

/* Multiplies the named numeric fields in place. */
function scaleFields(value: unknown, keys: string[], factor: number) {
  if (!value || typeof value !== 'object') return;
  const bag = value as Bag;
  for (const key of keys) if (typeof bag[key] === 'number') bag[key] = (bag[key] as number) * factor;
}

/**
 * Re-attaches `source`'s live settings to a cut layer. `fx` / `fy` are cut-image pixels per
 * source-object unit (1 for images, more or less for rasterised shapes and text), used to keep
 * lengths measured in object units the same size on screen.
 */
export function carryLayerState(
  source: FabricObject,
  layer: FabricObject,
  { fx, fy, split }: { fx: number; fy: number; split: boolean },
) {
  const from = source as unknown as Bag, to = layer as unknown as Bag;
  for (const key of CARRIED) if (from[key] !== undefined) to[key] = copyValue(from[key]);
  if (source.type === 'image' && from._layerTag !== undefined) to._layerTag = from._layerTag;
  // A perspective warp is relative to the whole frame, so cropped split halves cannot share it.
  if (!split && from._perspective !== undefined) to._perspective = copyValue(from._perspective);

  const factor = (fx + fy) / 2;
  scaleFields(to._innerShadow, ['blur'], factor);
  scaleFields(to._innerShadow, ['offsetX'], fx);
  scaleFields(to._innerShadow, ['offsetY'], fy);
  scaleFields(to._texture, ['scale'], factor);
  const stack = (to.textEffects as { stack?: unknown[] } | undefined)?.stack;
  stack?.forEach((item) => scaleFields(item, TEXT_FX_LENGTHS, factor));

  if (source.shadow) {
    const shadow = new Shadow({ ...(source.shadow as Shadow) });
    if (!shadow.nonScaling) {
      shadow.offsetX *= fx;
      shadow.offsetY *= fy;
      shadow.blur *= factor;
    }
    layer.shadow = shadow;
  }
}

/**
 * A canvas-positioned mask would land in the wrong place on the un-rotated working copy.
 * Re-express it relative to the object so it is cut into the pixels exactly where it was.
 */
export function bakeAbsoluteClip(source: FabricObject, copy: FabricObject) {
  if (!source.clipPath?.absolutePositioned || !copy.clipPath) return;
  util.applyTransformToObject(copy.clipPath, util.multiplyTransformMatrices(
    util.invertTransform(source.calcTransformMatrix()),
    source.clipPath.calcTransformMatrix(),
  ));
  copy.clipPath.absolutePositioned = false;
  copy.dirty = true;
}
