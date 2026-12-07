import {
  Ellipse,
  FabricImage,
  Gradient,
  Group,
  Path,
  Rect,
  util,
  type Canvas,
  type FabricObject,
} from 'fabric';
import {
  archPathData,
  getMockupDef,
  type MockupId,
  type MockupPart,
  type MockupPartRole,
  type MockupScreen,
} from '@/data/mockupLibrary';

/**
 * Mockup frames are ordinary Fabric Groups tagged with a plain-JSON `_mockup`
 * state (and each child with `_mockupRole`). Both names are in EXTRA_PROPS in
 * useFabricCanvas, so frames, the placed image, its crop and its clipPath
 * serialize through undo/redo, tab switching, project save/load and export
 * exactly like every other object.
 *
 * The placed image lives INSIDE the group (so it moves/scales/rotates with the
 * frame), between the screen background and the overlay parts (bezel, notch,
 * glare). It is cropped to the visible part of the screen (cropX/cropY) so its
 * bounds never leave the frame, and additionally clipped (clipPath) to the
 * screen shape (rounded rect / ellipse / arch).
 */

export type MockupFit = 'cover' | 'contain';

export interface MockupState {
  v: 1;
  id: MockupId;
  w: number;
  h: number;
  screen: MockupScreen;
  hasImage: boolean;
  fit: MockupFit;
  /** Extra zoom on top of the fit mode, 1 = none. */
  scale: number;
  /** Image offset, -100..100 (% of half the screen size). */
  offsetX: number;
  offsetY: number;
  /** Natural size of the placed image. */
  imgW: number;
  imgH: number;
  imageName?: string;
}

export type MockupLayoutPatch = Partial<Pick<MockupState, 'fit' | 'scale' | 'offsetX' | 'offsetY'>>;

type Meta = FabricObject & {
  _mockup?: MockupState;
  _mockupRole?: MockupPartRole | 'image';
  _sourceName?: string;
};

export const MOCKUP_MIN_SCALE = 1;
export const MOCKUP_MAX_SCALE = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ─── state access ─── */

export function isMockupFrame(obj: FabricObject | null | undefined): obj is Group {
  return !!obj && obj.type === 'group' && !!(obj as Meta)._mockup;
}

export function getMockupState(obj: FabricObject | null | undefined): MockupState | null {
  if (!isMockupFrame(obj)) return null;
  const s = (obj as Meta)._mockup as MockupState;
  if (!s.screen) return null;
  return {
    ...s,
    fit: s.fit === 'contain' ? 'contain' : 'cover',
    scale: clamp(Number(s.scale) || 1, MOCKUP_MIN_SCALE, MOCKUP_MAX_SCALE),
    offsetX: clamp(Number(s.offsetX) || 0, -100, 100),
    offsetY: clamp(Number(s.offsetY) || 0, -100, 100),
  };
}

function setState(frame: Group, state: MockupState): void {
  (frame as Meta)._mockup = state;
  frame.dirty = true;
}

const childRole = (o: FabricObject) => (o as Meta)._mockupRole;
const findRole = (frame: Group, role: MockupPartRole | 'image') =>
  frame.getObjects().find((o) => childRole(o) === role);

function markDirty(o: FabricObject): void {
  o.dirty = true;
  (o as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.().forEach(markDirty);
}

/* ─── building ─── */

function buildPart(part: MockupPart): FabricObject {
  const sw = part.stroke ? (part.strokeWidth ?? 1) : 0;
  const common = {
    // Fabric positions the outer (stroke-inclusive) box; shift so the stroke
    // is centred on the declared geometry.
    left: part.x - sw / 2,
    top: part.y - sw / 2,
    fill: part.gradient
      ? new Gradient({
          type: 'linear',
          gradientUnits: 'pixels',
          coords: { x1: 0, y1: 0, x2: 0, y2: part.h },
          colorStops: [
            { offset: 0, color: part.gradient[0] },
            { offset: 1, color: part.gradient[1] },
          ],
        })
      : (part.fill ?? 'transparent'),
    stroke: part.stroke ?? null,
    strokeWidth: sw,
    strokeUniform: true,
    strokeDashArray: part.dash ? [...part.dash] : null,
    opacity: part.opacity ?? 1,
  };
  let obj: FabricObject;
  if (part.kind === 'ellipse') {
    obj = new Ellipse({ ...common, rx: part.w / 2, ry: part.h / 2 });
  } else if (part.kind === 'path') {
    obj = new Path(part.d ?? '', common);
  } else {
    obj = new Rect({ ...common, width: part.w, height: part.h, rx: part.rx ?? 0, ry: part.rx ?? 0 });
  }
  (obj as Meta)._mockupRole = part.role;
  return obj;
}

export function buildMockupFrame(id: MockupId): Group | null {
  const def = getMockupDef(id);
  if (!def) return null;
  const group = new Group(def.parts.map(buildPart));
  setState(group, {
    v: 1,
    id: def.id,
    w: def.width,
    h: def.height,
    screen: { ...def.screen },
    hasImage: false,
    fit: 'cover',
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    imgW: 0,
    imgH: 0,
  });
  return group;
}

/* ─── image layout ─── */

function buildScreenClip(S: MockupScreen, s: number, icx: number, icy: number): FabricObject {
  const common = {
    originX: 'center' as const,
    originY: 'center' as const,
    left: (S.x + S.w / 2 - icx) / s,
    top: (S.y + S.h / 2 - icy) / s,
    fill: '#000000',
    stroke: null,
    strokeWidth: 0,
  };
  const w = S.w / s;
  const h = S.h / s;
  if (S.shape === 'ellipse') return new Ellipse({ ...common, rx: w / 2, ry: h / 2 });
  if (S.shape === 'arch') return new Path(archPathData(0, 0, w, h), common);
  return new Rect({ ...common, width: w, height: h, rx: S.r / s, ry: S.r / s });
}

/** Positions/crops/clips `img` for `state`, relative to the frame's body part. */
function layoutImage(frame: Group, img: FabricObject, state: MockupState): void {
  const body = findRole(frame, 'body');
  if (!body || !state.imgW || !state.imgH) return;
  const S = state.screen;
  const ox = body.left ?? 0; // frame-space (0,0) expressed in group-local coords
  const oy = body.top ?? 0;

  const base = state.fit === 'contain'
    ? Math.min(S.w / state.imgW, S.h / state.imgH)
    : Math.max(S.w / state.imgW, S.h / state.imgH);
  const s = base * state.scale;
  const cx = S.x + S.w / 2 + (state.offsetX / 100) * (S.w / 2);
  const cy = S.y + S.h / 2 + (state.offsetY / 100) * (S.h / 2);
  const left = cx - (state.imgW * s) / 2;
  const top = cy - (state.imgH * s) / 2;
  const L = Math.max(left, S.x);
  const R = Math.min(left + state.imgW * s, S.x + S.w);
  const T = Math.max(top, S.y);
  const B = Math.min(top + state.imgH * s, S.y + S.h);
  if (R - L < 1 || B - T < 1) return;

  const icx = (L + R) / 2;
  const icy = (T + B) / 2;
  img.set({
    originX: 'center',
    originY: 'center',
    angle: 0,
    flipX: false,
    flipY: false,
    scaleX: s,
    scaleY: s,
    cropX: (L - left) / s,
    cropY: (T - top) / s,
    width: (R - L) / s,
    height: (B - T) / s,
    left: ox + icx,
    top: oy + icy,
    clipPath: buildScreenClip(S, s, icx, icy),
  } as Partial<FabricObject>);
  img.setCoords();
  markDirty(img);
}

function relayout(frame: Group, img: FabricObject, state: MockupState): void {
  layoutImage(frame, img, state);
  // Re-tighten the group's bounds after children changed, then re-assert the
  // image placement (idempotent: both use the body as reference).
  (frame as unknown as { triggerLayout?: () => void }).triggerLayout?.();
  layoutImage(frame, img, state);
  frame.setCoords();
  markDirty(frame);
}

function setPlaceholdersVisible(frame: Group, visible: boolean): void {
  frame.getObjects().forEach((o) => {
    if (childRole(o) === 'placeholder') o.set('visible', visible);
  });
}

/* ─── public operations ─── */

export function setMockupImage(
  frame: Group,
  element: HTMLImageElement | HTMLCanvasElement,
  name?: string,
): boolean {
  const state = getMockupState(frame);
  if (!state) return false;
  const imgW = (element as HTMLImageElement).naturalWidth || element.width;
  const imgH = (element as HTMLImageElement).naturalHeight || element.height;
  if (!imgW || !imgH) return false;

  const old = findRole(frame, 'image');
  if (old) frame.remove(old);

  const img = new FabricImage(element as HTMLImageElement, { originX: 'center', originY: 'center' });
  (img as Meta)._mockupRole = 'image';
  if (name) (img as Meta)._sourceName = name;

  const next: MockupState = {
    ...state,
    hasImage: true,
    imgW,
    imgH,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    imageName: name,
  };
  setState(frame, next);
  layoutImage(frame, img, next); // sane size before entering the group

  const objects = frame.getObjects();
  const overlayIdx = objects.findIndex((o) => childRole(o) === 'overlay');
  frame.insertAt(overlayIdx === -1 ? objects.length : overlayIdx, img);

  setPlaceholdersVisible(frame, false);
  relayout(frame, img, next);
  return true;
}

export function updateMockupImage(frame: Group, patch: MockupLayoutPatch): boolean {
  const state = getMockupState(frame);
  const img = findRole(frame, 'image');
  if (!state || !state.hasImage || !img) return false;
  const next: MockupState = {
    ...state,
    fit: patch.fit ?? state.fit,
    scale: clamp(patch.scale ?? state.scale, MOCKUP_MIN_SCALE, MOCKUP_MAX_SCALE),
    offsetX: clamp(patch.offsetX ?? state.offsetX, -100, 100),
    offsetY: clamp(patch.offsetY ?? state.offsetY, -100, 100),
  };
  setState(frame, next);
  relayout(frame, img, next);
  return true;
}

export function clearMockupImage(frame: Group): boolean {
  const state = getMockupState(frame);
  if (!state) return false;
  const img = findRole(frame, 'image');
  if (img) frame.remove(img);
  setPlaceholdersVisible(frame, true);
  setState(frame, { ...state, hasImage: false, scale: 1, offsetX: 0, offsetY: 0, imgW: 0, imgH: 0, imageName: undefined });
  (frame as unknown as { triggerLayout?: () => void }).triggerLayout?.();
  frame.setCoords();
  markDirty(frame);
  return true;
}

/* ─── drag & drop support ─── */

/** Topmost mockup frame whose bounds contain the centre of a dragged image. */
export function findMockupFrameForImage(canvas: Canvas, image: FabricObject): Group | null {
  if (image.type !== 'image') return null;
  const center = image.getCenterPoint();
  const objs = canvas.getObjects();
  for (let i = objs.length - 1; i >= 0; i--) {
    const o = objs[i];
    if (o === image || !isMockupFrame(o) || o.visible === false) continue;
    const inv = util.invertTransform(o.calcTransformMatrix());
    const p = util.transformPoint(center, inv);
    if (Math.abs(p.x) <= o.width / 2 && Math.abs(p.y) <= o.height / 2) return o;
  }
  return null;
}

/** Transient overlay (never part of the object graph, so never serialized). */
export function drawMockupDropHighlight(ctx: CanvasRenderingContext2D, canvas: Canvas, frame: Group): void {
  const vpt = canvas.viewportTransform;
  const zoom = canvas.getZoom() || 1;
  const pts = frame.getCoords();
  if (!vpt || pts.length < 4) return;
  ctx.save();
  ctx.transform(vpt[0], vpt[1], vpt[2], vpt[3], vpt[4], vpt[5]);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,245,255,0.10)';
  ctx.fill();
  ctx.lineWidth = 2 / zoom;
  ctx.strokeStyle = '#00F5FF';
  ctx.shadowColor = 'rgba(0,245,255,0.7)';
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.restore();
}

/** Re-encodes non-data-URL sources (e.g. blob:) so history/project JSON stays restorable. */
export async function ensureDurableImageElement(
  el: HTMLImageElement | HTMLCanvasElement,
): Promise<HTMLImageElement | HTMLCanvasElement> {
  if (el instanceof HTMLImageElement && el.src.startsWith('data:')) return el;
  try {
    const w = (el as HTMLImageElement).naturalWidth || el.width;
    const h = (el as HTMLImageElement).naturalHeight || el.height;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(el, 0, 0, w, h);
    const url = c.toDataURL('image/png');
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode failed'));
      img.src = url;
    });
  } catch {
    return el;
  }
}
