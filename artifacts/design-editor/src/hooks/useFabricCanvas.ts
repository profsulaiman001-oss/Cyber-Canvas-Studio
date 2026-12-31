import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { getFilterBackend,
  Canvas,
  StaticCanvas,
  Rect,
  Circle,
  Triangle,
  Line,
  IText,
  Textbox,
  FabricImage,
  Path,
  Group,
  Shadow,
  Point,
  FabricObject,
  ActiveSelection,
  Gradient,
  Pattern,
  util,
  filters,
} from 'fabric';
import type { TPointerEvent } from 'fabric';
import type { SelectionMode } from '@/store/editorStore';
import '@/lib/fabricWordSpacing';
import { installPerspectiveHook, getPerspectiveDisplayQuad } from '@/lib/perspectiveLayer';
import { installCurvedTextHook } from '@/lib/curvedText';
import { installTextEffectsHook } from '@/lib/textEffectStack';
import { installTextFxRenderHook } from '@/lib/textFxRender';
import { installGroundShadowHook } from '@/lib/groundShadow';
import { loadAppSettings } from '@/lib/appSettings';
import {
  MIN_ZOOM, MAX_ZOOM, getPanMargin, getCenteredScroll, normalizeWheelDelta, wheelZoomFactor,
} from '@/lib/panGeometry';
import { StampBrush, resetBrushPreviewBlend, type StampBrushOptions } from '@/lib/stampBrush';
import {
  appendCornerRadiusPath,
  buildCornerRadiusPathData,
} from '@/lib/radiusUtils';
import { computeBackgroundFit, loadImageElement, repaintCanvasSurface, type CanvasBgFit } from '@/lib/canvasBackground';
import { buildGradientLut, gradientSignature, normalizeStops, smoothStops } from '@/lib/gradientUtils';
import { describeNodeSmoothness, smoothNode, type PathCommand } from '@/lib/vectorSmooth';
import {
  arcFromDrag, arcThroughPoints, pathToString, reversePath, reversedNodeIndex, splitPathAt,
  type Pt,
} from '@/lib/vectorDraw';
import { getCardinalAngleSnap, resolveAxisSnap, type SnapAxisLock } from '@/lib/snapEngine';
import type { CornerRadiusValues } from '@/types/canvas';
import {
  buildMockupFrame,
  clearMockupImage,
  drawMockupDropHighlight,
  ensureDurableImageElement,
  findMockupFrameForImage,
  getMockupState,
  isMockupFrame,
  setMockupImage,
  updateMockupImage,
  type MockupLayoutPatch,
} from '@/lib/mockupFrames';
import { getMockupDef, type MockupId } from '@/data/mockupLibrary';
import {
  blendModeToCompositeOp,
  DEFAULT_TEXTURE_BLEND,
  DEFAULT_TEXTURE_SCALE,
  DEFAULT_TEXTURE_STRENGTH,
  getTextureNaturalWidth,
  resolveTextureSource,
  type ObjectTexture,
} from '@/lib/textureLibrary';

type RectWithCornerRadii = Rect & { cornerRadii?: CornerRadiusValues };

const cornerRadiusPatchMarker = Symbol.for('spiexel.fabric.corner-radius-renderer');
const rectPrototype = Rect.prototype as unknown as Record<PropertyKey, unknown>;

if (!rectPrototype[cornerRadiusPatchMarker]) {
  const nativeRectRender = Rect.prototype._render;
  const nativeRectToSvg = Rect.prototype._toSVG;

  Object.defineProperty(rectPrototype, cornerRadiusPatchMarker, { value: true });
  Object.defineProperty(rectPrototype, '_render', {
    configurable: true,
    writable: true,
    value: function (this: RectWithCornerRadii, ctx: CanvasRenderingContext2D) {
      if (!this.cornerRadii) {
        nativeRectRender.call(this, ctx);
        return;
      }
      const scaling = this.getObjectScaling();
      ctx.beginPath();
      appendCornerRadiusPath(
        ctx,
        this.width,
        this.height,
        this.cornerRadii,
        scaling.x,
        scaling.y,
      );
      this._renderPaintInOrder(ctx);
    },
  });
  Object.defineProperty(rectPrototype, '_toSVG', {
    configurable: true,
    writable: true,
    value: function (this: RectWithCornerRadii) {
      if (!this.cornerRadii) return nativeRectToSvg.call(this);
      const scaling = this.getObjectScaling();
      const path = buildCornerRadiusPathData(
        this.width,
        this.height,
        this.cornerRadii,
        scaling.x,
        scaling.y,
      );
      return ['<path ', 'COMMON_PARTS', `d="${path}" />\n`];
    },
  });
}

if (!Rect.cacheProperties.includes('cornerRadii')) {
  Rect.cacheProperties.push('cornerRadii');
}

/* ── Color utilities for decoupled fill / stroke opacity ─────────────────── */
/**
 * Parse any CSS color to its RGB triple, preserving the original RGB even
 * when the existing alpha is 0.  The canvas-based approach fails for zero-alpha
 * colors because the browser composites against the clear background and
 * getImageData returns [0,0,0,0] → RGB is lost as black.  We therefore parse
 * rgba/rgb strings directly first, and only fall back to canvas for named
 * colors and hex values where alpha is never an issue.
 */
function _cssColorToRgb(cssColor: string): [number, number, number] | null {
  if (!cssColor) return null;
  // Direct parse for rgb/rgba — avoids canvas black-on-zero-alpha bug
  const rgbaMatch = cssColor.match(
    /rgba?\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i,
  );
  if (rgbaMatch) {
    return [
      Math.round(parseFloat(rgbaMatch[1])),
      Math.round(parseFloat(rgbaMatch[2])),
      Math.round(parseFloat(rgbaMatch[3])),
    ];
  }
  // Fallback: canvas render for hex / named colors (these always have full alpha)
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = cssColor;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  } catch { return null; }
}
/** Extract the alpha component from a CSS color string (defaults to 1). */
export function extractColorAlpha(cssColor: string): number {
  const m = cssColor?.match?.(/rgba\s*\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/i);
  return m ? Math.max(0, Math.min(1, parseFloat(m[1]))) : 1;
}
/** Rebuild a CSS color string with a new alpha channel. */
export function withAlpha(cssColor: string, alpha: number): string {
  const rgb = _cssColorToRgb(cssColor);
  if (!rgb) return cssColor;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}
/** Strip alpha from a color, returning an opaque `rgb(...)` string. */
export function opaqueColor(cssColor: string): string {
  const rgb = _cssColorToRgb(cssColor);
  if (!rgb) return cssColor;
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

/**
 * Fabric can keep a raster image in its object cache after a property-only
 * update. That is especially visible in Android WebView and Electron, where
 * the GPU-backed bitmap may not be invalidated by requestRenderAll alone.
 * Mark the complete object tree dirty and re-apply image filters before the
 * next render so opacity changes are reflected everywhere.
 */
function invalidateFabricObject(target: FabricObject): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dirtyTarget = target as FabricObject & { dirty?: boolean; setDirty?: (dirty?: boolean) => void };
  dirtyTarget.dirty = true;
  dirtyTarget.setDirty?.(true);

  if (target.type === 'image') {
    const image = target as FabricImage & { applyFilters?: () => void };
    if (image.filters?.length) image.applyFilters?.();
  }

  // Groups and active selections can contain raster children whose caches
  // need invalidation independently from the parent container.
  const children = (target as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.() ?? [];
  children.forEach(invalidateFabricObject);
}

function markFabricObjectTreeDirty(target: FabricObject): void {
  const cachedObject = target as FabricObject & {
    dirty?: boolean;
    setDirty?: (dirty?: boolean) => void;
    getObjects?: () => FabricObject[];
  };
  cachedObject.dirty = true;
  cachedObject.setDirty?.(true);
  cachedObject.getObjects?.().forEach(markFabricObjectTreeDirty);
}

export type GradientFillType = 'linear' | 'radial' | 'angular';

interface GradientOrigin {
  x: number;
  y: number;
}

function loadLocalImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Could not read local image'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Local image data is empty'));
        return;
      }
      const image = new Image();
      // Data URLs from FileReader are local and same-origin. Leaving
      // crossOrigin unset avoids browsers rejecting the decoded image.
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode local image'));
      image.src = src;
    };
    reader.readAsDataURL(file);
  });
}

function cssColorToRgba(cssColor: string): [number, number, number, number] {
  const trimmed = cssColor.trim();
  const hex = trimmed.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const value = hex[1];
    const expanded = value.length === 3 || value.length === 4
      ? value.split('').map((part) => part + part).join('')
      : value;
    if (expanded.length === 6 || expanded.length === 8) {
      return [
        parseInt(expanded.slice(0, 2), 16),
        parseInt(expanded.slice(2, 4), 16),
        parseInt(expanded.slice(4, 6), 16),
        expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1,
      ];
    }
  }
  const rgbMatch = trimmed.match(
    /rgba?\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  );
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[1])))),
      Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[2])))),
      Math.max(0, Math.min(255, Math.round(parseFloat(rgbMatch[3])))),
      rgbMatch[4] === undefined ? 1 : Math.max(0, Math.min(1, parseFloat(rgbMatch[4]))),
    ];
  }
  const rgb = _cssColorToRgb(trimmed) ?? [0, 0, 0];
  return [rgb[0], rgb[1], rgb[2], extractColorAlpha(trimmed)];
}

/** 4x4 Bayer matrix (0..15) used to dither the Angular ramp. */
const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const angularCanvasCache = new Map<string, HTMLCanvasElement>();

/**
 * Fabric has native linear and radial gradients, but no conical gradient.
 * Render the sweep into a reusable canvas and scale it to the object.
 * Colours come from a high-resolution float LUT (alpha-weighted blend, same
 * maths as the CSS preview) and are ordered-dithered before quantising so slow
 * ramps do not show 8-bit banding. Results are cached so the object fill, the
 * background and the panel re-renders never rebuild an identical sweep.
 */
function createAngularGradientCanvas(
  width: number,
  height: number,
  stops: { offset: number; color: string }[],
  angleDeg: number,
  origin: GradientOrigin,
): HTMLCanvasElement {
  const maxDimension = 640;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const renderWidth = Math.max(2, Math.round(width * scale));
  const renderHeight = Math.max(2, Math.round(height * scale));
  const normalizedAngle = ((angleDeg % 360) + 360) % 360;
  const cacheKey = [
    renderWidth, renderHeight,
    normalizedAngle.toFixed(2),
    origin.x.toFixed(4), origin.y.toFixed(4),
    gradientSignature(stops),
  ].join('/');
  const cached = angularCanvasCache.get(cacheKey);
  if (cached) {
    // Refresh recency.
    angularCanvasCache.delete(cacheKey);
    angularCanvasCache.set(cacheKey, cached);
    return cached;
  }

  const gradientCanvas = document.createElement('canvas');
  gradientCanvas.width = renderWidth;
  gradientCanvas.height = renderHeight;
  const context = gradientCanvas.getContext('2d');
  if (!context) return gradientCanvas;

  const image = context.createImageData(renderWidth, renderHeight);
  const originX = Math.max(0, Math.min(1, origin.x)) * renderWidth;
  const originY = Math.max(0, Math.min(1, origin.y)) * renderHeight;
  const lut = buildGradientLut(stops);
  const lutMax = lut.length / 4 - 1;
  const data = image.data;

  for (let y = 0; y < renderHeight; y += 1) {
    for (let x = 0; x < renderWidth; x += 1) {
      // Sample at the pixel centre for a symmetric, seam-stable sweep.
      const theta = (Math.atan2(y + 0.5 - originY, x + 0.5 - originX) * 180) / Math.PI;
      const position = ((((theta - normalizedAngle) % 360) + 360) % 360) / 360;
      const index = Math.min(lutMax, Math.round(position * lutMax)) * 4;
      const dither = (BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) / 16 - 0.5;
      const pixel = (y * renderWidth + x) * 4;
      data[pixel] = lut[index] + dither;
      data[pixel + 1] = lut[index + 1] + dither;
      data[pixel + 2] = lut[index + 2] + dither;
      data[pixel + 3] = lut[index + 3] + dither;
    }
  }
  context.putImageData(image, 0, 0);
  angularCanvasCache.set(cacheKey, gradientCanvas);
  while (angularCanvasCache.size > 6) {
    const oldest = angularCanvasCache.keys().next().value;
    if (oldest === undefined) break;
    angularCanvasCache.delete(oldest);
  }
  return gradientCanvas;
}

export type LayerTag = 'red' | 'cyan' | 'yellow' | 'green' | 'purple';
export type LayerLockMode = 'unlocked' | 'movement' | 'full';
export type LayerBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge';
export type LayerExportFormat = 'png' | 'svg';

export interface ObjectMeta {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  selectable: boolean;
  fill?: string;
  stroke?: string;
  opacity: number;
  imgSrc?: string;
  thumbnailSrc?: string;
  tag?: LayerTag;
  lockMode: LayerLockMode;
  blendMode: LayerBlendMode;
  parentId?: string;
  children?: ObjectMeta[];
}

export interface LayerOrderNode {
  id: string;
  children: LayerOrderNode[];
}

export interface CanvasBgConfig {
  /** `image` paints a photo / textured artwork as the artboard background. */
  type: 'solid' | 'transparent' | 'gradient' | 'image';
  /** Solid colour. For `image` it is the fill shown behind a letterboxed ("Fit") image. */
  color: string;
  gradientType: 'linear' | 'radial' | 'angular';
  gradientStops: { offset: number; color: string }[];
  gradientAngle: number;
  gradientOrigin: { x: number; y: number };
  radialRadius: number;
  /**
   * Image backgrounds only (all optional, so older projects and `.spx` files
   * load unchanged). The pixels themselves live on the Fabric canvas as its
   * `backgroundImage`; the config only records which artwork it is and how it fits.
   */
  /** A preset id from the artwork library, or `upload` for a photo picked from the device. */
  imageId?: string;
  /** Display name of an uploaded photo. */
  imageName?: string;
  /** `cover` fills the artboard (cropped); `contain` shows the whole image. */
  imageFit?: 'cover' | 'contain';
}

export type AlignType = 'left' | 'right' | 'top' | 'bottom' | 'centerH' | 'centerV';
export type BrushPreset = 'standard' | 'glow' | 'airbrush';

export interface DragInfo {
  w: number;
  h: number;
  angle: number;
  clientX: number;
  clientY: number;
  angleSnapped: boolean;
}

export interface SmartGuide {
  axis: 'vertical' | 'horizontal';
  position: number;
}

function getEventClientPoint(event: unknown): { x?: number; y?: number } {
  if (!event || typeof event !== 'object') return {};
  const pointerEvent = event as {
    clientX?: number;
    clientY?: number;
    touches?: ArrayLike<{ clientX: number; clientY: number }>;
    changedTouches?: ArrayLike<{ clientX: number; clientY: number }>;
  };
  const touch = pointerEvent.changedTouches?.[0] ?? pointerEvent.touches?.[0];
  return {
    x: Number.isFinite(pointerEvent.clientX) ? pointerEvent.clientX : touch?.clientX,
    y: Number.isFinite(pointerEvent.clientY) ? pointerEvent.clientY : touch?.clientY,
  };
}

/**
 * Fabric treats `event[selectionKey] === true` as "additive selection" (Shift
 * on desktop). Touch screens have no Shift key, so in Multi Selection mode we
 * stamp this synthetic flag onto the native pointer event (see the
 * `mouse:down:before` handler) and register it as an extra selection key.
 */
const MULTI_SELECT_EVENT_FLAG = '__spiexelMultiSelect';
/** A press longer than this is a long-press (context menu), never a toggle tap. */
const MULTI_TAP_MAX_DURATION_MS = 450;
const MIN_UNDO_STEPS = 20;
const MAX_UNDO_STEPS = 100;
const MAX_UNDO_CHARS = 16_000_000;
/** Max finger / cursor travel (client px) that still counts as a tap. */
const MULTI_TAP_SLOP_TOUCH_PX = 10;
const MULTI_TAP_SLOP_MOUSE_PX = 4;

/** Bookkeeping for a press that began on an already-selected object in Multi mode. */
interface MultiSelectTap {
  object: FabricObject;
  activeObject: FabricObject;
  startX: number;
  startY: number;
  startLeft: number;
  startTop: number;
  startTime: number;
  slop: number;
  exceeded: boolean;
}

/**
 * Portable copy of one document's undo/redo history. The document tab system
 * captures this when a tab is deactivated and restores it when the tab is
 * re-activated, so every open design keeps its own isolated history.
 */
export interface CanvasHistoryState {
  undo: string[];
  redo: string[];
  last: string;
  /** [ref, source] pairs for the interned data-URL assets the snapshots reference. */
  assets: [string, string][];
}

interface UseFabricCanvasOptions {
  width: number;
  height: number;
  onSelectionChange: (ids: string[]) => void;
  onCanvasChanged: () => void;
  onUndoRedoChange: (canUndo: boolean, canRedo: boolean) => void;
  /**
   * Fired after Undo / Redo has restored a snapshot, with a description of the
   * artboard background that is now painted, so the editor's background config
   * (and the Canvas Background panel) can follow it.
   */
  onBackgroundRestored?: (painted: PaintedBackground) => void;
}

/** What the artboard background currently paints, in the shape of a serialized canvas. */
export interface PaintedBackground {
  background: unknown;
  backgroundImage?: { _bgImageId?: string; _bgFit?: CanvasBgFit };
}

type BackgroundImageObject = FabricImage & { _bgImageId?: string; _bgFit?: CanvasBgFit };

function getBackgroundImage(c: Canvas): BackgroundImageObject | null {
  return ((c as unknown as { backgroundImage?: BackgroundImageObject }).backgroundImage) ?? null;
}

/** Cover / contain the artboard with the background image, centred. */
function fitBackgroundImage(c: Canvas, width: number, height: number, fit: CanvasBgFit): void {
  const img = getBackgroundImage(c);
  if (!img) return;
  const { scale, left, top } = computeBackgroundFit(img.width || 1, img.height || 1, width, height, fit);
  img.set({
    originX: 'center',
    originY: 'center',
    left,
    top,
    scaleX: scale,
    scaleY: scale,
    angle: 0,
    flipX: false,
    flipY: false,
    selectable: false,
    evented: false,
    objectCaching: false,
  });
  img._bgFit = fit;
  img.setCoords();
}

function describePaintedBackground(c: Canvas): PaintedBackground {
  const fill = (c as unknown as { backgroundColor?: unknown }).backgroundColor;
  let background: unknown = null;
  if (typeof fill === 'string') {
    background = fill;
  } else if (fill && typeof fill === 'object') {
    const g = fill as { type?: string; coords?: unknown; colorStops?: unknown };
    // Patterns (angular gradients) cannot be described; Fabric gradients can.
    background = g.type === 'linear' || g.type === 'radial'
      ? { type: g.type, coords: g.coords, colorStops: g.colorStops }
      : { type: 'pattern' };
  }
  const img = getBackgroundImage(c);
  return {
    background,
    backgroundImage: img ? { _bgImageId: img._bgImageId, _bgFit: img._bgFit } : undefined,
  };
}

export interface PenPoint {
  x: number;
  y: number;
  /** Outgoing bezier control handle (absolute design coords). Null = corner/straight. */
  cpOut?: { x: number; y: number };
  /** Incoming bezier control handle (mirrored from drag, absolute design coords). */
  cpIn?: { x: number; y: number };
}

/** Drag-to-draw creation tools that share the pen tool session. */
import { buildBrushStroke, previewBrushStroke, DEFAULT_BRUSH, type BrushSettings } from '@/lib/brushStroke';

export type VectorDrawTool = 'freehand' | 'arc';

/** Live overlay for the Freehand / Arc tools, in design coordinates. */
export interface DrawPreview {
  path: PathCommand[];
  markers: Pt[];
  /** Freehand brush appearance; absent for Arc. */
  brush?: { width: number; filled: boolean };
}

/**
 * Swap a path's geometry without moving what stays unchanged. Bounds are taken
 * from a freshly built Fabric path (the same maths used when undo / redo or a
 * project reload rebuilds it), so the shape cannot drift afterwards.
 */
function replacePathGeometry(obj: FabricObject, commands: PathCommand[]): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const target = obj as any;
  /** Where path-space (0, 0) currently lands on the canvas. */
  const origin = () => util.transformPoint(
    new Point(-target.pathOffset.x, -target.pathOffset.y),
    obj.calcTransformMatrix(),
  );
  const before = origin();
  const probe = new Path(pathToString(commands));
  target.set({ path: probe.path, width: probe.width, height: probe.height });
  target.pathOffset = new Point(probe.pathOffset.x, probe.pathOffset.y);
  obj.setCoords();
  let delta = before.subtract(origin());
  const parent = target.group as FabricObject | undefined;
  if (parent) delta = util.transformPoint(delta, util.invertTransform(parent.calcTransformMatrix()), true);
  obj.setPositionByOrigin(obj.getCenterPoint().add(delta), 'center', 'center');
  obj.dirty = true;
  obj.setCoords();
}

export interface VectorAnchor {
  cmdIdx: number;
  commandType: 'M' | 'L' | 'C' | 'Q';
  xOff: number;
  yOff: number;
  localX: number;
  localY: number;
  screenX: number;
  screenY: number;
  kind: 'anchor' | 'handle';
  /** Zero-based anchor node index that owns this point or tangent handle. */
  nodeIndex: number;
  pairScreenX: number | null;
  pairScreenY: number | null;
  /** Local coords of the anchor this handle belongs to (for mirror math) */
  anchorLocalX?: number;
  anchorLocalY?: number;
  /** Sibling handle location in path for Photoshop-style symmetric mirroring */
  mirrorCmdIdx?: number;
  mirrorXOff?: number;
  mirrorYOff?: number;
  /** A linear segment's virtual tangent, promoted to a cubic only when dragged. */
  virtualSegment?: {
    role: 'out' | 'in';
    start: { x: number; y: number };
    end: { x: number; y: number };
    closesPath: boolean;
  };
}

const HISTORY_ASSET_REF_PREFIX = '__spiexel_history_asset__:';
const EXTRA_PROPS = [
  'textEffects',
  // Fabric/native and compatibility names used by serialized objects.
  'id',
  'name',
  'cornerRadius',
  'cornerRadii',
  'innerShadow',
  'effect3D',
  'shadow',
  'filters',
  'selectable',
  'evented',
  'customProperties',
  'rx',
  'ry',
  '_uid',
  '_name',
  '_isCustomName',
  '_layerTag',
  'globalCompositeOperation',
  'lockMovementX',
  'lockMovementY',
  'lockRotation',
  'lockScaling',
  'lockScalingX',
  'lockScalingY',
  '_sourceName',
  '_origFill',
  '_innerShadow',
  '_dropShadowOff',
  '_contactShadow',
  '_castShadow',
  '_textureKey',
  '_texture',
  '_depth3d',
  '_glow',
  'characterSpans',
  'wordSpacing',
  'typographyNeon',
  'typographyTransform',
  'typographyOriginalText',
  // Text Effects & Typography Studio: curved/path text + applied preset id.
  '_textCurve',
  '_textEffect',
  '_gradientConfig',
  '_adjustmentBase',
  '_adjustments',
  '_isPenAux',
  '_isAuxLayer',
  // Non-destructive Perspective (4 relative corner offsets), any layer type.
  '_perspective',
  // Animation Studio: optional per-layer motion presets ({ in, loop, out }).
  'animation',
  // Mockup frames: frame state on the group, role on every child part/image.
  '_mockup',
  '_mockupRole',
  // Offline QR / barcode layers: the editable payload and styling.
  '_spxCode',
  // Canvas Background image (serialized on Fabric's `backgroundImage`).
  '_bgImageId',
  '_bgFit',
];
export const FABRIC_EDITOR_CLONE_PROPS = EXTRA_PROPS;
function autoLayerName(obj: FabricObject, kind = obj.type): string {
  const o = obj as FabricObject & Record<string, unknown>;
  const labels: Record<string, string> = {
    rect: 'Rectangle Shape',
    circle: 'Circle Shape',
    triangle: 'Triangle Shape',
    line: 'Line Shape',
    path: 'Vector Shape',
    image: 'Hero Image',
    group: 'Group Folder',
    'i-text': 'Heading Text',
    text: 'Heading Text',
    textbox: 'Heading Text',
    brush: 'Brush Stroke',
    star: 'Star Shape',
    hexagon: 'Hexagon Shape',
    pentagon: 'Pentagon Shape',
    heart: 'Heart Shape',
    arrow: 'Arrow Shape',
  };

  if (kind === 'image') {
    const sourceName = typeof o._sourceName === 'string' ? o._sourceName : '';
    const baseName = sourceName.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
    if (baseName) {
      const title = baseName.replace(/\b\w/g, (char) => char.toUpperCase());
      return `${title} Image`;
    }
  }

  if (kind === 'i-text' || kind === 'text' || kind === 'textbox') {
    const text = typeof o.text === 'string' ? o.text.replace(/\s+/g, ' ').trim() : '';
    if (text && text !== 'Tap to edit' && text !== 'New Text') {
      return `${text.slice(0, 28)}${text.length > 28 ? '…' : ''} Text`;
    }
  }

  return labels[kind] || 'Object';
}

/** A top-level layer the Select menu may pick: not helper geometry, visible and not locked. */
function isPickableLayer(obj: FabricObject): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = obj as any;
  if (o._isPenAux || o._isAuxLayer) return false;
  if (obj.visible === false || obj.selectable === false || obj.evented === false) return false;
  const movementLocked = o.lockMovementX === true && o.lockMovementY === true
    && o.lockRotation === true && o.lockScalingX === true && o.lockScalingY === true;
  return !movementLocked;
}

/** Coarse layer category used by Select > Select Same Type. */
function layerKind(obj: FabricObject): string {
  const type = obj.type || 'object';
  if (type === 'i-text' || type === 'text' || type === 'textbox') return 'text';
  if (['rect', 'circle', 'ellipse', 'triangle', 'polygon', 'polyline', 'line'].includes(type)) return 'shape';
  return type;
}

function objId(obj: FabricObject): string {
  if (!obj.get('_uid')) {
    (obj as FabricObject & { _uid: string })._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
  return (obj as FabricObject & { _uid: string })._uid;
}

/* Render the actual Fabric object into a transparent preview. Unlike a CSS
 * swatch, this preserves gradients, patterns, strokes, opacity, filters, and
 * image textures. Keep the background transparent: the panel supplies its own
 * dark preview surface instead of baking a grey checkerboard into the image. */
let thumbCanvas: HTMLCanvasElement | null = null;
function renderLayerThumbnail(obj: FabricObject): string | undefined {
  try {
    if (obj.type === 'group') {
      const group = obj as FabricObject & {
        toDataURL?: (options?: { format?: 'png'; multiplier?: number }) => string;
      };
      const groupThumbnail = group.toDataURL?.({ format: 'png', multiplier: Math.min(0.5, 96 / Math.max(1, obj.getScaledWidth(), obj.getScaledHeight())) });
      if (groupThumbnail) return groupThumbnail;
    }

    const size = 96;
    const canvas = (thumbCanvas ??= document.createElement('canvas'));
    canvas.width = size; // also clears the previous preview
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const scaledW = Math.max(1, obj.getScaledWidth());
    const scaledH = Math.max(1, obj.getScaledHeight());
    const fit = Math.min((size - 14) / scaledW, (size - 14) / scaledH);
    const scaleX = fit * Math.max(0.001, Math.abs(obj.scaleX ?? 1)) * (obj.flipX ? -1 : 1);
    const scaleY = fit * Math.max(0.001, Math.abs(obj.scaleY ?? 1)) * (obj.flipY ? -1 : 1);

    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(((obj.angle ?? 0) * Math.PI) / 180);
    ctx.scale(scaleX, scaleY);
    ctx.globalAlpha = Math.max(0, Math.min(1, obj.opacity ?? 1));

    const render = (obj as FabricObject & {
      _render?: (renderCtx: CanvasRenderingContext2D) => void;
    })._render;
    if (!render) {
      ctx.restore();
      return undefined;
    }
    render.call(obj, ctx);
    ctx.restore();
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

function sameLayers(a: ObjectMeta[], b: ObjectMeta[]): boolean {
  return a.length === b.length && a.every((x, i) => {
    const y = b[i];
    return (Object.keys(y) as (keyof ObjectMeta)[]).every((k) => k === 'children' || x[k] === y[k])
      && sameLayers(x.children ?? [], y.children ?? []);
  });
}

function textureSignature(texture: ObjectTexture | undefined): string {
  if (!texture) return '';
  return [texture.key, texture.source ? texture.source.length : 0, texture.strength, texture.blend, texture.scale].join(':');
}

const sourceIds = new WeakMap<object, number>();
let nextSourceId = 0;
function sourceId(source: object | undefined): number {
  if (!source) return 0;
  let id = sourceIds.get(source);
  if (!id) sourceIds.set(source, (id = ++nextSourceId));
  return id;
}

/* Everything that changes a layer preview but is not in visualSignature. */
function thumbnailKey(obj: FabricObject): string {
  const o = obj as unknown as Record<string, any>;
  const own = JSON.stringify([o.fontFamily, o.fontSize, o.fontWeight, o.fontStyle, o.textAlign, o.styles,
    o.shadow, o.skewX, o.skewY, o.cropX, o.cropY, o.strokeDashArray, o.rx, o.ry, o.path, o.points, o.filters,
    sourceId(o._element)]);
  const children: FabricObject[] = obj.type === 'group' ? o.getObjects?.() ?? [] : [];
  return own + children.map(thumbnailKey).join('');
}

function visualSignature(obj: FabricObject): string {
  const o = obj as FabricObject & Record<string, unknown>;
  let fill = String(o.fill ?? '');
  try {
    const pattern = o.fill as unknown as { source?: object; patternTransform?: unknown; repeat?: string } | null;
    fill = pattern && typeof pattern === 'object' && pattern.source
      ? `pattern:${sourceId(pattern.source)}:${pattern.repeat}:${JSON.stringify(pattern.patternTransform ?? null)}`
      : JSON.stringify(o.fill);
  } catch { /* use String fallback */ }
  let imageSource = '';
  if (obj.type === 'image') {
    try {
      const getElement = o.getElement as (() => HTMLImageElement) | undefined;
      const element = getElement?.();
      const src = element?.currentSrc || element?.src || '';
      imageSource = `${sourceId(element)}:${src.length}:${src.slice(-32)}`;
    } catch { /* image may not be decoded yet */ }
  }
  const baseSignature = [
    objId(obj),
    obj.type,
    fill,
    String(o.stroke ?? ''),
    String(o.strokeWidth ?? ''),
    String(o.opacity ?? 1),
    String(o.text ?? ''),
    JSON.stringify(o._textCurve ?? null),
    String(o.charSpacing ?? ''),
    String(o._textureKey ?? ''),
    JSON.stringify(o._contactShadow ?? null),
    JSON.stringify(o._castShadow ?? null),
    textureSignature(o._texture as ObjectTexture | undefined),
    imageSource,
    String(o.width ?? ''),
    String(o.height ?? ''),
    String(o.scaleX ?? ''),
    String(o.scaleY ?? ''),
    String(o.angle ?? ''),
    String(o.flipX ?? ''),
    String(o.flipY ?? ''),
  ].join('|');

  if (obj.type !== 'group') return baseSignature;
  const children = (o.getObjects as (() => FabricObject[]) | undefined)?.call(obj) ?? [];
  return `${baseSignature}|children:${children.map(visualSignature).join('||')}`;
}

function tagObj(obj: FabricObject, nameKey: string) {
  const metadata = obj as FabricObject & { _name: string; _isCustomName?: boolean };
  metadata._name = autoLayerName(obj, nameKey);
  metadata._isCustomName = false;
  (obj as FabricObject & { _uid: string })._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function clonePlainCustomValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

/* ─── SVG path helpers ─── */
function starPath(r = 60, r2 = 24, n = 5): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r2;
    pts.push(`${rad * Math.cos(a)},${rad * Math.sin(a)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

function polygonPath(n: number, r = 60, startAngle = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n + startAngle;
    pts.push(`${r * Math.cos(a)},${r * Math.sin(a)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

const HEART_PATH =
  'M 0,-35 C 5,-50 25,-50 25,-32 C 25,-15 0,10 0,30 C 0,10 -25,-15 -25,-32 C -25,-50 -5,-50 0,-35 Z';
const RIGHT_TRI_PATH = 'M -50,50 L -50,-50 L 50,50 Z';
const ARROW_PATH = 'M -55,-18 L 10,-18 L 10,-45 L 55,0 L 10,45 L 10,18 L -55,18 Z';
const DEFAULT_SHAPE_SIZE = 180;

function centerObjectAt(obj: FabricObject, centerX: number, centerY: number): void {
  const bounds = obj.getBoundingRect();
  obj.set({
    left: (obj.left ?? 0) + centerX - (bounds.left + bounds.width / 2),
    top: (obj.top ?? 0) + centerY - (bounds.top + bounds.height / 2),
  });
  obj.setCoords();
}

function prepareNewShape(obj: FabricObject, centerX: number, centerY: number): void {
  obj.setCoords();
  const initialBounds = obj.getBoundingRect();
  const longestSide = Math.max(initialBounds.width, initialBounds.height);
  if (longestSide > 0 && longestSide < DEFAULT_SHAPE_SIZE) {
    const scale = DEFAULT_SHAPE_SIZE / longestSide;
    obj.set({
      scaleX: (obj.scaleX || 1) * scale,
      scaleY: (obj.scaleY || 1) * scale,
    });
    obj.setCoords();
  }
  centerObjectAt(obj, centerX, centerY);
}

/* ─── Inner shadow canvas renderer ─── */
const KAPPA = 0.5522847498;

type ShapeWithPathData = FabricObject & {
  path?: [string, ...number[]][];
  pathOffset?: { x: number; y: number };
  points?: Array<{ x: number; y: number }>;
  rx?: number;
  ry?: number;
  cornerRadii?: CornerRadiusValues;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  _renderPathCommands?: (renderCtx: CanvasRenderingContext2D) => void;
};

/**
 * Appends the same local geometry used by Fabric's native shape renderers.
 * This intentionally does not call beginPath(), so it can be combined with
 * the outer rectangle to create an inverted even-odd mask.
 */
function appendNativeObjectPath(ctx: CanvasRenderingContext2D, obj: FabricObject) {
  const shape = obj as ShapeWithPathData;
  const w = Math.max(0, obj.width ?? 0);
  const h = Math.max(0, obj.height ?? 0);

  if (obj.type === 'path' && shape.path) {
    const offset = shape.pathOffset || { x: 0, y: 0 };
    shape.path.forEach((command) => {
      const [type, ...values] = command;
      switch (type) {
        case 'M':
          ctx.moveTo(values[0] + -offset.x, values[1] + -offset.y);
          break;
        case 'L':
          ctx.lineTo(values[0] + -offset.x, values[1] + -offset.y);
          break;
        case 'C':
          ctx.bezierCurveTo(
            values[0] + -offset.x,
            values[1] + -offset.y,
            values[2] + -offset.x,
            values[3] + -offset.y,
            values[4] + -offset.x,
            values[5] + -offset.y,
          );
          break;
        case 'Q':
          ctx.quadraticCurveTo(
            values[0] + -offset.x,
            values[1] + -offset.y,
            values[2] + -offset.x,
            values[3] + -offset.y,
          );
          break;
        case 'Z':
          ctx.closePath();
          break;
      }
    });
    return;
  }

  if (obj.type === 'polygon' || obj.type === 'polyline') {
    const points = shape.points || [];
    const offset = shape.pathOffset || { x: 0, y: 0 };
    points.forEach((point, index) => {
      const x = point.x - offset.x;
      const y = point.y - offset.y;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (obj.type === 'polygon') ctx.closePath();
    return;
  }

  if (obj.type === 'circle') {
    const radius = shape.radius ?? Math.min(w, h) / 2;
    ctx.arc(
      0,
      0,
      radius,
      shape.startAngle ?? 0,
      shape.endAngle ?? Math.PI * 2,
      false,
    );
    return;
  }

  if (obj.type === 'ellipse') {
    ctx.ellipse(0, 0, shape.rx ?? w / 2, shape.ry ?? h / 2, 0, 0, Math.PI * 2);
    return;
  }

  if (obj.type === 'triangle') {
    ctx.moveTo(0, -h / 2);
    ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(-w / 2, h / 2);
    ctx.closePath();
    return;
  }

  if (obj.type === 'rect') {
    if (shape.cornerRadii) {
      const scaling = obj.getObjectScaling();
      appendCornerRadiusPath(ctx, w, h, shape.cornerRadii, scaling.x, scaling.y);
      return;
    }
    const x = -w / 2;
    const y = -h / 2;
    const rx = Math.min(Math.max(shape.rx ?? 0, 0), w / 2);
    const ry = Math.min(Math.max(shape.ry ?? 0, 0), h / 2);
    const rounded = rx !== 0 || ry !== 0;

    ctx.moveTo(x + rx, y);
    ctx.lineTo(x + w - rx, y);
    if (rounded) {
      ctx.bezierCurveTo(x + w - KAPPA * rx, y, x + w, y + KAPPA * ry, x + w, y + ry);
    }
    ctx.lineTo(x + w, y + h - ry);
    if (rounded) {
      ctx.bezierCurveTo(x + w, y + h - KAPPA * ry, x + w - KAPPA * rx, y + h, x + w - rx, y + h);
    }
    ctx.lineTo(x + rx, y + h);
    if (rounded) {
      ctx.bezierCurveTo(x + KAPPA * rx, y + h, x, y + h - KAPPA * ry, x, y + h - ry);
    }
    ctx.lineTo(x, y + ry);
    if (rounded) {
      ctx.bezierCurveTo(x, y + KAPPA * ry, x + KAPPA * rx, y, x + rx, y);
    }
    ctx.closePath();
    return;
  }

  // Keep unsupported Fabric subclasses safe without returning to a detached
  // Path2D/bounding-box mask. Most editor objects are covered above.
  ctx.rect(-w / 2, -h / 2, w, h);
}

function traceNativeObjectPath(ctx: CanvasRenderingContext2D, obj: FabricObject) {
  // Path._renderPathCommands is Fabric's own exact path tracer. It applies
  // pathOffset, which is the detail a raw Path2D(command.join()) misses.
  const shape = obj as ShapeWithPathData;
  if (obj.type === 'path' && shape._renderPathCommands) {
    shape._renderPathCommands(ctx);
    return;
  }
  ctx.beginPath();
  appendNativeObjectPath(ctx, obj);
}

/**
 * Glyph-accurate inner shadow for text. Text has no single native outline path
 * (the geometry fallback below would shade the whole bounding box), so the
 * shadow is derived from the pixels the text already drew into its private
 * cache: invert that alpha, blur / offset the inverse, and composite it back
 * with `source-atop` so it can only land on the glyphs. Because it reads the
 * rendered alpha it also respects outer strokes and curved / path text.
 */
function drawAlphaInnerShadow(
  ctx: CanvasRenderingContext2D,
  cfg: { color: string; blur: number; offsetX: number; offsetY: number; opacity: number },
) {
  const source = ctx.canvas;
  if (!source.width || !source.height) return;
  const t = ctx.getTransform();
  const scaleX = Math.hypot(t.a, t.b) || 1;
  const scaleY = Math.hypot(t.c, t.d) || 1;
  const blur = Math.max(0, cfg.blur) * ((scaleX + scaleY) / 2);
  const offsetX = cfg.offsetX * scaleX;
  const offsetY = cfg.offsetY * scaleY;
  const pad = Math.ceil(blur * 2 + Math.abs(offsetX) + Math.abs(offsetY)) + 4;

  const inverse = document.createElement('canvas');
  inverse.width = source.width + pad * 2;
  inverse.height = source.height + pad * 2;
  const inverseCtx = inverse.getContext('2d');
  if (!inverseCtx) return;
  inverseCtx.fillStyle = cfg.color;
  inverseCtx.fillRect(0, 0, inverse.width, inverse.height);
  inverseCtx.globalCompositeOperation = 'destination-out';
  inverseCtx.drawImage(source, pad, pad);

  const shadowLayer = document.createElement('canvas');
  shadowLayer.width = source.width;
  shadowLayer.height = source.height;
  const shadowCtx = shadowLayer.getContext('2d');
  if (!shadowCtx) return;
  // Draw the inverse far off-canvas and let its shadow offset bring only the
  // blurred shadow back; canvas shadows blur identically in every WebView.
  const far = source.width + pad + 16;
  shadowCtx.globalAlpha = Math.max(0, Math.min(1, cfg.opacity / 100));
  shadowCtx.shadowColor = cfg.color;
  shadowCtx.shadowBlur = blur;
  shadowCtx.shadowOffsetX = far + offsetX;
  shadowCtx.shadowOffsetY = offsetY;
  shadowCtx.drawImage(inverse, -pad - far, -pad);

  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(shadowLayer, 0, 0);
  } finally {
    ctx.restore();
  }
}

function drawInnerShadow(
  ctx: CanvasRenderingContext2D,
  obj: FabricObject,
  cfg: { color: string; blur: number; offsetX: number; offsetY: number; opacity: number },
) {
  if (obj.type === 'i-text' || obj.type === 'text' || obj.type === 'textbox') {
    drawAlphaInnerShadow(ctx, cfg);
    return;
  }
  const w = Math.max(1, obj.width ?? 100);
  const h = Math.max(1, obj.height ?? 100);
  const pad = Math.max(8, cfg.blur * 3 + Math.abs(cfg.offsetX) + Math.abs(cfg.offsetY));
  const layerWidth = Math.ceil(w + pad * 2);
  const layerHeight = Math.ceil(h + pad * 2);
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = layerWidth;
  shadowCanvas.height = layerHeight;
  const shadowCtx = shadowCanvas.getContext('2d');
  if (!shadowCtx) return;

  // The inverse mask is the whole local bounds with the exact object path
  // removed. Its blurred/offset edge becomes visible only inside the object.
  shadowCtx.save();
  try {
    shadowCtx.translate(pad + w / 2, pad + h / 2);
    shadowCtx.shadowColor = cfg.color;
    shadowCtx.shadowBlur = Math.max(0, cfg.blur);
    shadowCtx.shadowOffsetX = cfg.offsetX;
    shadowCtx.shadowOffsetY = cfg.offsetY;
    shadowCtx.globalAlpha = Math.max(0, Math.min(1, cfg.opacity / 100));
    shadowCtx.fillStyle = cfg.color;
    shadowCtx.beginPath();
    shadowCtx.rect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
    appendNativeObjectPath(shadowCtx, obj);
    shadowCtx.fill('evenodd');
  } finally {
    shadowCtx.restore();
  }

  ctx.save();
  try {
    // The private object cache contains only this object's source alpha. Clip
    // to its native path as well so the blurred inverse mask cannot escape it.
    traceNativeObjectPath(ctx, obj);
    ctx.clip();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(shadowCanvas, -w / 2 - pad, -h / 2 - pad);
  } finally {
    ctx.restore();
  }
}

/* ─── Texture overlay renderer ───
 * Paints the object's texture over its own rendered pixels. The tile is drawn
 * into a scratch canvas, masked to the object's alpha (so it never leaks past
 * the shape, text glyphs, image or group), then composited onto the object's
 * private cache with the chosen blend mode at the chosen strength. */
function drawTextureOverlay(
  ctx: CanvasRenderingContext2D,
  obj: FabricObject,
  texture: ObjectTexture,
) {
  const strength = Math.max(0, Math.min(100, texture.strength ?? 0)) / 100;
  if (strength <= 0) return;

  const requestRepaint = () => {
    obj.dirty = true;
    let parent = obj.group;
    while (parent) {
      parent.dirty = true;
      parent = parent.group;
    }
    obj.canvas?.requestRenderAll();
  };
  const tile = resolveTextureSource(texture, requestRepaint);
  if (!tile) return;

  const target = ctx.canvas;
  if (!target.width || !target.height) return;
  const scratch = document.createElement('canvas');
  scratch.width = target.width;
  scratch.height = target.height;
  const sctx = scratch.getContext('2d');
  if (!sctx) return;

  const w = Math.max(1, obj.width ?? 100);
  const h = Math.max(1, obj.height ?? 100);
  const pad = Math.max(0, (obj.strokeWidth ?? 0)) + 4;
  const scale = Math.max(0.05, (texture.scale || DEFAULT_TEXTURE_SCALE) / 100);

  try {
    // 1. Tile the texture across the object's local bounds, anchored to the
    //    object's top-left so it moves, scales and rotates with the object.
    const pattern = sctx.createPattern(tile, 'repeat');
    if (!pattern) return;
    sctx.save();
    sctx.setTransform(ctx.getTransform());
    pattern.setTransform(new DOMMatrix().translate(-w / 2, -h / 2).scale(scale));
    sctx.fillStyle = pattern;
    sctx.fillRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
    sctx.restore();

    // 2. Keep only the texture that sits on top of the object's own pixels.
    sctx.save();
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(target, 0, 0);
    sctx.restore();

    // 3. Blend the masked texture back onto the object.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = strength;
    ctx.globalCompositeOperation = blendModeToCompositeOp(texture.blend);
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  } catch {
    // A texture failure must never break canvas rendering.
  }
}

/* ─── True 3D extrusion renderer ─── */
type Depth3DRenderConfig = {
  steps: number;
  color: string;
  angle?: number;
  depthAngle?: number;
  bevel?: boolean;
  bevelTaper?: number;
  lightAngle?: number;
  lightIntensity?: number;
  shadowDepth?: number;
  shadowFalloff?: number;
  specularHardness?: number;
  darkenIntensity?: number;
};

function mixExtrusionColor(from: string, to: string, amount: number): string {
  const a = cssColorToRgba(from);
  const b = cssColorToRgba(to);
  const t = Math.max(0, Math.min(1, amount));
  const mix = (first: number, second: number) => Math.round(first + (second - first) * t);
  return `rgba(${mix(a[0], b[0])},${mix(a[1], b[1])},${mix(a[2], b[2])},${Math.max(0, Math.min(1, a[3] + (b[3] - a[3]) * t)).toFixed(3)})`;
}

function draw3DLayer(
  ctx: CanvasRenderingContext2D,
  obj: FabricObject,
  cfg: Depth3DRenderConfig,
  renderObject: FabricObject['render'],
) {
  const {
    steps,
    color,
    bevel = false,
    bevelTaper = 20,
    lightIntensity = 72,
    shadowDepth = 55,
    shadowFalloff = 60,
    specularHardness = 45,
    darkenIntensity = 40,
  } = cfg;
  const depthAngle = cfg.depthAngle ?? cfg.angle ?? 225;
  const lightAngle = cfg.lightAngle ?? ((depthAngle + 180) % 360);
  const ar = (depthAngle * Math.PI) / 180;
  const lightRad = (lightAngle * Math.PI) / 180;
  const baseOpacity = obj.opacity ?? 1;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = obj as any;
  const origFill = o.fill;
  const origShadow = o.shadow;
  const origStroke = o.stroke;
  const origDash = o.strokeDashArray;
  // Disable Fabric's object cache so our fill mutation is actually used during render
  const origCaching = o.objectCaching;

  o.fill = color;
  o.stroke = color;
  o.shadow = null;
  // Slabs keep the face's stroke width (as solid colour) so an outer stroke is
  // extruded with the letters instead of leaving the body narrower than the
  // face. Dashes would only punch holes in the extrusion.
  o.strokeDashArray = null;
  o.objectCaching = false;
  o.dirty = true;
  // Tells the inner-shadow / texture hook and shouldCache to stay out of the
  // slab passes: those effects belong to the face only, and a private cache
  // would otherwise be reused for every slab and for the face itself.
  o.__spiexelSlabPass = true;

  // Each step = 2px offset so depth is visible on large shapes; paint farthest first
  const PX_PER_STEP = 2;
  const totalDepth = Math.max(1, steps) * PX_PER_STEP;
  // Bevel: object center in parent-plane coordinates for the scale pivot.
  const center = bevel ? obj.getRelativeCenterPoint() : null;
  // bevelTaper is 0–50 (percentage); farthest layer shrinks by that fraction
  const taperFraction = bevelTaper / 100;
  const directionalLight = Math.max(0, Math.min(1, (Math.cos(lightRad - ar) + 1) / 2));
  const lightFactor = Math.max(0, Math.min(1, (lightIntensity / 100) * (0.22 + directionalLight * 0.78)));
  const specularExponent = 1 + specularHardness / 16;
  const width = Math.max(1, obj.width ?? 100);
  const height = Math.max(1, obj.height ?? 100);
  const gradientHalfLength = Math.abs(width * Math.cos(lightRad)) / 2 + Math.abs(height * Math.sin(lightRad)) / 2;
  const gradientCenterX = width / 2;
  const gradientCenterY = height / 2;
  const gradientCoords = {
    x1: gradientCenterX - gradientHalfLength * Math.cos(lightRad),
    y1: gradientCenterY - gradientHalfLength * Math.sin(lightRad),
    x2: gradientCenterX + gradientHalfLength * Math.cos(lightRad),
    y2: gradientCenterY + gradientHalfLength * Math.sin(lightRad),
  };

  // A soft cast shadow follows the extrusion direction and fades according to
  // the selected falloff. It is drawn before the slabs so depth remains behind
  // the front face instead of reading as a second object.
  try {
    if (shadowDepth > 0) {
      const shadowAlpha = baseOpacity * (shadowDepth / 100) * 0.38;
      o.fill = '#05070A';
      o.stroke = '#05070A';
      o.shadow = new Shadow({
        color: `rgba(0,0,0,${shadowAlpha.toFixed(3)})`,
        blur: Math.max(1, totalDepth * (0.08 + shadowFalloff / 100 * 0.42)),
        offsetX: Math.cos(ar) * totalDepth * 0.42,
        offsetY: Math.sin(ar) * totalDepth * 0.42,
      });
      ctx.save();
      try {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = baseOpacity * (shadowDepth / 100) * 0.34;
        ctx.translate(Math.cos(ar) * totalDepth * 0.22, Math.sin(ar) * totalDepth * 0.22);
        o.dirty = true;
        renderObject.call(obj, ctx);
      } finally {
        ctx.restore();
      }
      o.shadow = null;
    }

    for (let i = steps; i >= 1; i--) {
      const t = i / steps; // 1 = farthest, near 0 = closest
      const ox = Math.cos(ar) * i * PX_PER_STEP;
      const oy = Math.sin(ar) * i * PX_PER_STEP;
      const depthShade = Math.max(
        0,
        Math.min(0.92, (darkenIntensity / 100) * (0.35 + t * 0.65) + (shadowFalloff / 100) * t * 0.16),
      );
      const layerLight = Math.max(0, Math.min(1, lightFactor * (1 - t * 0.24)));
      const specular = Math.pow(Math.max(0, directionalLight), specularExponent)
        * (lightIntensity / 100)
        * (1 - t * 0.78);
      const shaded = mixExtrusionColor(color, '#05070A', depthShade);
      const mid = mixExtrusionColor(shaded, '#182331', layerLight * 0.36);
      const highlight = mixExtrusionColor(mid, '#D8F7FF', layerLight * 0.5);
      const specularColor = mixExtrusionColor(highlight, '#FFFFFF', specular * 0.8);
      const layerGradient = new Gradient({
        type: 'linear',
        coords: gradientCoords,
        colorStops: [
          { offset: 0, color: shaded },
          { offset: Math.max(0.18, 0.46 - specularHardness / 260), color: mid },
          { offset: Math.min(0.9, 0.72 + specularHardness / 360), color: specularColor },
          { offset: 1, color: highlight },
        ],
        gradientUnits: 'pixels',
      });
      o.fill = layerGradient;
      o.stroke = layerGradient;
      ctx.save();
      try {
        ctx.globalCompositeOperation = 'source-over';
        // Far slabs are quieter while near slabs retain the directional highlight.
        ctx.globalAlpha = baseOpacity * (0.34 + 0.52 * (1 - t) + layerLight * 0.12);
        ctx.translate(ox, oy);
        if (bevel && center) {
          // Scale inward around the object's parent-plane center.
          const s = 1 - t * taperFraction;
          ctx.translate(center.x, center.y);
          ctx.scale(s, s);
          ctx.translate(-center.x, -center.y);
        }
        o.dirty = true;
        renderObject.call(obj, ctx);
      } finally {
        ctx.restore();
      }
    }
  } finally {
    o.fill = origFill;
    o.stroke = origStroke;
    o.shadow = origShadow;
    o.strokeDashArray = origDash;
    o.objectCaching = origCaching;
    o.__spiexelSlabPass = false;
    // The slab passes may have left a slab in the face's cache; rebuild it.
    o.dirty = true;
  }
}

const objectsWith3DRenderHook = new WeakSet<FabricObject>();
const objectsWithInnerShadowRenderHook = new WeakSet<FabricObject>();

function install3DRenderHook(obj: FabricObject) {
  const state = obj as FabricObject & { _depth3d?: ({ enabled: boolean } & Depth3DRenderConfig) | null };
  // Installed on every object (not only 3D ones) so that the ground-shadow hook,
  // which wraps this one, is always the outermost wrapper and paints first.
  if (objectsWith3DRenderHook.has(obj)) return;

  const renderObject = obj.render;
  obj.render = function (this: FabricObject, ctx: CanvasRenderingContext2D) {
    const depth3d = (this as typeof state)._depth3d;
    if (depth3d?.enabled) draw3DLayer(ctx, this, depth3d, renderObject);
    renderObject.call(this, ctx);
  };
  objectsWith3DRenderHook.add(obj);
}

function installInnerShadowRenderHook(obj: FabricObject) {
  if (objectsWithInnerShadowRenderHook.has(obj)) return;

  const originalDrawObject = obj.drawObject;
  obj.drawObject = function (
    this: FabricObject,
    ctx: CanvasRenderingContext2D,
    forClipping: boolean,
    context: Parameters<FabricObject['drawObject']>[2],
  ) {
    originalDrawObject.call(this, ctx, forClipping, context);
    if (forClipping || (this as FabricObject & { __spiexelSlabPass?: boolean }).__spiexelSlabPass) return;

    const texture = (this as FabricObject & { _texture?: ObjectTexture | null })._texture;
    if (texture) drawTextureOverlay(ctx, this, texture);

    const innerShadow = (this as FabricObject & {
      _innerShadow?: { enabled?: boolean; color: string; blur: number; offsetX: number; offsetY: number; opacity: number } | null;
    })._innerShadow;
    if (innerShadow?.enabled) drawInnerShadow(ctx, this, innerShadow);
  };

  // Force a private cache for inner-shadow composition, even when the object's
  // objectCaching flag is off or it is rendered inside a cached parent group.
  const originalShouldCache = obj.shouldCache;
  obj.shouldCache = function (this: FabricObject) {
    const innerShadow = (this as FabricObject & { _innerShadow?: { enabled?: boolean } | null })._innerShadow;
    const texture = (this as FabricObject & { _texture?: ObjectTexture | null })._texture;
    const slabPass = (this as FabricObject & { __spiexelSlabPass?: boolean }).__spiexelSlabPass;
    if (!slabPass && (innerShadow?.enabled || texture)) {
      this.ownCaching = true;
      return true;
    }
    return originalShouldCache.call(this);
  };
  objectsWithInnerShadowRenderHook.add(obj);
}

export function install3DRenderHooks(objects: FabricObject[]) {
  objects.forEach((obj) => {
    install3DRenderHook(obj);
    installGroundShadowHook(obj);
    installInnerShadowRenderHook(obj);
    installCurvedTextHook(obj);
    installTextEffectsHook(obj);
    // Last: the warp wraps the composite result of every other hook.
    installPerspectiveHook(obj);
    // Outermost of all: Phase 5A text entrances slice the finished picture of a text layer.
    installTextFxRenderHook(obj);
    const children = (obj as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
    if (children) install3DRenderHooks(children);
  });
}

export function useFabricCanvas(
  canvasEl: React.RefObject<HTMLCanvasElement | null>,
  containerEl: React.RefObject<HTMLDivElement | null>,
  options: UseFabricCanvasOptions
) {
  const canvasRef = useRef<Canvas | null>(null);
  const fitToContainerFrameRef = useRef<number | null>(null);
  /** Container size used by the last fitToContainer run (orientation / resize dedupe). */
  const lastFitSizeRef = useRef<{ w: number; h: number } | null>(null);
  const resumeRefreshFrameRef = useRef<number | null>(null);
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  // History entries represent the state immediately before a committed
  // mutation. Fabric's object events fire after the mutation, so pushing the
  // current canvas directly would make the first undo a no-op.
  const lastCommittedSnapshotRef = useRef('');
  // History snapshots may contain the same large image/pattern data URL many
  // times. Keep those bytes once in memory and store compact references in the
  // bounded history stacks; project serialization still keeps durable sources.
  const historyAssetRefToSourceRef = useRef(new Map<string, string>());
  const historyAssetSourceToRefRef = useRef(new Map<string, string>());
  const historyAssetSeqRef = useRef(0);
  // Fabric emits object/path events while loadFromJSON is rebuilding the
  // canvas. Keep one guard for every history restore path so those synthetic
  // events can never schedule a new history entry.
  const isHistoryProcessingRef = useRef<boolean>(false);
  const undoDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const designWidth = useRef(options.width);
  const designHeight = useRef(options.height);
  const [objects, setObjects] = useState<ObjectMeta[]>([]);
  /** Bumped on every history change so the timeline dropdown stays live. */
  const [historyVersion, setHistoryVersion] = useState(0);
  const lastVisualSignatureRef = useRef('');
  const [selectedObject, setSelectedObject] = useState<FabricObject | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragInfo, setDragInfo] = useState<DragInfo | null>(null);
  const [smartGuides, setSmartGuides] = useState<SmartGuide[]>([]);
  const smartGuidesRef = useRef<SmartGuide[]>([]);
  const updateSmartGuides = useCallback((next: SmartGuide[]) => {
    const current = smartGuidesRef.current;
    const unchanged = current.length === next.length &&
      current.every((guide, index) =>
        guide.axis === next[index].axis && Math.abs(guide.position - next[index].position) < 0.01
      );
    if (unchanged) return;
    smartGuidesRef.current = next;
    setSmartGuides(next);
  }, []);
  const clearSmartGuides = useCallback(() => updateSmartGuides([]), [updateSmartGuides]);
  const [isBrushActive, setIsBrushActive] = useState(false);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [soloObjectId, setSoloObjectId] = useState<string | null>(null);
  const soloObjectIdRef = useRef<string | null>(null);
  const soloVisibilityRef = useRef<Map<FabricObject, boolean> | null>(null);

  // Mutable refs for event handlers
  const gridEnabledRef = useRef(false);
  const snapToGridRef = useRef(false);
  const gridSizeRef = useRef(20);
  const movementSnapRef = useRef<{
    target: FabricObject | null;
    x: SnapAxisLock | null;
    y: SnapAxisLock | null;
  }>({ target: null, x: null, y: null });
  const rotationSnapRef = useRef<{ target: FabricObject | null; angle: number | null }>({
    target: null,
    angle: null,
  });
  const penActiveRef = useRef(false);
  const penModeRef = useRef<'pen' | 'bezier' | 'spline' | VectorDrawTool>('pen');
  const [drawTool, setDrawTool] = useState<VectorDrawTool | null>(null);
  const [drawPreview, setDrawPreview] = useState<DrawPreview | null>(null);
  /** Bumps each time Freehand / Arc finishes a path, so the UI can leave the tool. */
  const [drawCommitCount, setDrawCommitCount] = useState(0);
  const [brushSettings, setBrushSettings] = useState<BrushSettings>(DEFAULT_BRUSH);
  // Canvas listeners are bound once, so they read the settings through a ref.
  const brushSettingsRef = useRef(brushSettings);
  const updateBrushSettings = useCallback((patch: Partial<BrushSettings>) => {
    brushSettingsRef.current = { ...brushSettingsRef.current, ...patch };
    setBrushSettings(brushSettingsRef.current);
  }, []);
  /** Pointer gesture in progress for Freehand / Arc (null between presses). */
  const drawGestureRef = useRef<{ down: Pt; stroke: Pt[]; dragged: boolean } | null>(null);
  /** Points already placed by tapping with the Arc tool (start, then end). */
  const arcPointsRef = useRef<Pt[]>([]);
  const drawFrameRef = useRef<number | null>(null);
  // Callback fired after a pen path is committed — wired to activateVectorEdit (defined later)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const postPenCloseRef = useRef<((path: any) => void) | null>(null);
  const brushActiveRef = useRef(false);
  const eyedropperActiveRef = useRef(false);
  const eyedropperCallbackRef = useRef<((color: string) => void) | null>(null);
  const eyedropperPointerDownRef = useRef(false);
  const eyedropperOriginalObjectRef = useRef<FabricObject | null>(null);
  const brushPresetRef = useRef<BrushPreset>('standard');
  const panModeRef = useRef(false);
  const selectionModeRef = useRef<SelectionMode>('single');
  const multiTapRef = useRef<MultiSelectTap | null>(null);
  /** Mockup frame currently highlighted while an image is dragged over it. */
  const mockupDropTargetRef = useRef<Group | null>(null);
  const vectorEditObjRef = useRef<FabricObject | null>(null);
  const vectorEditActiveRef = useRef(false);
  // Set once deactivate/exit logic is defined; lets Fabric handlers registered
  // early in the hook close the node editor without a forward reference.
  const exitVectorEditRef = useRef<(opts?: { restoreSelection?: boolean }) => void>(() => {});
  const vectorExitTapRef = useRef<{ x: number; y: number } | null>(null);
  const vectorDragStartRef = useRef<{
    anchorIdx: number;
    localX: number;
    localY: number;
    /** Path command at drag start, so an untouched/undone virtual handle can restore the straight segment. */
    originalCmd?: [string, ...number[]];
    moved?: boolean;
  } | null>(null);
  const [vectorAnchors, setVectorAnchors] = useState<VectorAnchor[]>([]);
  const [isVectorEditActive, setIsVectorEditActive] = useState(false);

  /** Latest applyZoom, so the native wheel listener (registered once) never goes stale. */
  const applyZoomRef = useRef<(rawZ: number, anchor?: { x: number; y: number }) => void>(() => {});

  // Pan offset tracking (used during pinch-to-zoom to accumulate pan delta)
  const panOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Pen tool state
  const [penPoints, setPenPoints] = useState<PenPoint[]>([]);
  const penPointsRef = useRef<PenPoint[]>([]);
  const penPreviewRef = useRef<Path | null>(null);
  const penAnchorRefs = useRef<Circle[]>([]);
  // Bezier pen drag tracking — records the mouse-down position until mouseup commits the node
  const penMouseDownRef = useRef(false);
  const penDownPointerRef = useRef<{ x: number; y: number } | null>(null);
  const penLiveHandleRef = useRef<{
    cpOut: { x: number; y: number };
    cpIn: { x: number; y: number };
  } | null>(null);
  const [penLiveHandle, setPenLiveHandle] = useState<{
    x: number; y: number; cpOut: { x: number; y: number };
  } | null>(null);

  // Vector node editor state
  const [selectedVectorAnchorIdx, setSelectedVectorAnchorIdx] = useState<number | null>(null);
  // Handles are independent (corner/cusp) by default. A node only mirrors its
  // opposite handle after the user explicitly enables symmetric mode for it.
  // Path captured when a Smooth slider gesture starts, so the live value is always applied to the original geometry.
  const vectorSmoothBaseRef = useRef<{ nodeIndex: number; path: PathCommand[] } | null>(null);
  const vectorMirroredNodesRef = useRef<Set<number>>(new Set());
  const [vectorMirroredNodes, setVectorMirroredNodes] = useState<number[]>([]);
  const syncVectorMirroredNodes = useCallback(() => {
    setVectorMirroredNodes([...vectorMirroredNodesRef.current].sort((a, b) => a - b));
  }, []);
  const shiftVectorMirroredNodes = useCallback((fromIdx: number, delta: 1 | -1) => {
    const next = new Set<number>();
    vectorMirroredNodesRef.current.forEach((idx) => {
      if (delta === -1 && idx === fromIdx) return; // deleted node
      next.add(idx > fromIdx ? idx + delta : idx);
    });
    vectorMirroredNodesRef.current = next;
    syncVectorMirroredNodes();
  }, [syncVectorMirroredNodes]);

  const showTransformHud = useCallback((
    target?: FabricObject | null,
    clientX?: number,
    clientY?: number,
    angleSnapped = false,
  ) => {
    const c = canvasRef.current;
    const t = target ?? c?.getActiveObject();
    if (!c || !t) return;

    const canvasRect = canvasEl.current?.getBoundingClientRect();
    const bounds = t.getBoundingRect();
    const canvasWidth = c.getWidth() || canvasRect?.width || 1;
    const canvasHeight = c.getHeight() || canvasRect?.height || 1;
    const cssScaleX = canvasRect ? canvasRect.width / canvasWidth : 1;
    const cssScaleY = canvasRect ? canvasRect.height / canvasHeight : 1;
    const fallbackX = canvasRect
      ? canvasRect.left + (bounds.left + bounds.width / 2) * cssScaleX
      : 0;
    const fallbackY = canvasRect
      ? canvasRect.top + (bounds.top + bounds.height / 2) * cssScaleY
      : 0;
    const pointerX = typeof clientX === 'number' && Number.isFinite(clientX) && clientX >= 0
      ? clientX
      : fallbackX;
    const pointerY = typeof clientY === 'number' && Number.isFinite(clientY) && clientY >= 0
      ? clientY
      : fallbackY;

    setDragInfo({
      w: Math.round(t.getScaledWidth()),
      h: Math.round(t.getScaledHeight()),
      angle: Math.round(t.angle ?? 0),
      clientX: pointerX,
      clientY: pointerY,
      angleSnapped,
    });
  }, [canvasEl]);

  const hideTransformHud = useCallback(() => {
    setDragInfo(null);
  }, []);

  const thumbCacheRef = useRef(new WeakMap<FabricObject, { key: string; url?: string }>());
  const thumbQueueRef = useRef(new Map<FabricObject, string>());
  const thumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncObjectsRef = useRef<() => void>(() => {});

  const syncObjects = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    // Every delete / undo / redo / reload path ends in syncObjects, so this is
    // the safety net that guarantees no node handles outlive their path.
    const editedObj = vectorEditObjRef.current;
    if (editedObj) {
      let top: FabricObject = editedObj;
      while ((top as FabricObject & { group?: FabricObject }).group) {
        top = (top as FabricObject & { group?: FabricObject }).group as FabricObject;
      }
      if (!c.getObjects().includes(top)) exitVectorEditRef.current({ restoreSelection: false });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const objs = c.getObjects().filter((o) => !(o as any)._isPenAux && !(o as any)._isAuxLayer);
    lastVisualSignatureRef.current = objs.map(visualSignature).join('||');
    const buildMeta = (obj: FabricObject, parentId?: string): ObjectMeta => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const o = obj as any;
        const fill = typeof obj.fill === 'string' ? obj.fill : undefined;
        const stroke = typeof obj.stroke === 'string' ? obj.stroke : undefined;
        const isCustomName = o._isCustomName === true && typeof o._name === 'string' && o._name.trim().length > 0;
        const name = isCustomName ? o._name.trim() : autoLayerName(obj);
        if (!isCustomName) o._name = name;
        const childObjects = obj.type === 'group'
          ? ((obj as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.() ?? [])
          : [];
        // Reuse the last preview; stale ones are redrawn later in idle slices.
        const key = visualSignature(obj) + thumbnailKey(obj);
        const cached = thumbCacheRef.current.get(obj);
        if (cached?.key !== key) thumbQueueRef.current.set(obj, key);
        const imgSrc = obj.type === 'image' ? cached?.url : undefined;
        const rawTag = o._layerTag;
        const tag: LayerTag | undefined =
          rawTag === 'red' || rawTag === 'cyan' || rawTag === 'yellow' || rawTag === 'green' || rawTag === 'purple'
            ? rawTag
            : undefined;
        const lockMode: LayerLockMode = obj.selectable === false || obj.evented === false
          ? 'full'
          : o.lockMovementX === true && o.lockMovementY === true && o.lockRotation === true
            && o.lockScalingX === true && o.lockScalingY === true
              ? 'movement'
              : 'unlocked';
        const supportedBlendModes: LayerBlendMode[] = [
          'source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge',
        ];
        const blendMode = supportedBlendModes.includes(obj.globalCompositeOperation as LayerBlendMode)
          ? obj.globalCompositeOperation as LayerBlendMode
          : 'source-over';
        return {
          id: objId(obj),
          name,
          type: obj.type || 'object',
          visible: obj.visible !== false,
          selectable: obj.selectable !== false,
          fill,
          stroke,
          opacity: obj.opacity ?? 1,
          imgSrc,
          thumbnailSrc: cached?.url,
          tag,
          lockMode,
          blendMode,
          parentId,
          children: childObjects.length > 0
            ? [...childObjects].reverse().map((child) => buildMeta(child, objId(obj)))
            : undefined,
        };
    };
    thumbQueueRef.current.clear();
    const next = [...objs].reverse().map((obj) => buildMeta(obj));
    setObjects((prev) => (sameLayers(prev, next) ? prev : next));
    if (thumbQueueRef.current.size && !thumbTimerRef.current) {
      const pump = () => {
        const canvas = canvasRef.current as unknown as { _currentTransform?: unknown; _isCurrentlyDrawing?: boolean } | null;
        if (!canvas) { thumbTimerRef.current = null; return; }
        if (!canvas._currentTransform && !canvas._isCurrentlyDrawing) {
          const start = performance.now();
          for (const [obj, key] of thumbQueueRef.current) {
            thumbCacheRef.current.set(obj, { key, url: renderLayerThumbnail(obj) });
            thumbQueueRef.current.delete(obj);
            if (performance.now() - start > 8) break;
          }
        }
        if (thumbQueueRef.current.size) { thumbTimerRef.current = setTimeout(pump, 60); return; }
        thumbTimerRef.current = null;
        syncObjectsRef.current();
      };
      thumbTimerRef.current = setTimeout(pump, 120);
    }
  }, []);
  syncObjectsRef.current = syncObjects;

  const getHistorySnapshot = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return '';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // Fabric 7's toJSON() intentionally ignores arguments and delegates to
    // toObject() without a property whitelist. Use toObject() directly so
    // editor-only effects and metadata actually enter history snapshots.
    const raw = (c as any).toObject(EXTRA_PROPS);
    const compact = (value: unknown): unknown => {
      if (typeof value === 'string' && value.startsWith('data:') && value.length > 2048) {
        let ref = historyAssetSourceToRefRef.current.get(value);
        if (!ref) {
          ref = `${HISTORY_ASSET_REF_PREFIX}${++historyAssetSeqRef.current}`;
          historyAssetSourceToRefRef.current.set(value, ref);
          historyAssetRefToSourceRef.current.set(ref, value);
        }
        return ref;
      }
      if (Array.isArray(value)) return value.map(compact);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, compact(entry)]),
        );
      }
      return value;
    };
    return JSON.stringify(compact(raw));
  }, []);

  const expandHistorySnapshot = useCallback((snapshot: string): object => {
    const expand = (value: unknown): unknown => {
      if (typeof value === 'string' && value.startsWith(HISTORY_ASSET_REF_PREFIX)) {
        return historyAssetRefToSourceRef.current.get(value) || value;
      }
      if (Array.isArray(value)) return value.map(expand);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, expand(entry)]),
        );
      }
      return value;
    };
    return expand(JSON.parse(snapshot)) as object;
  }, []);

  const pruneHistoryAssets = useCallback(() => {
    const referenced = new Set<string>();
    const collect = (snapshot: string) => {
      const matches = snapshot.match(new RegExp(`${HISTORY_ASSET_REF_PREFIX}\\d+`, 'g')) || [];
      matches.forEach((ref) => referenced.add(ref));
    };
    collect(lastCommittedSnapshotRef.current);
    undoStack.current.forEach(collect);
    redoStack.current.forEach(collect);

    historyAssetRefToSourceRef.current.forEach((_source, ref) => {
      if (!referenced.has(ref)) {
        historyAssetRefToSourceRef.current.delete(ref);
        for (const [source, sourceRef] of historyAssetSourceToRefRef.current) {
          if (sourceRef === ref) historyAssetSourceToRefRef.current.delete(source);
        }
      }
    });
  }, []);

  const pushUndo = useCallback(() => {
    const c = canvasRef.current;
    if (!c || isHistoryProcessingRef.current) return;
    const json = getHistorySnapshot();
    if (!json) return;
    if (!lastCommittedSnapshotRef.current) {
      lastCommittedSnapshotRef.current = json;
      return;
    }
    if (json === lastCommittedSnapshotRef.current) return;
    // Session history is bounded so a long edit cannot exhaust the WebView. Large data URLs are already
    // interned by getHistorySnapshot, so each entry stores lightweight asset
    // references instead of duplicating image bytes.
    undoStack.current.push(lastCommittedSnapshotRef.current);
    let dropped = redoStack.current.length > 0;
    redoStack.current = [];
    let size = undoStack.current.reduce((sum, snapshot) => sum + snapshot.length, 0);
    while (undoStack.current.length > MIN_UNDO_STEPS
      && (undoStack.current.length > MAX_UNDO_STEPS || size > MAX_UNDO_CHARS)) {
      size -= undoStack.current.shift()!.length;
      dropped = true;
    }
    options.onUndoRedoChange(undoStack.current.length > 0, false);
    setHistoryVersion((v) => v + 1);
    lastCommittedSnapshotRef.current = json;
    if (dropped) pruneHistoryAssets();
    options.onCanvasChanged();
    syncObjects();
  }, [getHistorySnapshot, options, pruneHistoryAssets, syncObjects]);

  const scheduleHistoryCommit = useCallback(() => {
    if (isHistoryProcessingRef.current) return;
    if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current);
    undoDebounceRef.current = setTimeout(() => {
      undoDebounceRef.current = null;
      pushUndo();
    }, 300);
  }, [pushUndo]);

  const fitToContainer = useCallback(() => {
    const c = canvasRef.current;
    const container = containerEl.current;
    if (!c || !container || document.visibilityState === 'hidden') return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    // Transitional rotation frames can report a collapsed workspace; skip them
    // (a settle re-check fits once the real size arrives).
    if (w < 2 || h < 2) return;
    lastFitSizeRef.current = { w, h };
    // Short landscape workspaces keep a tighter margin so the artboard stays
    // clearly visible instead of feeling undersized.
    const fitFactor = h < 520 ? 0.95 : 0.9;
    const newZoom = Math.min(w / designWidth.current, h / designHeight.current) * fitFactor;
    // Size the Fabric canvas exactly to the visible design area.
    // Design (0,0) aligns with canvas (0,0) — no viewport translation offset needed.
    // This ensures click coords, drag coords, and export coords all share one origin.
    const cw = Math.round(designWidth.current * newZoom);
    const ch = Math.round(designHeight.current * newZoom);
    c.setDimensions({ width: cw, height: ch });
    c.setViewportTransform([newZoom, 0, 0, newZoom, 0, 0]);
    setZoom(newZoom);
    // Scroll the container so the canvas is centered inside the scroll area.
    // Canvas.tsx insets the artboard by getPanMargin() on each side.
    const ct = containerEl.current;
    if (ct) {
      if (fitToContainerFrameRef.current !== null) {
        cancelAnimationFrame(fitToContainerFrameRef.current);
      }
      fitToContainerFrameRef.current = requestAnimationFrame(() => {
        fitToContainerFrameRef.current = null;
        if (canvasRef.current !== c || containerEl.current !== ct || !ct.isConnected) return;
        const centered = getCenteredScroll(ct.clientWidth, ct.clientHeight, cw, ch);
        ct.scrollLeft = centered.left;
        ct.scrollTop = centered.top;
      });
    }
  }, [containerEl]);

  /* ─── Pen tool helpers ─── */

  /** Build an SVG path string supporting straight lines and cubic bezier segments.
   *  A segment is only emitted as `C` when one of its two ends has a real handle;
   *  otherwise it stays a plain `L` so straight edges are never synthesised into curves. */
  const buildBezierPathStr = (pts: PenPoint[], closed = false): string => {
    if (pts.length < 1) return '';
    const segment = (prev: PenPoint, curr: PenPoint): string => {
      const cp1 = prev.cpOut ?? { x: prev.x, y: prev.y };
      const cp2 = curr.cpIn ?? { x: curr.x, y: curr.y };
      if (cp1.x === prev.x && cp1.y === prev.y && cp2.x === curr.x && cp2.y === curr.y) {
        return ` L ${curr.x} ${curr.y}`;
      }
      return ` C ${cp1.x} ${cp1.y} ${cp2.x} ${cp2.y} ${curr.x} ${curr.y}`;
    };
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) d += segment(pts[i - 1], pts[i]);
    if (closed) {
      // Only add an explicit closing segment when handles actually bend it;
      // a plain Z keeps the closing edge straight.
      const last = pts[pts.length - 1];
      const first = pts[0];
      if (pts.length > 2 && (last.cpOut || first.cpIn)) {
        const closing = segment(last, first);
        if (closing.startsWith(' C')) d += closing;
      }
      d += ' Z';
    }
    return d;
  };

  /** Build a smooth cubic Bezier path using Catmull-Rom interpolation.
   *  Each clicked point becomes an anchor; control handles are auto-computed.
   *  tension=0.375 gives natural-looking curves (Catmull-Rom α=0.5 centripetal). */
  const buildCatmullRomPath = (pts: PenPoint[], closed = false, tension = 0.375): string => {
    if (pts.length < 2) return pts.length === 1 ? `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}` : '';
    const n = pts.length;
    // Return a "ghost" point reflected across endpoint, for natural boundary behaviour
    const getP = (i: number): { x: number; y: number } => {
      if (i < 0) return closed ? pts[n + i] : { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
      if (i >= n) return closed ? pts[i % n] : { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y };
      return pts[i];
    };
    let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const p0 = getP(i - 1), p1 = getP(i), p2 = getP(i + 1), p3 = getP(i + 2);
      // Catmull-Rom → cubic Bezier control point formula
      const cp1x = p1.x + (p2.x - p0.x) * tension;
      const cp1y = p1.y + (p2.y - p0.y) * tension;
      const cp2x = p2.x - (p3.x - p1.x) * tension;
      const cp2y = p2.y - (p3.y - p1.y) * tension;
      d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    if (closed) d += ' Z';
    return d;
  };

  /** Choose path builder based on current pen mode */
  const buildModePath = (pts: PenPoint[], closed = false): string => {
    // Only Spline mode auto-smooths. Pen and Bezier keep clicks as straight
    // segments and only curve where the user dragged a handle out.
    if (penModeRef.current === 'spline') return buildCatmullRomPath(pts, closed);
    return buildBezierPathStr(pts, closed);
  };

  const updatePenPreview = useCallback((
    pts: PenPoint[],
    liveNode?: { x: number; y: number; cpIn?: { x: number; y: number } } | null,
  ) => {
    const c = canvasRef.current;
    if (!c || pts.length < 1) return;
    if (penPreviewRef.current) c.remove(penPreviewRef.current);

    // Build path including live preview segment to the in-progress drag node
    const allPts: PenPoint[] = [...pts];
    if (liveNode && pts.length >= 1) {
      allPts.push({ x: liveNode.x, y: liveNode.y, cpIn: liveNode.cpIn });
    }
    if (allPts.length < 2) return;

    // Spline mode smooths via Catmull-Rom; Pen/Bezier keep straight segments unless handles were dragged
    const pathStr = penModeRef.current === 'spline'
      ? buildCatmullRomPath(allPts, false)
      : buildBezierPathStr(allPts, false);

    const p = new Path(pathStr, {
      stroke: '#00F5FF', strokeWidth: 1.5, fill: 'transparent',
      selectable: false, evented: false, hasControls: false, hasBorders: false,
      strokeDashArray: [6, 3],
    });
    (p as unknown as Record<string, unknown>)._isPenAux = true;
    c.add(p);
    penPreviewRef.current = p;
    c.renderAll();
  }, []);

  /* ─── Freehand / Arc (drag-to-draw) ─── */

  const cancelDrawFrame = () => {
    if (drawFrameRef.current !== null) cancelAnimationFrame(drawFrameRef.current);
    drawFrameRef.current = null;
  };

  /** Drop any half-drawn Freehand / Arc input and leave those modes. */
  const resetDrawTool = () => {
    cancelDrawFrame();
    drawGestureRef.current = null;
    arcPointsRef.current = [];
    setDrawPreview(null);
    setDrawTool(null);
    if (penModeRef.current === 'freehand' || penModeRef.current === 'arc') {
      penModeRef.current = 'pen';
      if (canvasRef.current) canvasRef.current.skipTargetFind = false;
    }
  };

  /** Rebuild the overlay at most once per frame while the pointer moves. */
  const scheduleDrawPreview = (hover?: Pt) => {
    cancelDrawFrame();
    drawFrameRef.current = requestAnimationFrame(() => {
      drawFrameRef.current = null;
      const gesture = drawGestureRef.current;
      const placed = arcPointsRef.current;
      let path: PathCommand[] = [];
      if (penModeRef.current === 'freehand') {
        const brush = brushSettingsRef.current;
        setDrawPreview({
          path: previewBrushStroke(gesture?.stroke ?? [], brush),
          markers: [],
          brush: { width: brush.width, filled: brush.profile !== 'uniform' },
        });
        return;
      } else if (penModeRef.current === 'arc') {
        const tip = gesture ? gesture.stroke[gesture.stroke.length - 1] : hover;
        if (tip && placed.length === 2) path = arcThroughPoints(placed[0], placed[1], tip) ?? [];
        else if (tip && placed.length === 1) path = [['M', placed[0].x, placed[0].y], ['L', tip.x, tip.y]];
        else if (tip && gesture?.dragged) path = arcFromDrag(gesture.down, tip) ?? [];
      }
      setDrawPreview({ path, markers: [...placed] });
    });
  };

  /** Add the finished Freehand / Arc path and open it in the node editor. */
  const commitDrawnPath = (commands: PathCommand[], closed: boolean, width = 3, outlined = false) => {
    const c = canvasRef.current; if (!c) return;
    const path = new Path(pathToString(commands), {
      // A brush outline is pure fill; a centreline is stroked at the brush width.
      stroke: outlined ? '' : '#00F5FF', strokeWidth: outlined ? 0 : width,
      strokeLineCap: 'round', strokeLineJoin: 'round',
      fill: outlined ? '#00F5FF' : closed ? 'rgba(0,245,255,0.25)' : 'transparent',
    });
    tagObj(path, 'path');
    resetDrawTool();
    penActiveRef.current = false;
    c.selection = true;
    c.add(path);
    c.setActiveObject(path);
    c.requestRenderAll();
    pushUndo();
    setDrawCommitCount((count) => count + 1);
    setTimeout(() => { postPenCloseRef.current?.(path); }, 0);
  };

  const beginDrawGesture = (point: Pt) => {
    drawGestureRef.current = { down: point, stroke: [point], dragged: false };
    scheduleDrawPreview();
  };

  const moveDrawGesture = (point: Pt, zoomLevel: number) => {
    const gesture = drawGestureRef.current;
    if (!gesture) {
      // Mouse hover previews the next Arc point.
      if (penModeRef.current === 'arc' && arcPointsRef.current.length) scheduleDrawPreview(point);
      return;
    }
    const last = gesture.stroke[gesture.stroke.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 1 / zoomLevel) return;
    gesture.stroke.push(point);
    if (Math.hypot(point.x - gesture.down.x, point.y - gesture.down.y) > 8 / zoomLevel) gesture.dragged = true;
    scheduleDrawPreview();
  };

  const endDrawGesture = (zoomLevel: number) => {
    const gesture = drawGestureRef.current;
    if (!gesture) return;
    drawGestureRef.current = null;
    cancelDrawFrame();
    const tip = gesture.stroke[gesture.stroke.length - 1];

    if (penModeRef.current === 'freehand') {
      setDrawPreview(null);
      const extent = Math.max(...gesture.stroke.map((p) => Math.hypot(p.x - gesture.down.x, p.y - gesture.down.y)));
      if (extent < 6 / zoomLevel) return; // a tap, not a stroke
      const brush = brushSettingsRef.current;
      const built = buildBrushStroke(gesture.stroke, brush, zoomLevel);
      if (built) commitDrawnPath(built.path, built.closed, brush.width, built.outlined);
      return;
    }

    const placed = arcPointsRef.current;
    if (!placed.length && gesture.dragged) {
      const arc = arcFromDrag(gesture.down, tip);
      if (arc) commitDrawnPath(arc, false);
      return;
    }
    if (placed.length === 2) {
      const arc = arcThroughPoints(placed[0], placed[1], tip);
      if (arc) { commitDrawnPath(arc, false); return; }
    } else if (!placed.length || Math.hypot(tip.x - placed[0].x, tip.y - placed[0].y) > 8 / zoomLevel) {
      arcPointsRef.current = [...placed, tip];
    }
    scheduleDrawPreview();
  };

  /** A second finger or an interrupted gesture discards the press, not the tool. */
  const abortDrawGesture = () => {
    if (!drawGestureRef.current) return;
    drawGestureRef.current = null;
    scheduleDrawPreview();
  };

  const closePenPath = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const pts = penPointsRef.current;
    if (pts.length < 2) { cancelPenTool(); return; }
    if (penPreviewRef.current) { c.remove(penPreviewRef.current); penPreviewRef.current = null; }
    penAnchorRefs.current.forEach((ci) => c.remove(ci));
    penAnchorRefs.current = [];
    penMouseDownRef.current = false;
    penDownPointerRef.current = null;
    penLiveHandleRef.current = null;
    setPenLiveHandle(null);

    const isClosed = pts.length >= 3;
    // Spline mode smooths via Catmull-Rom; Pen/Bezier commit exactly what was drawn
    const pathStr = penModeRef.current === 'spline'
      ? buildCatmullRomPath(pts, isClosed)
      : buildBezierPathStr(pts, isClosed);

    const finalPath = new Path(pathStr, {
      stroke: '#00F5FF', strokeWidth: 3,
      fill: isClosed ? 'rgba(0,245,255,0.25)' : 'transparent',
    });
    tagObj(finalPath, 'path');
    c.add(finalPath);
    c.setActiveObject(finalPath);
    penPointsRef.current = [];
    setPenPoints([]);
    penActiveRef.current = false;
    penModeRef.current = 'pen'; // reset mode after path is committed
    c.selection = true;
    c.requestRenderAll();
    pushUndo();
    // Enter vector edit on the new curve path immediately so handles are editable
    // Use setTimeout to avoid calling activateVectorEdit before it is initialized
    // (it is defined later in this file, after closePenPath)
    setTimeout(() => { postPenCloseRef.current?.(finalPath); }, 0);
  }, [pushUndo]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  function cancelPenTool() {
    const c = canvasRef.current;
    if (!c) return;
    if (penPreviewRef.current) { c.remove(penPreviewRef.current); penPreviewRef.current = null; }
    penAnchorRefs.current.forEach((ci) => c.remove(ci));
    penAnchorRefs.current = [];
    penPointsRef.current = [];
    setPenPoints([]);
    penMouseDownRef.current = false;
    penDownPointerRef.current = null;
    penLiveHandleRef.current = null;
    setPenLiveHandle(null);
    penActiveRef.current = false;
    resetDrawTool();
    c.selection = true;
    c.requestRenderAll();
  }

  const activatePenTool = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    resetDrawTool();
    penModeRef.current = 'pen'; // ensure straight-line mode unless overridden
    penActiveRef.current = true;
    penPointsRef.current = [];
    setPenPoints([]);
    penMouseDownRef.current = false;
    penDownPointerRef.current = null;
    penLiveHandleRef.current = null;
    setPenLiveHandle(null);
    c.selection = false;
    c.discardActiveObject();
    c.requestRenderAll();
  }, []);

  /** Activate pen tool in Bézier mode — clicks are straight corners; dragging pulls out curve handles */
  const activateBezierPen = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    resetDrawTool();
    penModeRef.current = 'bezier';
    penActiveRef.current = true;
    penPointsRef.current = [];
    setPenPoints([]);
    penMouseDownRef.current = false;
    penDownPointerRef.current = null;
    penLiveHandleRef.current = null;
    setPenLiveHandle(null);
    c.selection = false;
    c.discardActiveObject();
    c.requestRenderAll();
  }, []);

  /** Activate pen tool in Spline mode — Catmull-Rom interpolation through all clicked points */
  const activateSplinePen = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    resetDrawTool();
    penModeRef.current = 'spline';
    penActiveRef.current = true;
    penPointsRef.current = [];
    setPenPoints([]);
    penMouseDownRef.current = false;
    penDownPointerRef.current = null;
    penLiveHandleRef.current = null;
    setPenLiveHandle(null);
    c.selection = false;
    c.discardActiveObject();
    c.requestRenderAll();
  }, []);

  /** Start the Freehand or Arc tool; both reuse the pen session (Cancel / Done). */
  const activateDrawTool = useCallback((tool: VectorDrawTool) => {
    const c = canvasRef.current; if (!c) return;
    if (vectorEditActiveRef.current) exitVectorEditRef.current({ restoreSelection: false });
    activatePenTool();
    penModeRef.current = tool;
    setDrawTool(tool);
    // Strokes that start over artwork must draw, not drag that object.
    c.skipTargetFind = true;
  }, [activatePenTool]);

  useEffect(() => {
    if (!canvasEl.current) return;
    const c = new Canvas(canvasEl.current, {
      backgroundColor: '#ffffff',
      selection: true,
      preserveObjectStacking: true,
      // Settings → Canvas Preview Quality: "High DPI" (default) renders at the
      // device pixel ratio, "Standard" at 1× for lighter devices.
      enableRetinaScaling: loadAppSettings().previewQuality !== 'standard',
      // Allow objects to scale to their absolute minimum — no artificial lower bound
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...(({ minScaleLimit: 0 }) as any),
    });
    canvasRef.current = c;
    // Keep Shift as an additive key on desktop and add our synthetic touch flag.
    // (Typed as a cast: Fabric's typings only list the four modifier keys, but
    // the runtime reads `event[key] === true` for every entry.)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).selectionKey = ['shiftKey', MULTI_SELECT_EVENT_FLAG];
    designWidth.current = options.width;
    designHeight.current = options.height;
    fitToContainer();
    // Establish the initial history baseline before any Fabric event can
    // record a mutation.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lastCommittedSnapshotRef.current = getHistorySnapshot();

    /* ─── Selection events ─── */
    const handleSelect = () => {
      if (isHistoryProcessingRef.current || eyedropperActiveRef.current) return;
      const active = c.getActiveObject();
      // Selecting any other object ends vector node editing and hands the new
      // object normal Fabric controls.
      if (vectorEditActiveRef.current && active && active !== vectorEditObjRef.current) {
        exitVectorEditRef.current({ restoreSelection: false });
      }
      if (active) {
        setSelectedObject(active);
        options.onSelectionChange(c.getActiveObjects().map(objId));
      }
    };
    const handleDeselect = () => {
      if (isHistoryProcessingRef.current || eyedropperActiveRef.current) return;
      if (vectorEditActiveRef.current) exitVectorEditRef.current({ restoreSelection: false });
      setSelectedObject(null);
      options.onSelectionChange([]);
    };
    const handleChange = () => {
      if (isHistoryProcessingRef.current) return;
      scheduleHistoryCommit();
      syncObjects();
    };

    c.on('selection:created', handleSelect);
    c.on('selection:updated', handleSelect);
    c.on('selection:cleared', handleDeselect);
    c.on('object:added', handleChange);
    c.on('object:modified', handleChange);
    c.on('object:removed', handleChange);
    // Runs even during history restores: a removed path must never keep node
    // handles, anchors or edit state alive.
    c.on('object:removed', (e: { target?: FabricObject }) => {
      const edited = vectorEditObjRef.current;
      const removed = e.target;
      if (!edited || !removed) return;
      const isEdited = removed === edited
        || (removed.type === 'group'
          && (removed as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.().includes(edited));
      if (isEdited) exitVectorEditRef.current({ restoreSelection: false });
    });

    // Tapping empty canvas / a non-edited object (without dragging or
    // pinching) leaves node editing. Pointer-down only arms the tap so pan and
    // pinch gestures keep the editor open.
    c.on('mouse:down', (opt) => {
      vectorExitTapRef.current = null;
      if (!vectorEditActiveRef.current || penActiveRef.current || panModeRef.current) return;
      const ev = opt.e as MouseEvent & { touches?: TouchList };
      if (ev.altKey || (typeof ev.button === 'number' && ev.button > 0)) return;
      if ((ev.touches?.length ?? 0) > 1) return;
      const edited = vectorEditObjRef.current;
      const hit = opt.target as FabricObject | undefined;
      if (hit && edited && (hit === edited || (hit as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.().includes(edited))) return;
      const pt = ev.touches?.[0] ?? ev;
      vectorExitTapRef.current = { x: pt.clientX, y: pt.clientY };
    });
    c.on('mouse:up', (opt) => {
      const start = vectorExitTapRef.current;
      vectorExitTapRef.current = null;
      if (!start || !vectorEditActiveRef.current) return;
      const ev = opt.e as MouseEvent & { changedTouches?: TouchList };
      const pt = ev.changedTouches?.[0] ?? ev;
      if (Number.isFinite(pt.clientX) && Math.hypot(pt.clientX - start.x, pt.clientY - start.y) > 8) return;
      exitVectorEditRef.current({ restoreSelection: false });
      c.discardActiveObject();
      c.requestRenderAll();
    });

    /* ─── Grid + smart alignment snapping ─── */
    c.on('object:moving', (e) => {
      const target = e.target;
      if (!target) return;

      // Multi Selection tap guard: a press on an already-selected object must
      // not nudge it by finger jitter before we know whether it was a tap
      // (toggle off) or a real drag. Hold the object still until the pointer
      // travels past the slop radius.
      const tap = multiTapRef.current;
      if (tap && !tap.exceeded && tap.activeObject === target) {
        const point = getEventClientPoint(e.e);
        const travelled = point.x === undefined || point.y === undefined
          ? Infinity
          : Math.hypot(point.x - tap.startX, point.y - tap.startY);
        if (travelled <= tap.slop) {
          target.set({ left: tap.startLeft, top: tap.startTop });
          target.setCoords();
          return;
        }
        tap.exceeded = true;
      }

      if (!snapToGridRef.current) {
        movementSnapRef.current = { target: null, x: null, y: null };
        updateSmartGuides([]);
      } else {
        if (movementSnapRef.current.target !== target) {
          movementSnapRef.current = { target, x: null, y: null };
        }

        let changed = false;
        let left = target.left ?? 0;
        let top = target.top ?? 0;
        if (gridEnabledRef.current && gridSizeRef.current > 0) {
          const gridSize = gridSizeRef.current;
          const gridLeft = Math.round(left / gridSize) * gridSize;
          const gridTop = Math.round(top / gridSize) * gridSize;
          changed = Math.abs(gridLeft - left) > 0.001 || Math.abs(gridTop - top) > 0.001;
          left = gridLeft;
          top = gridTop;
          if (changed) target.set({ left, top });
        }
        if (changed) target.setCoords();

        const bounds = target.getBoundingRect();
        const xAnchors = [bounds.left, bounds.left + bounds.width / 2, bounds.left + bounds.width];
        const yAnchors = [bounds.top, bounds.top + bounds.height / 2, bounds.top + bounds.height];
        const selectedObjects = new Set(c.getActiveObjects());
        const xTargets = [0, designWidth.current / 2, designWidth.current];
        const yTargets = [0, designHeight.current / 2, designHeight.current];

        c.getObjects().forEach((sibling) => {
          const internal = sibling as FabricObject & { _isPenAux?: boolean; _isAuxLayer?: boolean };
          if (
            sibling === target ||
            selectedObjects.has(sibling) ||
            sibling.visible === false ||
            (sibling.opacity ?? 1) <= 0 ||
            internal._isPenAux ||
            internal._isAuxLayer
          ) return;

          const siblingBounds = sibling.getBoundingRect();
          xTargets.push(
            siblingBounds.left,
            siblingBounds.left + siblingBounds.width / 2,
            siblingBounds.left + siblingBounds.width,
          );
          yTargets.push(
            siblingBounds.top,
            siblingBounds.top + siblingBounds.height / 2,
            siblingBounds.top + siblingBounds.height,
          );
        });

        const zoomScale = Math.max(c.getZoom(), 0.01);
        const acquireThreshold = 9 / zoomScale;
        const releaseThreshold = 18 / zoomScale;
        const currentLocks = movementSnapRef.current;
        const xSnap = resolveAxisSnap(
          xAnchors,
          Array.from(new Set(xTargets)),
          acquireThreshold,
          releaseThreshold,
          currentLocks.x,
        );
        const ySnap = resolveAxisSnap(
          yAnchors,
          Array.from(new Set(yTargets)),
          acquireThreshold,
          releaseThreshold,
          currentLocks.y,
        );

        if (Math.abs(xSnap.delta) > 0.001 || Math.abs(ySnap.delta) > 0.001) {
          target.set({
            left: (target.left ?? 0) + xSnap.delta,
            top: (target.top ?? 0) + ySnap.delta,
          });
          target.setCoords();
        }

        movementSnapRef.current = { target, x: xSnap.lock, y: ySnap.lock };
        const guides: SmartGuide[] = [];
        if (xSnap.guide !== null) guides.push({ axis: 'vertical', position: xSnap.guide });
        if (ySnap.guide !== null) guides.push({ axis: 'horizontal', position: ySnap.guide });
        updateSmartGuides(guides);
      }

      const point = getEventClientPoint(e.e);
      showTransformHud(target, point.x, point.y);
    });
    c.on('object:scaling', (e) => {
      const t = e.target;
      if (t) {
        const point = getEventClientPoint(e.e);
        showTransformHud(t, point.x, point.y);
      }
    });
    /* ─── Mockup frames: uniform scaling, drag-over highlight, drop-to-fill ─── */
    c.on('object:scaling', (e) => {
      const t = e.target;
      if (!t || !isMockupFrame(t)) return;
      // Keep the frame (and the image inside it) undistorted.
      const corner = (e as unknown as { transform?: { corner?: string } }).transform?.corner;
      if (corner === 'mt' || corner === 'mb') t.set('scaleX', t.scaleY ?? 1);
      else t.set('scaleY', t.scaleX ?? 1);
    });
    c.on('mouse:down', () => { mockupDropTargetRef.current = null; });
    c.on('object:moving', (e) => {
      if (isHistoryProcessingRef.current) return;
      const t = e.target;
      const next = t && t.type === 'image' ? findMockupFrameForImage(c, t) : null;
      if (next !== mockupDropTargetRef.current) {
        mockupDropTargetRef.current = next;
        c.requestRenderAll();
      }
    });
    c.on('after:render', (e: { ctx?: CanvasRenderingContext2D }) => {
      const frame = mockupDropTargetRef.current;
      if (frame && e.ctx) drawMockupDropHighlight(e.ctx, c, frame);
    });
    c.on('mouse:up', () => {
      if (mockupDropTargetRef.current) {
        mockupDropTargetRef.current = null;
        c.requestRenderAll();
      }
    });
    c.on('object:modified', (e) => {
      const frame = mockupDropTargetRef.current;
      const dragged = e.target;
      mockupDropTargetRef.current = null;
      if (!frame || !dragged || dragged.type !== 'image' || isHistoryProcessingRef.current) return;
      const name = (dragged as FabricObject & { _sourceName?: string })._sourceName;
      const source = (dragged as FabricImage).getElement() as HTMLImageElement | HTMLCanvasElement;
      void ensureDurableImageElement(source).then((el) => {
        if (!c.getObjects().includes(dragged) || !c.getObjects().includes(frame)) return;
        c.discardActiveObject();
        if (!setMockupImage(frame, el, name)) { c.requestRenderAll(); return; }
        c.remove(dragged);
        c.setActiveObject(frame);
        c.requestRenderAll();
        syncObjects();
        scheduleHistoryCommit();
      });
    });

    c.on('object:rotating', (e) => {
      const t = e.target;
      if (!t) return;
      let snappedAngle: number | null = null;
      if (snapToGridRef.current) {
        if (rotationSnapRef.current.target !== t) {
          rotationSnapRef.current = { target: t, angle: null };
        }
        snappedAngle = getCardinalAngleSnap(t.angle ?? 0, rotationSnapRef.current.angle);
        rotationSnapRef.current = { target: t, angle: snappedAngle };
        if (snappedAngle !== null) {
          t.set('angle', snappedAngle);
          t.setCoords();
        }
      } else {
        rotationSnapRef.current = { target: null, angle: null };
      }
      updateSmartGuides([]);
      const point = getEventClientPoint(e.e);
      showTransformHud(t, point.x, point.y, snappedAngle !== null);
    });

    /* ─── Render-local 3D and inner-shadow hooks ─── */
    c.on('before:render', () => {
      // Install on the actual Fabric objects (including group children) before
      // the ordered object pass, so their depth is painted immediately below
      // their own face and cannot escape the canvas layer stack.
      install3DRenderHooks(c.getObjects());
    });
    const checkLayers = () => {
      const busy = c as unknown as { _currentTransform?: unknown; _isCurrentlyDrawing?: boolean };
      if (busy._currentTransform || busy._isCurrentlyDrawing) {
        syncTimerRef.current = setTimeout(checkLayers, 200);
        return;
      }
      syncTimerRef.current = null;
      const signature = c.getObjects()
        .filter((obj) => !(obj as any)._isPenAux && !(obj as any)._isAuxLayer)
        .map(visualSignature)
        .join('||');
      // Some panels mutate Fabric properties directly; pick those up once the gesture ends.
      if (signature !== lastVisualSignatureRef.current) syncObjects();
    };
    c.on('after:render', () => {
      syncTimerRef.current ??= setTimeout(checkLayers, 200);
    });
    // Release filter textures of removed images (undo, delete, page/project switch).
    c.on('object:removed', ({ target }) => {
      const image = target as unknown as { type?: string; cacheKey?: string; filters?: unknown[] };
      if (image?.type !== 'image' || !image.cacheKey || !image.filters?.length) return;
      const backend = getFilterBackend() as unknown as { evictCachesForKey?: (key: string) => void };
      backend.evictCachesForKey?.(image.cacheKey);
      backend.evictCachesForKey?.(`${image.cacheKey}_filtered`);
    });

    /* ─── Brush stroke complete ─── */
    c.on('path:created', (e: { path: Path }) => {
      if (isHistoryProcessingRef.current) return;
      if (brushActiveRef.current) {
        tagObj(e.path, 'brush');
        scheduleHistoryCommit();
      }
    });

    /* ─── Mouse:down – eyedropper, pen tool, pan ─── */
    let isPanning = false;
    let lastPanX = 0, lastPanY = 0;

    c.on('mouse:down', (opt) => {
      // Eyedropper intercept
      if (eyedropperActiveRef.current && eyedropperCallbackRef.current) {
        const me = opt.e as MouseEvent;
        if (Number.isFinite(me.clientX) && Number.isFinite(me.clientY)) {
          sampleEyedropperAt(me.clientX, me.clientY);
          eyedropperPointerDownRef.current = true;
        }
        return;
      }

      const me = opt.e as MouseEvent | TouchEvent;
      if (penActiveRef.current && (penModeRef.current === 'freehand' || penModeRef.current === 'arc')) {
        const ev = me as MouseEvent & { touches?: TouchList };
        if ((ev.touches?.length ?? 0) > 1) { abortDrawGesture(); return; }
        if (typeof ev.button === 'number' && ev.button > 0) return;
        const point = c.getScenePoint(opt.e as MouseEvent);
        beginDrawGesture({ x: point.x, y: point.y });
        return;
      }
      if (penActiveRef.current) {
        const pointer = c.getScenePoint(opt.e as MouseEvent);
        const pts = penPointsRef.current;
        // Close path when user clicks back on the first anchor (≥3 nodes already placed)
        if (pts.length >= 3) {
          const first = pts[0];
          if (Math.hypot(pointer.x - first.x, pointer.y - first.y) < 20 / c.getZoom()) {
            closePenPath();
            return;
          }
        }
        // Record the mouse-down position. The node is committed on mouse:up,
        // allowing a drag to pull out bezier control handles before releasing.
        penMouseDownRef.current = true;
        penDownPointerRef.current = { x: pointer.x, y: pointer.y };
        penLiveHandleRef.current = null;
        return;
      }
      // Touch-based pan is handled exclusively by the container touch handlers in
      // Canvas.tsx. If we let touch events reach this mouse:down pan path, Fabric
      // synthesizes them from TouchEvents where .clientX is undefined, producing NaN
      // deltas that corrupt ct.scrollLeft → black-screen viewport crash.
      const isTouch = 'touches' in me;
      if (!isTouch && (panModeRef.current || (me as MouseEvent).altKey)) {
        isPanning = true;
        c.selection = false;
        lastPanX = (me as MouseEvent).clientX;
        lastPanY = (me as MouseEvent).clientY;
        c.setCursor('grabbing');
      }
    });

    c.on('mouse:move', (opt) => {
      if (eyedropperActiveRef.current && eyedropperPointerDownRef.current && !('touches' in opt.e)) {
        const me = opt.e as MouseEvent;
        if (Number.isFinite(me.clientX) && Number.isFinite(me.clientY)) {
          sampleEyedropperAt(me.clientX, me.clientY);
        }
        return;
      }

      if (penActiveRef.current && (penModeRef.current === 'freehand' || penModeRef.current === 'arc')) {
        if (((opt.e as unknown as TouchEvent).touches?.length ?? 0) > 1) { abortDrawGesture(); return; }
        const point = c.getScenePoint(opt.e as MouseEvent);
        moveDrawGesture({ x: point.x, y: point.y }, c.getZoom());
        return;
      }

      // Bezier pen: while mouse button is held, compute live bezier handle from drag
      if (penActiveRef.current && penMouseDownRef.current && penDownPointerRef.current) {
        const pointer = c.getScenePoint(opt.e as MouseEvent);
        const dx = pointer.x - penDownPointerRef.current.x;
        const dy = pointer.y - penDownPointerRef.current.y;
        const dragDist = Math.hypot(dx, dy);
        if (dragDist > 3 / c.getZoom()) {
          const anchor = penDownPointerRef.current;
          const cpOut = { x: anchor.x + dx, y: anchor.y + dy };
          const cpIn  = { x: anchor.x - dx, y: anchor.y - dy };
          penLiveHandleRef.current = { cpOut, cpIn };
          setPenLiveHandle({ x: anchor.x, y: anchor.y, cpOut });
          // Live preview shows path from committed nodes to current drag position
          updatePenPreview(penPointsRef.current, { x: anchor.x, y: anchor.y, cpIn });
        }
      }

      // Skip pan delta math for touch events — same NaN-safety guard as mouse:down.
      if (isPanning && !('touches' in opt.e)) {
        const dx = (opt.e as MouseEvent).clientX - lastPanX;
        const dy = (opt.e as MouseEvent).clientY - lastPanY;
        lastPanX = (opt.e as MouseEvent).clientX;
        lastPanY = (opt.e as MouseEvent).clientY;
        // Pan by scrolling the container — the canvas itself stays at a fixed zoom/vpt.
        // This prevents objects from going out of the canvas element bounds.
        const ct = containerEl.current;
        if (ct) { ct.scrollLeft -= dx; ct.scrollTop -= dy; }
      }
    });

    c.on('mouse:up', () => {
      movementSnapRef.current = { target: null, x: null, y: null };
      rotationSnapRef.current = { target: null, angle: null };
      updateSmartGuides([]);
      if (eyedropperActiveRef.current) {
        finishEyedropper();
        return;
      }

      if (drawGestureRef.current) {
        endDrawGesture(c.getZoom());
        return;
      }

      // Bezier pen: commit the node (with handles if drag occurred) on mouse release
      if (penActiveRef.current && penMouseDownRef.current && penDownPointerRef.current) {
        const anchor = penDownPointerRef.current;
        const liveHandle = penLiveHandleRef.current;
        const newNode: PenPoint = {
          x: anchor.x,
          y: anchor.y,
          ...(liveHandle ? { cpOut: liveHandle.cpOut, cpIn: liveHandle.cpIn } : {}),
        };
        const newPts = [...penPointsRef.current, newNode];
        penPointsRef.current = newPts;
        setPenPoints([...newPts]);
        // Remove old Fabric circle anchors — the SVG overlay in Canvas.tsx handles visuals
        penAnchorRefs.current.forEach((ci) => { try { c.remove(ci); } catch { /* ok */ } });
        penAnchorRefs.current = [];
        setPenLiveHandle(null);
        penLiveHandleRef.current = null;
        penDownPointerRef.current = null;
        penMouseDownRef.current = false;
        updatePenPreview(newPts, null);
      } else {
        penMouseDownRef.current = false;
      }
      isPanning = false;
      c.selection = !panModeRef.current && !penActiveRef.current && !brushActiveRef.current;
      hideTransformHud();
    });

    /* ─── Multi Selection mode (additive tap-to-select for touch) ─── */
    const isMultiSelectActive = () =>
      selectionModeRef.current === 'multi' &&
      !panModeRef.current &&
      !penActiveRef.current &&
      !brushActiveRef.current &&
      !eyedropperActiveRef.current &&
      !vectorEditActiveRef.current &&
      !isHistoryProcessingRef.current;

    const isTouchLikeEvent = (ev: unknown) => {
      const { type, pointerType } = (ev ?? {}) as { type?: string; pointerType?: string };
      return (typeof type === 'string' && type.startsWith('touch')) ||
        pointerType === 'touch' || pointerType === 'pen';
    };

    /** Remove one object from the current selection, keeping store ids in sync. */
    const removeFromMultiSelection = (obj: FabricObject) => {
      const remaining = c.getActiveObjects().filter((member) => member !== obj);
      // Discarding restores every member to canvas coordinates, so rebuilding
      // the selection afterwards is lossless (same pattern as selectObjectsByIds).
      c.discardActiveObject();
      if (remaining.length === 1) {
        c.setActiveObject(remaining[0]);
      } else if (remaining.length > 1) {
        c.setActiveObject(new ActiveSelection(remaining, { canvas: c }));
      }
      c.requestRenderAll();
    };

    c.on('mouse:down:before', (opt) => {
      multiTapRef.current = null;
      if (!isMultiSelectActive()) return;

      const ev = opt.e as MouseEvent | PointerEvent | TouchEvent;
      const mouseEv = ev as MouseEvent;
      // Right / middle click, Alt-pan and real Shift-click keep Fabric's native flow.
      if (mouseEv.button || mouseEv.altKey || mouseEv.shiftKey) return;

      const active = c.getActiveObject();
      // Nothing selected yet: Fabric's default "select on press" is already right.
      if (!active) return;

      const touchLike = isTouchLikeEvent(ev);
      // Pressing a resize / rotate handle is a transform, never a selection tap.
      if (active.findControl(c.getViewportPoint(ev as TPointerEvent), touchLike)) return;

      // `currentTarget` is the top-most object under the pointer *ignoring* the
      // active-selection override, so it identifies the individual object hit.
      const info = c.findTarget(ev as TPointerEvent) as {
        target?: FabricObject;
        currentTarget?: FabricObject;
      };
      const hit = info.currentTarget ?? info.target;
      // Empty canvas (or non-interactive target): native behaviour clears selection.
      if (!hit || hit instanceof ActiveSelection || !hit.selectable || !hit.evented) return;

      const members = c.getActiveObjects();
      if (!members.includes(hit)) {
        // Unselected object: ask Fabric to ADD it instead of replacing the
        // selection. (Fabric also skips starting a drag for the press that
        // grouped, so adding an object can never accidentally move it.)
        (ev as unknown as Record<string, unknown>)[MULTI_SELECT_EVENT_FLAG] = true;
        return;
      }

      // Already-selected object: leave the press alone so dragging the group
      // works, but remember it — if it ends as a clean tap we toggle it off.
      const point = getEventClientPoint(ev);
      if (point.x === undefined || point.y === undefined) return;
      multiTapRef.current = {
        object: hit,
        activeObject: active,
        startX: point.x,
        startY: point.y,
        startLeft: active.left ?? 0,
        startTop: active.top ?? 0,
        startTime: performance.now(),
        slop: touchLike ? MULTI_TAP_SLOP_TOUCH_PX : MULTI_TAP_SLOP_MOUSE_PX,
        exceeded: false,
      };
    });

    c.on('mouse:move', (opt) => {
      const tap = multiTapRef.current;
      if (!tap || tap.exceeded) return;
      const point = getEventClientPoint(opt.e);
      if (point.x === undefined || point.y === undefined) return;
      if (Math.hypot(point.x - tap.startX, point.y - tap.startY) > tap.slop) tap.exceeded = true;
    });

    c.on('mouse:up', (opt) => {
      const tap = multiTapRef.current;
      multiTapRef.current = null;
      if (!tap || tap.exceeded || !isMultiSelectActive()) return;
      // Long-press belongs to the context menu, not to selection.
      if (performance.now() - tap.startTime > MULTI_TAP_MAX_DURATION_MS) return;
      const point = getEventClientPoint(opt.e);
      if (
        point.x !== undefined && point.y !== undefined &&
        Math.hypot(point.x - tap.startX, point.y - tap.startY) > tap.slop
      ) return;
      if (!c.getActiveObjects().includes(tap.object)) return;
      removeFromMultiSelection(tap.object);
    });

    /* ─── Pinch to zoom ─── */
    let lastDist = 0, lastMidX = 0, lastMidY = 0;
    const el = canvasEl.current!;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const [t0, t1] = [e.touches[0], e.touches[1]];
        lastDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        lastMidX = (t0.clientX + t1.clientX) / 2;
        lastMidY = (t0.clientY + t1.clientY) / 2;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const [t0, t1] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        if (lastDist === 0) { lastDist = dist; lastMidX = midX; lastMidY = midY; return; }
        const ratio = dist / lastDist;
        if (!Number.isFinite(ratio) || ratio <= 0) return;
        const rawZ = c.getZoom() * ratio;
        if (!Number.isFinite(rawZ) || rawZ <= 0) return;
        const z = Math.min(Math.max(rawZ, 0.1), 1.0);
        c.setDimensions({ width: Math.round(designWidth.current * z), height: Math.round(designHeight.current * z) });
        c.setViewportTransform([z, 0, 0, z, 0, 0]);
        const panDx = midX - lastMidX;
        const panDy = midY - lastMidY;
        panOffsetRef.current = { x: panOffsetRef.current.x + panDx, y: panOffsetRef.current.y + panDy };
        setPanOffset({ ...panOffsetRef.current });
        lastDist = dist; lastMidX = midX; lastMidY = midY;
        setZoom(z);
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });

    /* ─── Mouse wheel zoom + middle-mouse pan ───
       One non-passive native listener on the scroll container (not Fabric's
       mouse:wheel, which only fires over the artboard — everywhere else the
       wheel natively scrolled the container and fought the zoom). The wheel
       zooms around the cursor; panning stays on Space+drag, the Pan tool,
       Alt+drag and middle-mouse drag. */
    const wheelHost = containerEl.current;
    const onWheelZoom = (ev: WheelEvent) => {
      // Always own the wheel here: no native scroll, no page zoom (Ctrl+wheel),
      // and no second handler further up the tree.
      ev.preventDefault();
      ev.stopPropagation();
      const dy = normalizeWheelDelta(ev, wheelHost?.clientHeight ?? window.innerHeight);
      if (dy === 0) return;
      const rect = wheelHost?.getBoundingClientRect();
      if (!rect) return;
      applyZoomRef.current(
        c.getZoom() * wheelZoomFactor(dy, ev.ctrlKey),
        { x: ev.clientX - rect.left, y: ev.clientY - rect.top },
      );
    };
    wheelHost?.addEventListener('wheel', onWheelZoom, { passive: false });

    let middlePan: { id: number; x: number; y: number } | null = null;
    const onMiddleMouseDown = (ev: MouseEvent) => {
      // Stops the browser's middle-click autoscroll and keeps Fabric out of it.
      if (ev.button === 1) { ev.preventDefault(); ev.stopPropagation(); }
    };
    const onMiddlePointerDown = (ev: PointerEvent) => {
      if (ev.button !== 1 || !wheelHost) return;
      ev.preventDefault();
      ev.stopPropagation();
      middlePan = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
      try { wheelHost.setPointerCapture(ev.pointerId); } catch { /* ok */ }
      wheelHost.style.cursor = 'grabbing';
    };
    const onMiddlePointerMove = (ev: PointerEvent) => {
      if (!middlePan || ev.pointerId !== middlePan.id || !wheelHost) return;
      wheelHost.scrollLeft -= ev.clientX - middlePan.x;
      wheelHost.scrollTop -= ev.clientY - middlePan.y;
      middlePan = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    };
    const onMiddlePointerEnd = (ev: PointerEvent) => {
      if (!middlePan || ev.pointerId !== middlePan.id || !wheelHost) return;
      try { wheelHost.releasePointerCapture(ev.pointerId); } catch { /* ok */ }
      middlePan = null;
      wheelHost.style.cursor = '';
    };
    wheelHost?.addEventListener('mousedown', onMiddleMouseDown, true);
    wheelHost?.addEventListener('pointerdown', onMiddlePointerDown, true);
    wheelHost?.addEventListener('pointermove', onMiddlePointerMove);
    wheelHost?.addEventListener('pointerup', onMiddlePointerEnd);
    wheelHost?.addEventListener('pointercancel', onMiddlePointerEnd);

    /* ─── Neon / glow path: screen blending for real light-emission look ─── */
    c.on('path:created', (e: Record<string, unknown>) => {
      if (isHistoryProcessingRef.current) return;
      const path = e.path as FabricObject | undefined;
      if (!path) return;
      // Neon defaults to screen, but an explicit Blend Mode on the stroke wins.
      const blended = path.globalCompositeOperation && path.globalCompositeOperation !== 'source-over';
      if (brushPresetRef.current === 'glow' && !blended) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (path as any).globalCompositeOperation = 'screen';
        c.requestRenderAll();
      }
    });

    const ro = new ResizeObserver(() => {
      // Vector editing is an in-place overlay on the existing canvas. Ignore
      // layout-only changes while it is active so entering the mode cannot
      // recenter the canvas or replace the user's current zoom and scroll pan.
      if (vectorEditActiveRef.current) return;
      scheduleViewportFit();
    });
    if (containerEl.current) ro.observe(containerEl.current);
    // Assigned below, once the gesture helpers exist. Until then fit directly.
    let scheduleViewportFit: (force?: boolean) => void = () => { fitToContainer(); };

    type InterruptedCanvasTransform = {
      target?: FabricObject;
      actionPerformed?: boolean;
    };
    type CanvasLifecycleInternals = {
      _currentTransform?: InterruptedCanvasTransform | null;
      _groupSelector?: unknown;
      _isCurrentlyDrawing?: boolean;
      _willAddMouseDown?: number;
      _onMouseDown?: EventListener;
      _onMouseMove?: EventListener;
      _onMouseUp?: EventListener;
      _onTouchEnd?: EventListener;
      _getEventPrefix?: () => string;
      _resetTransformEventData?: () => void;
      mainTouchId?: number;
    };
    const lifecycleCanvas = c as unknown as CanvasLifecycleInternals;

    const hasInterruptedGesture = () => Boolean(
      isPanning ||
      penMouseDownRef.current ||
      drawGestureRef.current ||
      vectorDragStartRef.current ||
      lifecycleCanvas._currentTransform ||
      lifecycleCanvas._groupSelector ||
      lifecycleCanvas._isCurrentlyDrawing ||
      lifecycleCanvas.mainTouchId !== undefined
    );

    const clearInterruptedGesture = (force = false) => {
      if (!force && !hasInterruptedGesture()) return;

      movementSnapRef.current = { target: null, x: null, y: null };
      rotationSnapRef.current = { target: null, angle: null };
      updateSmartGuides([]);
      const needsMouseDownRebind =
        lifecycleCanvas.mainTouchId !== undefined || Boolean(lifecycleCanvas._willAddMouseDown);
      const interruptedPenDrag = penMouseDownRef.current;
      const transform = lifecycleCanvas._currentTransform;
      if (transform?.target) {
        transform.target.setCoords();
        (transform.target as FabricObject & { __corner?: string }).__corner = undefined;
        (transform.target as FabricObject & { isMoving?: boolean }).isMoving = false;
        if (transform.actionPerformed) pushUndo();
      }
      if (vectorDragStartRef.current) pushUndo();
      if (interruptedPenDrag && penPreviewRef.current) {
        const wasProcessingHistory = isHistoryProcessingRef.current;
        isHistoryProcessingRef.current = true;
        try {
          c.remove(penPreviewRef.current);
        } finally {
          isHistoryProcessingRef.current = wasProcessingHistory;
          penPreviewRef.current = null;
        }
      }

      const doc = c.upperCanvasEl.ownerDocument;
      const eventPrefix = lifecycleCanvas._getEventPrefix?.() ?? 'mouse';
      if (lifecycleCanvas._onMouseMove) {
        doc.removeEventListener(`${eventPrefix}move`, lifecycleCanvas._onMouseMove);
        doc.removeEventListener('touchmove', lifecycleCanvas._onMouseMove);
      }
      if (lifecycleCanvas._onMouseUp) {
        doc.removeEventListener(`${eventPrefix}up`, lifecycleCanvas._onMouseUp);
      }
      if (lifecycleCanvas._onTouchEnd) {
        doc.removeEventListener('touchend', lifecycleCanvas._onTouchEnd);
      }
      if (lifecycleCanvas._willAddMouseDown) {
        clearTimeout(lifecycleCanvas._willAddMouseDown);
        lifecycleCanvas._willAddMouseDown = 0;
      }
      if (needsMouseDownRebind && lifecycleCanvas._onMouseDown) {
        lifecycleCanvas._willAddMouseDown = window.setTimeout(() => {
          lifecycleCanvas._willAddMouseDown = 0;
          if (canvasRef.current !== c || !c.upperCanvasEl.isConnected) return;
          c.upperCanvasEl.addEventListener(
            `${eventPrefix}down`,
            lifecycleCanvas._onMouseDown!,
          );
        }, 400);
      }
      delete lifecycleCanvas.mainTouchId;
      lifecycleCanvas._currentTransform = null;
      lifecycleCanvas._groupSelector = null;
      lifecycleCanvas._isCurrentlyDrawing = false;
      lifecycleCanvas._resetTransformEventData?.();

      isPanning = false;
      lastPanX = 0;
      lastPanY = 0;
      lastDist = 0;
      lastMidX = 0;
      lastMidY = 0;
      penMouseDownRef.current = false;
      penDownPointerRef.current = null;
      penLiveHandleRef.current = null;
      abortDrawGesture();
      eyedropperPointerDownRef.current = false;
      vectorDragStartRef.current = null;
      multiTapRef.current = null;
      setPenLiveHandle(null);
      if (!penActiveRef.current && !brushActiveRef.current) c.selection = true;

      c.cancelRequestedRender();
    };

    /* ─── Orientation / viewport driven re-centering ───
       Rotation reports transitional sizes, so every trigger fits on the next
       animation frame and again after a ~120ms settle re-check. Fitting only
       calls setDimensions + setViewportTransform: objects, background, guides
       and undo history are untouched. It never runs mid-gesture; if the user
       is dragging / drawing / pinching it waits for the gesture to end. */
    const FIT_SETTLE_MS = 120;
    const FIT_RETRY_MS = 150;
    const FIT_MAX_RETRIES = 40;
    let fitFrame: number | null = null;
    let fitSettleTimer: ReturnType<typeof setTimeout> | null = null;
    let fitRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let viewportFitDisposed = false;

    const runViewportFit = (force: boolean, attempt = 0) => {
      if (viewportFitDisposed || vectorEditActiveRef.current) return;
      if (canvasRef.current !== c) return;
      if (hasInterruptedGesture()) {
        if (attempt >= FIT_MAX_RETRIES) return;
        if (fitRetryTimer !== null) clearTimeout(fitRetryTimer);
        fitRetryTimer = setTimeout(() => {
          fitRetryTimer = null;
          runViewportFit(force, attempt + 1);
        }, FIT_RETRY_MS);
        return;
      }
      const ct = containerEl.current;
      const last = lastFitSizeRef.current;
      if (!force && ct && last && last.w === ct.clientWidth && last.h === ct.clientHeight) return;
      fitToContainer();
    };

    scheduleViewportFit = (force = false) => {
      if (viewportFitDisposed) return;
      if (fitFrame !== null) cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(() => {
        fitFrame = null;
        runViewportFit(force);
      });
      if (fitSettleTimer !== null) clearTimeout(fitSettleTimer);
      fitSettleTimer = setTimeout(() => {
        fitSettleTimer = null;
        // Settle pass: only refits if the size moved after the first pass.
        runViewportFit(false);
      }, FIT_SETTLE_MS);
    };

    const onWindowResize = () => scheduleViewportFit(false);
    const onOrientationChange = () => scheduleViewportFit(true);
    const visualViewport = window.visualViewport;
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('orientationchange', onOrientationChange);
    visualViewport?.addEventListener('resize', onWindowResize);
    visualViewport?.addEventListener('scroll', onWindowResize);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', onOrientationChange);

    const disposeViewportFit = () => {
      viewportFitDisposed = true;
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('orientationchange', onOrientationChange);
      visualViewport?.removeEventListener('resize', onWindowResize);
      visualViewport?.removeEventListener('scroll', onWindowResize);
      screenOrientation?.removeEventListener?.('change', onOrientationChange);
      if (fitFrame !== null) cancelAnimationFrame(fitFrame);
      if (fitSettleTimer !== null) clearTimeout(fitSettleTimer);
      if (fitRetryTimer !== null) clearTimeout(fitRetryTimer);
      fitFrame = null;
      fitSettleTimer = null;
      fitRetryTimer = null;
    };

    const pauseCanvas = () => {
      if (fitToContainerFrameRef.current !== null) {
        cancelAnimationFrame(fitToContainerFrameRef.current);
        fitToContainerFrameRef.current = null;
      }
      if (resumeRefreshFrameRef.current !== null) {
        cancelAnimationFrame(resumeRefreshFrameRef.current);
        resumeRefreshFrameRef.current = null;
      }
      clearInterruptedGesture(true);
      c.cancelRequestedRender();
    };

    const scheduleResumeRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      if (resumeRefreshFrameRef.current !== null) {
        cancelAnimationFrame(resumeRefreshFrameRef.current);
      }
      resumeRefreshFrameRef.current = requestAnimationFrame(() => {
        resumeRefreshFrameRef.current = null;
        if (
          canvasRef.current !== c ||
          document.visibilityState === 'hidden' ||
          !c.lowerCanvasEl.isConnected
        ) return;

        const currentZoom = c.getZoom();
        const safeZoom = Number.isFinite(currentZoom) && currentZoom > 0 ? currentZoom : 1;
        const viewport = c.viewportTransform;
        const viewportIsUsable = Boolean(
          viewport?.every(Number.isFinite) &&
          Math.abs(viewport[0] * viewport[3] - viewport[1] * viewport[2]) > 1e-8
        );
        const validViewport = (
          viewportIsUsable && viewport
            ? [...viewport]
            : [safeZoom, 0, 0, safeZoom, 0, 0]
        ) as [number, number, number, number, number, number];
        const width = Math.max(1, Math.round(designWidth.current * safeZoom));
        const height = Math.max(1, Math.round(designHeight.current * safeZoom));

        // Reset both Fabric backing stores at their current logical size, keep
        // the user's viewport transform, and force a fresh cache/render pass.
        c.cancelRequestedRender();
        c.setDimensions({ width, height });
        c.setViewportTransform(validViewport);
        c.getObjects().forEach(markFabricObjectTreeDirty);
        c.getObjects().forEach((object) => object.setCoords());
        c.calcOffset();
        repaintCanvasSurface(c.lowerCanvasEl.closest<HTMLElement>('[data-canvas-surface]'));
        c.renderAll();
        c.renderTop();

        if (penActiveRef.current && penPointsRef.current.length > 1 && !penPreviewRef.current) {
          const wasProcessingHistory = isHistoryProcessingRef.current;
          isHistoryProcessingRef.current = true;
          try {
            updatePenPreview(penPointsRef.current, null);
          } finally {
            isHistoryProcessingRef.current = wasProcessingHistory;
          }
        }
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') pauseCanvas();
      else scheduleResumeRefresh();
    };
    // Pinching with a second finger must never leave a stray stroke behind.
    const onSecondFinger = (event: TouchEvent) => {
      if (event.touches.length > 1) abortDrawGesture();
    };
    document.addEventListener('touchstart', onSecondFinger, true);

    const onPointerCancel = () => {
      if (!hasInterruptedGesture()) return;
      clearInterruptedGesture();
      scheduleResumeRefresh();
    };
    const onTouchCancel = () => {
      if (!hasInterruptedGesture()) return;
      clearInterruptedGesture();
      scheduleResumeRefresh();
    };
    const onContextLost = (event: Event) => {
      event.preventDefault();
      pauseCanvas();
    };
    const onContextRestored = () => scheduleResumeRefresh();
    let lifecycleDisposed = false;
    let nativeLifecycleHandles: Array<{ remove: () => Promise<void> }> = [];

    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('pointercancel', onPointerCancel, true);
    document.addEventListener('touchcancel', onTouchCancel, true);
    window.addEventListener('pagehide', pauseCanvas);
    window.addEventListener('pageshow', scheduleResumeRefresh);
    window.addEventListener('focus', scheduleResumeRefresh);
    c.lowerCanvasEl.addEventListener('contextlost', onContextLost);
    c.lowerCanvasEl.addEventListener('contextrestored', onContextRestored);
    c.upperCanvasEl.addEventListener('contextlost', onContextLost);
    c.upperCanvasEl.addEventListener('contextrestored', onContextRestored);

    if (Capacitor.isNativePlatform()) {
      void Promise.all([
        CapacitorApp.addListener('pause', pauseCanvas),
        CapacitorApp.addListener('resume', scheduleResumeRefresh),
      ]).then((handles) => {
        if (lifecycleDisposed) {
          handles.forEach((handle) => { void handle.remove(); });
        } else {
          nativeLifecycleHandles = handles;
        }
      }).catch((error: unknown) => {
        console.warn('[canvas-lifecycle] Native resume listeners could not be registered.', error);
      });
    }

    return () => {
      lifecycleDisposed = true;
      disposeViewportFit();
      nativeLifecycleHandles.forEach((handle) => { void handle.remove(); });
      if (fitToContainerFrameRef.current !== null) {
        cancelAnimationFrame(fitToContainerFrameRef.current);
        fitToContainerFrameRef.current = null;
      }
      if (resumeRefreshFrameRef.current !== null) {
        cancelAnimationFrame(resumeRefreshFrameRef.current);
        resumeRefreshFrameRef.current = null;
      }
      if (undoDebounceRef.current) {
        clearTimeout(undoDebounceRef.current);
        undoDebounceRef.current = null;
      }
      if (lifecycleCanvas._willAddMouseDown) {
        clearTimeout(lifecycleCanvas._willAddMouseDown);
        lifecycleCanvas._willAddMouseDown = 0;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      document.removeEventListener('touchcancel', onTouchCancel, true);
      window.removeEventListener('pagehide', pauseCanvas);
      window.removeEventListener('pageshow', scheduleResumeRefresh);
      window.removeEventListener('focus', scheduleResumeRefresh);
      c.lowerCanvasEl.removeEventListener('contextlost', onContextLost);
      c.lowerCanvasEl.removeEventListener('contextrestored', onContextRestored);
      c.upperCanvasEl.removeEventListener('contextlost', onContextLost);
      c.upperCanvasEl.removeEventListener('contextrestored', onContextRestored);
      el.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchstart', onSecondFinger, true);
      cancelDrawFrame();
      el.removeEventListener('touchmove', onTouchMove);
      wheelHost?.removeEventListener('wheel', onWheelZoom);
      wheelHost?.removeEventListener('mousedown', onMiddleMouseDown, true);
      wheelHost?.removeEventListener('pointerdown', onMiddlePointerDown, true);
      wheelHost?.removeEventListener('pointermove', onMiddlePointerMove);
      wheelHost?.removeEventListener('pointerup', onMiddlePointerEnd);
      wheelHost?.removeEventListener('pointercancel', onMiddlePointerEnd);
      if (wheelHost) wheelHost.style.cursor = '';
      ro.disconnect();
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
      syncTimerRef.current = thumbTimerRef.current = null;
      thumbQueueRef.current.clear();
      thumbCanvas = null;
      c.dispose();
      canvasRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasEl, getHistorySnapshot, hideTransformHud, showTransformHud, updateSmartGuides]);

  /* ─── Grid / snap setters ─── */
  const setGridOptions = useCallback((enabled: boolean, snap: boolean, size: number) => {
    gridEnabledRef.current = enabled;
    snapToGridRef.current = snap;
    gridSizeRef.current = size;
    if (!snap) {
      movementSnapRef.current = { target: null, x: null, y: null };
      rotationSnapRef.current = { target: null, angle: null };
      clearSmartGuides();
    }
  }, [clearSmartGuides]);

  /* ─── Canvas background ─── */
  const setCanvasBackground = useCallback((cfg: CanvasBgConfig) => {
    const c = canvasRef.current;
    if (!c) return;
    if (cfg.type === 'image') {
      // The pixels already live on the canvas as `backgroundImage` (placed by
      // setCanvasBackgroundImage, or loaded from a saved project / history), so
      // this only refreshes the letterbox colour and the fit. Never clear it
      // here: a page switch dispatches this config before its JSON finishes loading.
      (c as Canvas & { backgroundColor: string }).backgroundColor = cfg.color || '#ffffff';
      fitBackgroundImage(c, designWidth.current, designHeight.current, cfg.imageFit ?? 'cover');
      c.requestRenderAll();
      return;
    }
    // Any other background type replaces an artboard image.
    if (getBackgroundImage(c)) (c as unknown as { backgroundImage?: undefined }).backgroundImage = undefined;
    if (cfg.type === 'transparent') {
      (c as Canvas & { backgroundColor: string }).backgroundColor = '';
    } else if (cfg.type === 'solid') {
      (c as Canvas & { backgroundColor: string }).backgroundColor = cfg.color;
    } else {
      const w = designWidth.current;
      const h = designHeight.current;
      const stops = normalizeStops(cfg.gradientStops);
      const origin = {
        x: Math.max(0, Math.min(1, cfg.gradientOrigin?.x ?? 0.5)),
        y: Math.max(0, Math.min(1, cfg.gradientOrigin?.y ?? 0.5)),
      };
      const angle = ((cfg.gradientAngle ?? 0) % 360 + 360) % 360;
      if (cfg.gradientType === 'angular') {
        const angularCanvas = createAngularGradientCanvas(w, h, stops, angle, origin);
        const scaleX = angularCanvas.width > 0 ? w / angularCanvas.width : 1;
        const scaleY = angularCanvas.height > 0 ? h / angularCanvas.height : 1;
        const pattern = new Pattern({
          source: angularCanvas,
          repeat: 'no-repeat',
          patternTransform: [scaleX, 0, 0, scaleY, 0, 0],
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c as any).backgroundColor = pattern;
      } else {
        const grad = new Gradient({
          type: cfg.gradientType === 'radial' ? 'radial' : 'linear',
          coords: cfg.gradientType === 'radial'
            ? {
                r1: 0,
                r2: Math.max(1, cfg.radialRadius ?? Math.max(w, h) / 2),
                x1: origin.x * w,
                y1: origin.y * h,
                x2: origin.x * w,
                y2: origin.y * h,
              }
            : (() => {
                const radians = (angle * Math.PI) / 180;
                const cx = w / 2;
                const cy = h / 2;
                const halfLen = Math.abs(cx * Math.cos(radians)) + Math.abs(cy * Math.sin(radians));
                return {
                  x1: cx - halfLen * Math.cos(radians),
                  y1: cy - halfLen * Math.sin(radians),
                  x2: cx + halfLen * Math.cos(radians),
                  y2: cy + halfLen * Math.sin(radians),
                };
              })(),
          colorStops: smoothStops(stops),
          gradientUnits: 'pixels',
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c as any).backgroundColor = grad;
      }
    }
    c.requestRenderAll();
  }, []);

  /**
   * Paints an image (photo or generated artwork) as the true artboard
   * background: Fabric's `backgroundImage`, not a layer. It is serialized with
   * the canvas, so undo / redo, per-page data, `.spx` packing and every export
   * path carry it with no special handling. The caller commits the undo step.
   */
  const setCanvasBackgroundImage = useCallback(async (
    src: string,
    opts: { id: string; fit: CanvasBgFit; color?: string },
  ): Promise<boolean> => {
    const c = canvasRef.current;
    if (!c) return false;
    let element: HTMLImageElement;
    try {
      element = await loadImageElement(src);
    } catch {
      return false;
    }
    if (canvasRef.current !== c) return false;
    const img = new FabricImage(element) as BackgroundImageObject;
    img._bgImageId = opts.id;
    (c as unknown as { backgroundImage?: FabricObject }).backgroundImage = img;
    fitBackgroundImage(c, designWidth.current, designHeight.current, opts.fit);
    if (opts.color !== undefined) (c as Canvas & { backgroundColor: string }).backgroundColor = opts.color;
    c.requestRenderAll();
    return true;
  }, []);

  /** Re-centres the artboard image after the design size changed or a document was loaded. */
  const refitBackgroundImage = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const img = getBackgroundImage(c);
    if (!img) return;
    fitBackgroundImage(c, designWidth.current, designHeight.current, img._bgFit ?? 'cover');
    c.requestRenderAll();
  }, []);

  /** Describes what the artboard background paints right now (image id + fit, colour or gradient). */
  const getPaintedBackground = useCallback((): PaintedBackground | null => {
    const c = canvasRef.current;
    return c ? describePaintedBackground(c) : null;
  }, []);

  /* ─── Shape center helper ─── */
  const getCenter = useCallback(() => {
    const c = canvasRef.current!;
    const vt = c.viewportTransform;
    return {
      cx: (c.width / 2 - (vt ? vt[4] : 0)) / c.getZoom(),
      cy: (c.height / 2 - (vt ? vt[5] : 0)) / c.getZoom(),
    };
  }, []);

  /* ─── Shape adders ─── */
  const addRect = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Rect({ width: DEFAULT_SHAPE_SIZE, height: DEFAULT_SHAPE_SIZE, fill: '#00F5FF', strokeWidth: 0, strokeUniform: true });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'rect'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addCircle = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Circle({ radius: DEFAULT_SHAPE_SIZE / 2, fill: '#00F5FF', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'circle'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addTriangle = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Triangle({ width: DEFAULT_SHAPE_SIZE, height: DEFAULT_SHAPE_SIZE, fill: '#00F5FF', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'triangle'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addStar = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(starPath(DEFAULT_SHAPE_SIZE / 2, 38, 5), { fill: '#FFD700', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'star'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addHexagon = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(polygonPath(6, DEFAULT_SHAPE_SIZE / 2, Math.PI / 6), { fill: '#7B2FFF', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'hexagon'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addPentagon = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(polygonPath(5, DEFAULT_SHAPE_SIZE / 2, -Math.PI / 2), { fill: '#FF6B6B', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'pentagon'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addHeart = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(HEART_PATH, { fill: '#FF2D55', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'heart'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addRightTriangle = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(RIGHT_TRI_PATH, { fill: '#34D399', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'triangle'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addArrow = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Path(ARROW_PATH, { fill: '#F59E0B', strokeWidth: 0 });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'arrow'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addLine = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Line([0, 0, DEFAULT_SHAPE_SIZE, 0], { stroke: '#00F5FF', strokeWidth: 3, fill: 'transparent' });
    prepareNewShape(obj, cx, cy);
    tagObj(obj, 'line'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addText = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const obj = new Textbox('Tap to edit', { width: 250, fontSize: 48, fill: '#1A1A1A', fontFamily: 'Inter' });
    centerObjectAt(obj, cx, cy);
    tagObj(obj, 'textbox'); c.add(obj); c.setActiveObject(obj); c.renderAll();
  }, [getCenter]);

  const addImageFromFile = useCallback(async (file: File) => {
    const c = canvasRef.current; if (!c) return;
    // Keep the source durable. A revoked blob URL is still present in
    // Fabric's JSON, but cannot be decoded by a later undo/project restore.
    const element = await loadLocalImage(file);
    const img = new FabricImage(element);
    (img as FabricImage & { _sourceName?: string })._sourceName = file.name;
    const maxDim = Math.min(designWidth.current, designHeight.current) * 0.5;
    const scale = Math.min(maxDim / (img.width || 1), maxDim / (img.height || 1));
    img.scale(scale);
    const { cx, cy } = getCenter();
    centerObjectAt(img, cx, cy);
    tagObj(img, 'image'); c.add(img); c.setActiveObject(img); c.renderAll();
  }, [getCenter]);

  const alignObjects = useCallback((type: AlignType) => {
    const c = canvasRef.current;
    if (!c) return;

    const activeSelection = c.getActiveObject();
    if (!activeSelection) return;

    // Gather active objects and immediately dissolve the selection to unlock raw absolute coordinates
    const objs = c.getActiveObjects();
    if (objs.length === 0) return;

    const cw = designWidth.current;
    const ch = designHeight.current;

    if (objs.length === 1) {
      const obj = objs[0];
      const rect = obj.getBoundingRect();
      const deltaLeft = (obj.left ?? 0) - rect.left;
      const deltaTop = (obj.top ?? 0) - rect.top;

      switch (type) {
        case 'left': obj.set({ left: deltaLeft }); break;
        case 'right': obj.set({ left: cw - rect.width + deltaLeft }); break;
        case 'top': obj.set({ top: deltaTop }); break;
        case 'bottom': obj.set({ top: ch - rect.height + deltaTop }); break;
        case 'centerH': obj.set({ left: (cw - rect.width) / 2 + deltaLeft }); break;
        case 'centerV': obj.set({ top: (ch - rect.height) / 2 + deltaTop }); break;
      }
      obj.setCoords();
    } else {
      // Multi-object alignment: destroy selection context to process raw coordinates safely
      c.discardActiveObject();

      const objectsMetadata = objs.map((obj) => {
        const rect = obj.getBoundingRect();
        return {
          obj,
          rect,
          deltaLeft: (obj.left ?? 0) - rect.left,
          deltaTop: (obj.top ?? 0) - rect.top,
        };
      });

      const bounds = {
        left: Math.min(...objectsMetadata.map((o) => o.rect.left)),
        right: Math.max(...objectsMetadata.map((o) => o.rect.left + o.rect.width)),
        top: Math.min(...objectsMetadata.map((o) => o.rect.top)),
        bottom: Math.max(...objectsMetadata.map((o) => o.rect.top + o.rect.height)),
      };
      const groupW = bounds.right - bounds.left;
      const groupH = bounds.bottom - bounds.top;

      objectsMetadata.forEach(({ obj, rect, deltaLeft, deltaTop }) => {
        switch (type) {
          case 'left': obj.set({ left: bounds.left + deltaLeft }); break;
          case 'right': obj.set({ left: bounds.right - rect.width + deltaLeft }); break;
          case 'top': obj.set({ top: bounds.top + deltaTop }); break;
          case 'bottom': obj.set({ top: bounds.bottom - rect.height + deltaTop }); break;
          case 'centerH': obj.set({ left: bounds.left + (groupW - rect.width) / 2 + deltaLeft }); break;
          case 'centerV': obj.set({ top: bounds.top + (groupH - rect.height) / 2 + deltaTop }); break;
        }
        obj.setCoords();
      });

      // Cleanly reconstruct the selection container over the newly aligned positions
      const newSelection = new ActiveSelection(objs, { canvas: c });
      c.setActiveObject(newSelection);
    }

    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  const distributeObjects = useCallback((axis: 'horizontal' | 'vertical') => {
    const c = canvasRef.current;
    if (!c) return;

    const objs = c.getActiveObjects();
    if (objs.length < 3) return;

    const metadata = objs.map((obj) => {
      const rect = obj.getBoundingRect();
      return {
        obj,
        rect,
        deltaLeft: (obj.left ?? 0) - rect.left,
        deltaTop: (obj.top ?? 0) - rect.top,
      };
    }).sort((a, b) => axis === 'horizontal' ? a.rect.left - b.rect.left : a.rect.top - b.rect.top);

    const totalSize = metadata.reduce(
      (sum, item) => sum + (axis === 'horizontal' ? item.rect.width : item.rect.height),
      0,
    );
    const start = axis === 'horizontal' ? metadata[0].rect.left : metadata[0].rect.top;
    const last = metadata[metadata.length - 1].rect;
    const end = axis === 'horizontal' ? last.left + last.width : last.top + last.height;
    const gap = Math.max(0, (end - start - totalSize) / (metadata.length - 1));

    c.discardActiveObject();
    let cursor = start;
    metadata.forEach(({ obj, rect, deltaLeft, deltaTop }) => {
      if (axis === 'horizontal') {
        obj.set({ left: cursor + deltaLeft });
        cursor += rect.width + gap;
      } else {
        obj.set({ top: cursor + deltaTop });
        cursor += rect.height + gap;
      }
      obj.setCoords();
    });

    c.setActiveObject(new ActiveSelection(objs, { canvas: c }));
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Texture overlay ───
   * Standalone, non-destructive texture layer. The texture is stored on the
   * object as `_texture` and painted by the object's render hook, so the fill
   * (solid, gradient, image) is never replaced and the blend mode, strength
   * and scale stay live-editable. It is part of EXTRA_PROPS, so it flows
   * through undo/redo, project saves, duplicate and copy/paste style. */
  const getObjectTexture = useCallback((obj: FabricObject | null | undefined): ObjectTexture | null => {
    if (!obj) return null;
    const texture = (obj as FabricObject & { _texture?: ObjectTexture | null })._texture;
    return texture && typeof texture === 'object' ? texture : null;
  }, []);

  /**
   * Set, patch or clear the texture on one or more objects.
   * - `next === null` removes the texture.
   * - `commit: false` previews live (slider drags) without creating an undo
   *   entry; call `pushUndoNow()` when the gesture ends. Default commits.
   */
  const setObjectTexture = useCallback((
    targets: FabricObject | FabricObject[] | null | undefined,
    next: Partial<ObjectTexture> | null,
    options: { commit?: boolean } = {},
  ) => {
    const c = canvasRef.current;
    if (!c || !targets) return;
    const list = Array.isArray(targets) ? targets : [targets];
    if (!list.length) return;

    list.forEach((obj) => {
      const holder = obj as FabricObject & {
        _texture?: ObjectTexture | null;
        _textureKey?: string;
        _origFill?: unknown;
      };
      // Projects saved before the standalone tool baked the texture into the
      // fill as a Pattern. Restore the original fill so only one texture system
      // is ever active on an object.
      if (holder._textureKey) {
        if (holder._origFill !== undefined) obj.set('fill', holder._origFill as never);
        holder._textureKey = undefined;
        holder._origFill = undefined;
      }

      if (next === null) {
        holder._texture = undefined;
      } else {
        const current = holder._texture;
        const merged: ObjectTexture = {
          key: next.key ?? current?.key ?? 'grit',
          source: next.key && next.key !== 'custom' ? undefined : (next.source ?? current?.source),
          strength: Math.max(0, Math.min(100, next.strength ?? current?.strength ?? DEFAULT_TEXTURE_STRENGTH)),
          blend: next.blend ?? current?.blend ?? DEFAULT_TEXTURE_BLEND,
          scale: Math.max(5, Math.min(800, next.scale ?? current?.scale ?? DEFAULT_TEXTURE_SCALE)),
        };
        if (merged.key !== 'custom') delete merged.source;
        holder._texture = merged;
      }

      obj.dirty = true;
      let parent = obj.group;
      while (parent) {
        parent.dirty = true;
        parent = parent.group;
      }
    });

    c.requestRenderAll();
    if (options.commit !== false) pushUndo();
  }, [pushUndo]);

  /** Natural tile width in px — lets the UI pick a sensible starting scale for uploads. */
  const getTextureTileWidth = useCallback((texture: ObjectTexture) => getTextureNaturalWidth(texture), []);

  /** Back-compat wrapper for callers that still pass a preset key. */
  const applyTexture = useCallback((obj: FabricObject | null, textureKey: string | null) => {
    setObjectTexture(obj, textureKey ? { key: textureKey } : null);
  }, [setObjectTexture]);

  /* ─── Apply inner shadow ─── */
  const applyInnerShadow = useCallback(
    (obj: FabricObject | null, cfg: { enabled: boolean; color: string; blur: number; offsetX: number; offsetY: number; opacity: number } | null) => {
      const c = canvasRef.current; if (!c || !obj) return;
      (obj as FabricObject & { _innerShadow?: unknown })._innerShadow = cfg;
      obj.dirty = true;
      let parent = obj.group;
      while (parent) {
        parent.dirty = true;
        parent = parent.group;
      }
      c.requestRenderAll();
      pushUndo();
    },
    [pushUndo]
  );

  /* ─── True 3D Extrusion ─── */
  const apply3DDepth = useCallback((obj: FabricObject | null, cfg: {
    enabled: boolean;
    steps: number;
    color: string;
    angle?: number;
    depthAngle?: number;
    bevel?: boolean;
    bevelTaper?: number;
    darkenIntensity?: number;
    autoShade?: boolean;
    lightAngle?: number;
    lightIntensity?: number;
    shadowDepth?: number;
    shadowFalloff?: number;
    specularHardness?: number;
  } | null) => {
    if (!obj) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const target = obj as FabricObject & { _depth3d?: unknown };
    target._depth3d = cfg;
    target.dirty = true;
    let parent = target.group;
    while (parent) {
      parent.dirty = true;
      parent = parent.group;
    }
    canvasRef.current?.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Glow / Neon ─── */
  const applyGlow = useCallback((obj: FabricObject | null, cfg: { enabled: boolean; color: string; intensity: number } | null) => {
    if (!obj) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any)._glow = cfg;
    if (cfg?.enabled) {
      obj.set('shadow', new Shadow({ color: cfg.color, blur: cfg.intensity * 2.5, offsetX: 0, offsetY: 0 }));
    } else {
      obj.set('shadow', null);
    }
    canvasRef.current?.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Gradient Fill (radialRadius is optional pixels; defaults to Math.max(w,h)/2) ─── */
  const applyGradientFill = useCallback((
    obj: FabricObject | null,
    type: GradientFillType,
    stops: { offset: number; color: string }[],
    radialRadius?: number,
    angleDeg?: number,
    origin: GradientOrigin = { x: 0.5, y: 0.5 },
    commit = true,
  ) => {
    if (!obj) return;
    const c = canvasRef.current; if (!c) return;
    const w = Math.max(1, obj.width ?? 100);
    const h = Math.max(1, obj.height ?? 100);
    // Always store / render a sorted, clamped list so the panels, the preview
    // and Fabric can never disagree about stop order.
    const safeStops = normalizeStops(stops);
    const safeOrigin = {
      x: Math.max(0, Math.min(1, origin.x)),
      y: Math.max(0, Math.min(1, origin.y)),
    };
    const safeAngle = ((angleDeg ?? 0) % 360 + 360) % 360;

    // ─── Coordinate system note ────────────────────────────────────────────────
    // Fabric's _applyPatternGradientTransform always applies:
    //   ctx.transform(1, 0, 0, 1, -width/2, -height/2)   (for 'pixels' units)
    // before calling ctx.fill(), shifting the origin to the TOP-LEFT corner of
    // the object.  So gradient pixel coords must use top-left (0,0) → (w,h).
    // ──────────────────────────────────────────────────────────────────────────

    try {
      if (type === 'angular') {
        const angularCanvas = createAngularGradientCanvas(w, h, safeStops, safeAngle, safeOrigin);
        const renderScale = angularCanvas.width > 0 ? w / angularCanvas.width : 1;
        const renderScaleY = angularCanvas.height > 0 ? h / angularCanvas.height : 1;
        const pat = new Pattern({
          source: angularCanvas,
          repeat: 'no-repeat',
          patternTransform: [renderScale, 0, 0, renderScaleY, 0, 0],
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        obj.set('fill', pat as any);
      } else {
        let coords: Record<string, number>;
        if (type === 'radial') {
          // Center at (w/2, h/2), inner radius 0, outer radius fills the shape
          const r2 = Math.max(1, radialRadius ?? Math.max(w, h) / 2);
          const cx = safeOrigin.x * w;
          const cy = safeOrigin.y * h;
          coords = { x1: cx, y1: cy, r1: 0, x2: cx, y2: cy, r2 };
        } else {
          // Linear: vector from one edge to the opposite, through the center
          // Default 0° = left→right; positive angle rotates clockwise
          const rad = (safeAngle * Math.PI) / 180;
          const cx = w / 2;
          const cy = h / 2;
          // Half-length: reach to the bounding box edge along the gradient direction
          const halfLen = Math.abs(cx * Math.cos(rad)) + Math.abs(cy * Math.sin(rad));
          coords = {
            x1: cx - halfLen * Math.cos(rad),
            y1: cy - halfLen * Math.sin(rad),
            x2: cx + halfLen * Math.cos(rad),
            y2: cy + halfLen * Math.sin(rad),
          };
        }

        const grad = new Gradient({
          type: type === 'radial' ? 'radial' : 'linear',
          coords,
          colorStops: smoothStops(safeStops),
          gradientUnits: 'pixels',
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        obj.set('fill', grad as any);
      }

      // Keep the editable source configuration alongside the Fabric fill. This is
      // also used to restore the Angular controls when the panel is reopened.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any)._gradientConfig = {
        type,
        stops: safeStops.map((stop) => ({ ...stop })),
        radialRadius: radialRadius ?? null,
        angleDeg: safeAngle,
        origin: { ...safeOrigin },
      };
      c.requestRenderAll();
      if (commit) pushUndo();
    } catch {
      // A malformed stop or unsupported Fabric fill must not take down the
      // editor. Leave the previous fill intact and keep the canvas responsive.
      return;
    }
  }, [pushUndo]);

  const applyFillOpacityToTargets = useCallback((targets: FabricObject[], fraction: number) => {
    const c = canvasRef.current;
    if (!c || targets.length === 0) return;
    const alpha = Math.max(0, Math.min(1, fraction));
    const applyToObject = (target: FabricObject) => {
      const extended = target as FabricObject & {
        _gradientConfig?: {
          type?: GradientFillType;
          stops?: { offset: number; color: string }[];
          radialRadius?: number | null;
          angleDeg?: number;
          origin?: GradientOrigin;
        };
        getObjects?: () => FabricObject[];
      };
      const fill = target.fill;
      const gradientConfig = extended._gradientConfig;
      const children = extended.getObjects?.() ?? [];
      let hasFill = false;

      // Angular gradients are rendered as patterns, so use the editable source
      // configuration to regenerate the pattern with alpha-baked stops.
      if (gradientConfig?.stops?.length && gradientConfig.type) {
        const newStops = gradientConfig.stops.map((stop) => ({
          offset: stop.offset,
          color: withAlpha(stop.color, alpha),
        }));
        applyGradientFill(
          target,
          gradientConfig.type,
          newStops,
          gradientConfig.radialRadius ?? undefined,
          gradientConfig.angleDeg ?? 0,
          gradientConfig.origin ?? { x: 0.5, y: 0.5 },
          false,
        );
        hasFill = true;
      } else if (typeof fill === 'string') {
        target.set('fill', withAlpha(fill, alpha));
        hasFill = true;
      } else if (fill && typeof fill === 'object' && 'colorStops' in (fill as object)) {
        // Gradient: rebuild with opacity baked into every stop.
        const gf = fill as {
          type?: string;
          colorStops?: { offset: number; color: string }[];
          coords?: Record<string, number>;
          gradientUnits?: string;
        };
        if (gf.colorStops?.length && gf.type) {
          const newStops = gf.colorStops.map((stop) => ({
            offset: stop.offset,
            color: withAlpha(stop.color, alpha),
          }));
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          target.set('fill', new Gradient({
            type: gf.type as 'linear' | 'radial',
            coords: gf.coords ?? {},
            colorStops: newStops,
            gradientUnits: (gf.gradientUnits ?? 'pixels') as 'pixels' | 'percentage',
          }) as any);
          const currentConfig = extended._gradientConfig;
          if (currentConfig) currentConfig.stops = newStops;
          hasFill = true;
        }
      }

      if (target.type === 'image' && !hasFill) {
        // Fabric images do not expose a fill color. Keep their existing behavior
        // as a fallback, while shape/text/vector strokes remain fill-independent.
        target.set('opacity', alpha);
      } else if (hasFill || children.length > 0) {
        // A group/shape with a fill must stay fully opaque as a Fabric object so
        // its stroke is not dimmed by the fill-opacity control.
        target.set('opacity', 1);
      } else {
        target.set('opacity', 1);
      }

      invalidateFabricObject(target);
      children.forEach(applyToObject);
    };

    targets.forEach(applyToObject);
    // requestRenderAll is the normal path; renderAll immediately flushes the
    // bitmap cache for Android WebView and Electron slider updates.
    c.renderAll();
    c.requestRenderAll();
    pushUndo();
  }, [applyGradientFill, pushUndo]);

  /* ─── Decoupled Fill Opacity (encodes alpha into fill color, never touches obj.opacity) ─── */
  const applyFillOpacity = useCallback((obj: FabricObject | null, fraction: number) => {
    if (!obj) return;
    const c = canvasRef.current;
    if (!c) return;
    const activeObjects = c.getActiveObjects();
    applyFillOpacityToTargets(activeObjects.length > 0 ? activeObjects : [obj], fraction);
  }, [applyFillOpacityToTargets]);

  /* ─── Object opacity for raster selections ─── */
  const applyObjectOpacity = useCallback((obj: FabricObject | null, fraction: number) => {
    const c = canvasRef.current;
    if (!c) return;
    const alpha = Math.max(0, Math.min(1, fraction));
    const activeObjects = c.getActiveObjects();
    const targets = activeObjects.length > 0 ? activeObjects : obj ? [obj] : [];
    if (targets.length === 0) return;

    targets.forEach((target) => {
      target.set('opacity', alpha);
      invalidateFabricObject(target);
    });

    c.renderAll();
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  const getFillOpacity = useCallback((obj: FabricObject | null): number => {
    if (!obj) return 1;
    const findOpacity = (target: FabricObject): number | null => {
      const extended = target as FabricObject & {
        _gradientConfig?: { stops?: { offset: number; color: string }[] };
        getObjects?: () => FabricObject[];
      };
      const fill = target.fill;
      if (typeof fill === 'string') return extractColorAlpha(fill);
      if (fill && typeof fill === 'object' && 'colorStops' in (fill as object)) {
        const stops = (fill as { colorStops?: { offset: number; color: string }[] }).colorStops;
        if (stops?.length) return extractColorAlpha(stops[0].color);
      }
      if (extended._gradientConfig?.stops?.length) {
        return extractColorAlpha(extended._gradientConfig.stops[0].color);
      }
      if (target.type === 'image') return target.opacity ?? 1;
      for (const child of extended.getObjects?.() ?? []) {
        const childOpacity = findOpacity(child);
        if (childOpacity !== null) return childOpacity;
      }
      return null;
    };
    return findOpacity(obj) ?? 1;
  }, []);

  /* ─── Decoupled Stroke Opacity (encodes alpha into stroke color string) ─── */
  const applyStrokeOpacity = useCallback((obj: FabricObject | null, fraction: number) => {
    if (!obj) return;
    const c = canvasRef.current; if (!c) return;
    const stroke = typeof obj.stroke === 'string' && obj.stroke ? obj.stroke : '#000000';
    obj.set('stroke', withAlpha(stroke, fraction));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).setDirty?.(true);
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  const getStrokeOpacity = useCallback((obj: FabricObject | null): number => {
    if (!obj) return 1;
    return extractColorAlpha(typeof obj.stroke === 'string' ? obj.stroke : '');
  }, []);

  /* ─── Fill Shape with Image (CSS background-size: cover — proportional, centered) ─── */
  // Accepts either a raw File or a pre-cropped HTMLCanvasElement (from FillCropModal)
  const fillShapeWithImage = useCallback(async (obj: FabricObject, source: File | HTMLCanvasElement) => {
    const c = canvasRef.current; if (!c) return;
    // Object local (pre-scale) dimensions
    const w = Math.max(1, obj.width ?? 100);
    const h = Math.max(1, obj.height ?? 100);

    let patternSource: HTMLImageElement | HTMLCanvasElement;
    let imgW: number, imgH: number;

    try {
      if (source instanceof HTMLCanvasElement) {
        // Already a cropped canvas at native resolution — use it directly.
        patternSource = source;
        imgW = source.width || 1;
        imgH = source.height || 1;
      } else {
        // Read the File locally as a data URL. This deliberately avoids
        // fetch(), external URLs, and cross-origin image loading.
        patternSource = await loadLocalImage(source);
        imgW = patternSource.naturalWidth || patternSource.width || 1;
        imgH = patternSource.naturalHeight || patternSource.height || 1;
      }

      // ── Correct patternTransform for Fabric v7 ────────────────────────────────
      // Fabric's _applyPatternGradientTransform already does:
      //   ctx.translate(-objWidth/2, -objHeight/2)   ← shifts origin to top-left
      // and then multiplies by patternTransform. So patternTransform must only
      // encode the cover-fit scale + centering — NO additional -w/2,-h/2 shift.
      //
      // Cover-fit scale: make the image fill the entire object in local space.
      const scale = Math.max(w / imgW, h / imgH);
      // Center the (possibly oversized) scaled image within the object bounds.
      const tx = -(imgW * scale - w) / 2;
      const ty = -(imgH * scale - h) / 2;

      const pat = new Pattern({
        source: patternSource,
        repeat: 'no-repeat',
        // [a, b, c, d, e, f] = [scaleX, 0, 0, scaleY, translateX, translateY]
        patternTransform: [scale, 0, 0, scale, tx, ty],
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      obj.set('fill', pat as any);
      c.requestRenderAll();
      pushUndo();
    } catch {
      // A local file that cannot be read or decoded must not leave the editor
      // in a pending fill state or replace the previous valid fill.
      return;
    }
  }, [pushUndo]);

  /* ─── Image transform helpers ─── */
  const flipHorizontal = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = c.getActiveObject(); if (!obj) return;
    obj.set({ flipX: !obj.flipX });
    obj.setCoords(); c.requestRenderAll(); pushUndo();
  }, [pushUndo]);

  const flipVertical = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = c.getActiveObject(); if (!obj) return;
    obj.set({ flipY: !obj.flipY });
    obj.setCoords(); c.requestRenderAll(); pushUndo();
  }, [pushUndo]);

  const rotate90 = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = c.getActiveObject(); if (!obj) return;
    obj.set({ angle: ((obj.angle ?? 0) + 90) % 360 });
    obj.setCoords(); c.requestRenderAll(); pushUndo();
  }, [pushUndo]);

  /* ─── Move object to specific canvas stack index (for drag-and-drop layer reorder) ─── */
  const moveObjectToIndex = useCallback((obj: FabricObject, targetIndex: number) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).moveObjectTo(obj, Math.max(0, targetIndex));
    c.renderAll(); pushUndo(); syncObjects();
  }, [pushUndo, syncObjects]);

  /* ─── Apply a complete layer-panel order in one Fabric/history update ─── */
  const reorderObjects = useCallback((orderedObjects: FabricObject[]) => {
    const c = canvasRef.current; if (!c || orderedObjects.length === 0) return;
    const canvasObjects = c.getObjects();
    const visibleObjects = orderedObjects.filter((obj) => canvasObjects.includes(obj));
    const moveTo = (c as any).moveObjectTo ?? (c as any).moveTo;
    if (typeof moveTo !== 'function') return;

    // The layer panel is top-to-bottom while Fabric's stack is bottom-to-top.
    // Moving the desired bottom object first makes every following index
    // deterministic, including a drag that crossed several cards.
    visibleObjects
      .slice()
      .reverse()
      .forEach((obj, index) => moveTo.call(c, obj, index));

    c.requestRenderAll();
    c.renderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  /* ─── Crop Image (Fabric native cropX/cropY) ─── */
  const cropImage = useCallback((obj: FabricObject, cropX: number, cropY: number, cropW: number, cropH: number) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ cropX, cropY, width: cropW, height: cropH });
    obj.setCoords();
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Apply circular clip-path to a FabricImage ─── */
  const applyCircularCrop = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    const w = obj.width ?? 100;
    const h = obj.height ?? 100;
    const r = Math.min(w, h) / 2;
    const clip = new Circle({
      radius: r,
      originX: 'center',
      originY: 'center',
    });
    obj.set('clipPath', clip);
    obj.setCoords();
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Add a raster HTMLCanvasElement as a new FabricImage at design position ─── */
  const addRasterLayer = useCallback(async (
    canvas: HTMLCanvasElement,
    designLeft: number,
    designTop: number,
    mult: number,
    sizing?: { scaleX?: number; scaleY?: number },
  ) => {
    const c = canvasRef.current; if (!c) return;
    const dataUrl = canvas.toDataURL('image/png');
    const fabImg = await FabricImage.fromURL(dataUrl);
    fabImg.set({
      left: designLeft,
      top: designTop,
      // mult is the pixel multiplier used when rasterising, so 1/mult maps
      // back from raster pixels → design units with no quality loss.
      scaleX: sizing?.scaleX ?? 1 / mult,
      scaleY: sizing?.scaleY ?? 1 / mult,
    });
    c.add(fabImg);
    c.setActiveObject(fabImg);
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Image Adjustment Filters ─── */
  const applyImageFilters = useCallback((
    obj: FabricObject,
    adjustments: { brightness: number; contrast: number; saturation: number; hue: number }
  ) => {
    const c = canvasRef.current;
    if (!c || obj.type !== 'image') return;
    const img = obj as FabricImage;
    const { brightness, contrast, saturation, hue } = adjustments;
    const filterList: object[] = [];
    if (brightness !== 0) filterList.push(new filters.Brightness({ brightness }));
    if (contrast !== 0) filterList.push(new filters.Contrast({ contrast }));
    if (saturation !== 0) filterList.push(new filters.Saturation({ saturation }));
    if (hue !== 0) filterList.push(new filters.HueRotation({ rotation: (hue / 180) * Math.PI }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    img.filters = filterList as any;
    img.applyFilters();
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Brush Engine ─── */
  const activateBrush = useCallback((
    preset: BrushPreset,
    color: string,
    size: number,
    opacity = 100,
    neonIntensity = 60,
    extras: Partial<Omit<StampBrushOptions, 'preset' | 'color' | 'size' | 'opacity' | 'neonIntensity' | 'getCenter'>> = {},
  ) => {
    const c = canvasRef.current; if (!c) return;
    resetBrushPreviewBlend(c);
    brushActiveRef.current = true;
    setIsBrushActive(true);
    c.isDrawingMode = true;
    c.selection = false;
    c.discardActiveObject();

    brushPresetRef.current = preset;
    // One stamp engine drives Paint, Neon and Airbrush so Size, Opacity,
    // Feather, Flow, Spacing and Smoothing behave the same in every mode.
    // Strokes are baked on pointer release and fire `path:created`, which
    // schedules the single Undo/Redo commit.
    c.freeDrawingBrush = new StampBrush(c, {
      preset,
      color,
      size,
      opacity,
      neonIntensity,
      feather: extras.feather ?? 0,
      flow: extras.flow ?? 100,
      spacing: extras.spacing ?? 10,
      smoothing: extras.smoothing ?? 0,
      tip: extras.tip,
      angle: extras.angle,
      roundness: extras.roundness,
      blend: extras.blend,
      sizeJitter: extras.sizeJitter,
      angleJitter: extras.angleJitter,
      scatter: extras.scatter,
      followStroke: extras.followStroke,
      symmetry: extras.symmetry,
      // Symmetry mirrors across the artboard centerlines, read per stroke so a
      // canvas resize is picked up without re-arming the brush.
      getCenter: () => ({ x: designWidth.current / 2, y: designHeight.current / 2 }),
    });
    c.requestRenderAll();
  }, []);

  const deactivateBrush = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    brushActiveRef.current = false;
    setIsBrushActive(false);
    resetBrushPreviewBlend(c);
    c.isDrawingMode = false;
    c.selection = true;
    c.requestRenderAll();
  }, []);

  /* ─── Eyedropper ─── */
  const sampleEyedropperAt = useCallback((clientX: number, clientY: number) => {
    if (!eyedropperActiveRef.current || !eyedropperCallbackRef.current) return null;
    const canvas = canvasRef.current?.getElement() as HTMLCanvasElement | undefined;
    const context = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !context) return null;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    // Fabric may use a retina-scaled backing canvas behind a CSS-sized element.
    // Map viewport coordinates into backing pixels rather than assuming the
    // CSS size is the same as canvas.width/canvas.height.
    const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((clientX - rect.left) * canvas.width / rect.width)));
    const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((clientY - rect.top) * canvas.height / rect.height)));
    try {
      const pixel = context.getImageData(sx, sy, 1, 1).data;
      const hex = `#${[pixel[0], pixel[1], pixel[2]].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
      eyedropperCallbackRef.current(hex);
      return hex;
    } catch {
      return null;
    }
  }, []);

  const finishEyedropper = useCallback(() => {
    eyedropperPointerDownRef.current = false;
    eyedropperActiveRef.current = false;
    eyedropperCallbackRef.current = null;
    setEyedropperActive(false);
    const c = canvasRef.current;
    if (!c) return;
    c.selection = true;
    c.skipTargetFind = false;
    const originalObject = eyedropperOriginalObjectRef.current;
    eyedropperOriginalObjectRef.current = null;
    if (originalObject) {
      const canvasObjects = c.getObjects();
      const canRestore = originalObject.type === 'activeSelection'
        ? (originalObject as ActiveSelection).getObjects().every((child) => canvasObjects.includes(child))
        : canvasObjects.includes(originalObject);
      if (canRestore) c.setActiveObject(originalObject);
    }
    c.requestRenderAll();
  }, []);

  const activateEyedropper = useCallback((callback: (color: string) => void) => {
    const c = canvasRef.current;
    if (!c) return;
    eyedropperOriginalObjectRef.current = c.getActiveObject() ?? null;
    eyedropperActiveRef.current = true;
    eyedropperCallbackRef.current = callback;
    eyedropperPointerDownRef.current = false;
    setEyedropperActive(true);
    // Keep the selected object in the controller refs, but remove its active
    // controls from the rendered composite so the eyedropper samples pixels
    // from the artwork rather than Fabric's selection chrome.
    c.selection = false;
    c.skipTargetFind = true;
    c.discardActiveObject();
    c.requestRenderAll();
  }, []);

  const deactivateEyedropper = useCallback(() => {
    finishEyedropper();
  }, [finishEyedropper]);

  /* ─── Vector / path anchor editor ─── */
  const refreshVectorAnchors = useCallback((activeViewportTransform?: readonly number[]) => {
    const obj = vectorEditObjRef.current;
    const c = canvasRef.current;
    if (!obj || !c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = (obj as any).path ?? [];
    const matrix = obj.calcTransformMatrix();
    const vt = activeViewportTransform ?? c.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const anchors: VectorAnchor[] = [];

    const toScreen = (lx: number, ly: number): { screenX: number; screenY: number } => {
      // Fabric renders path via: ctx.transform(calcTransformMatrix()); ctx.translate(-pathOffset.x, -pathOffset.y); draw(path)
      // So a path coordinate (lx, ly) maps to design space as: matrix * (lx - pathOffset.x, ly - pathOffset.y)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const po = (obj as any).pathOffset ?? { x: 0, y: 0 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cp = util.transformPoint({ x: lx - po.x, y: ly - po.y }, matrix as any);
      const screenPoint = util.transformPoint(cp, vt as any);
      return { screenX: screenPoint.x, screenY: screenPoint.y };
    };

    let prevAnchorScreen: { screenX: number; screenY: number } | null = null;

    let prevAnchorLocal: { x: number; y: number } | null = null;
    let firstAnchorLocal: { x: number; y: number } | null = null;
    let nextNodeIndex = 0;

    const isClosingEndpoint = (cmdIdx: number, x: number, y: number) => (
      firstAnchorLocal !== null
      && rawPath.slice(cmdIdx + 1).every((next) => next[0] === 'Z')
      && Math.abs(x - firstAnchorLocal.x) < 1e-6
      && Math.abs(y - firstAnchorLocal.y) < 1e-6
    );

    const addLinearSegmentHandles = (
      cmdIdx: number,
      start: { x: number; y: number },
      end: { x: number; y: number },
      startNodeIndex: number,
      endNodeIndex: number,
      closesPath: boolean,
    ) => {
      const startScreen = toScreen(start.x, start.y);
      const endScreen = toScreen(end.x, end.y);
      const outgoing = {
        x: start.x + (end.x - start.x) / 3,
        y: start.y + (end.y - start.y) / 3,
      };
      const incoming = {
        x: start.x + (end.x - start.x) * 2 / 3,
        y: start.y + (end.y - start.y) * 2 / 3,
      };
      const previousCommand = rawPath[cmdIdx - 1];
      const nextCommandIdx = closesPath ? 1 : cmdIdx + 1;
      const nextCommand = rawPath[nextCommandIdx];

      anchors.push({
        cmdIdx, commandType: 'L', xOff: 1, yOff: 2,
        localX: outgoing.x, localY: outgoing.y, ...toScreen(outgoing.x, outgoing.y),
        kind: 'handle', nodeIndex: startNodeIndex,
        pairScreenX: startScreen.screenX, pairScreenY: startScreen.screenY,
        anchorLocalX: start.x, anchorLocalY: start.y,
        mirrorCmdIdx: previousCommand?.[0] === 'C' ? cmdIdx - 1 : undefined,
        mirrorXOff: 3, mirrorYOff: 4,
        virtualSegment: { role: 'out', start, end, closesPath },
      });
      anchors.push({
        cmdIdx, commandType: 'L', xOff: 3, yOff: 4,
        localX: incoming.x, localY: incoming.y, ...toScreen(incoming.x, incoming.y),
        kind: 'handle', nodeIndex: endNodeIndex,
        pairScreenX: endScreen.screenX, pairScreenY: endScreen.screenY,
        anchorLocalX: end.x, anchorLocalY: end.y,
        mirrorCmdIdx: nextCommand?.[0] === 'C' ? nextCommandIdx : undefined,
        mirrorXOff: 1, mirrorYOff: 2,
        virtualSegment: { role: 'in', start, end, closesPath },
      });
    };

    // For a closed path, the incoming handle of node 0 lives on the last drawn
    // segment and the outgoing handle of the last node lives on the first.
    let lastDrawIdx = rawPath.length - 1;
    while (lastDrawIdx > 0 && rawPath[lastDrawIdx][0] === 'Z') lastDrawIdx--;

    rawPath.forEach((cmd, cmdIdx) => {
      if (cmd[0] === 'M') {
        const lx = cmd[1] as number, ly = cmd[2] as number;
        const screen = toScreen(lx, ly);
        const nodeIndex = nextNodeIndex++;
        firstAnchorLocal = { x: lx, y: ly };
        anchors.push({ cmdIdx, commandType: 'M', xOff: 1, yOff: 2, localX: lx, localY: ly, ...screen, kind: 'anchor', nodeIndex, pairScreenX: null, pairScreenY: null });
        prevAnchorScreen = screen;
        prevAnchorLocal = { x: lx, y: ly };
      } else if (cmd[0] === 'L') {
        const lx = cmd[1] as number, ly = cmd[2] as number;
        const endpoint = { x: lx, y: ly };
        const endpointScreen = toScreen(lx, ly);
        const closesPath = isClosingEndpoint(cmdIdx, lx, ly);
        const endpointNodeIndex = closesPath ? 0 : nextNodeIndex;
        if (prevAnchorLocal) {
          addLinearSegmentHandles(
            cmdIdx,
            prevAnchorLocal,
            endpoint,
            Math.max(0, nextNodeIndex - 1),
            endpointNodeIndex,
            closesPath,
          );
        }
        if (!closesPath) {
          anchors.push({
            cmdIdx, commandType: 'L', xOff: 1, yOff: 2, localX: lx, localY: ly,
            ...endpointScreen, kind: 'anchor', nodeIndex: nextNodeIndex++, pairScreenX: null, pairScreenY: null,
          });
        }
        prevAnchorScreen = endpointScreen;
        prevAnchorLocal = endpoint;
      } else if (cmd[0] === 'C') {
        const cx1 = cmd[1] as number, cy1 = cmd[2] as number;
        const cx2 = cmd[3] as number, cy2 = cmd[4] as number;
        const ex  = cmd[5] as number, ey  = cmd[6] as number;
        const ep  = toScreen(ex, ey);
        const h1  = toScreen(cx1, cy1);
        const h2  = toScreen(cx2, cy2);
        const incomingNodeIndex = Math.max(0, nextNodeIndex - 1);
        const closesPath = isClosingEndpoint(cmdIdx, ex, ey);
        const endpointNodeIndex = closesPath ? 0 : nextNodeIndex;
        if (!closesPath) nextNodeIndex += 1;
        // cp1 = out-handle of prevAnchor. Mirror = cp2 of previous C cmd (cmdIdx-1, xOff=3,4)
        anchors.push({
          cmdIdx, commandType: 'C', xOff: 1, yOff: 2, localX: cx1, localY: cy1, ...h1,
          kind: 'handle', nodeIndex: incomingNodeIndex, pairScreenX: prevAnchorScreen?.screenX ?? null, pairScreenY: prevAnchorScreen?.screenY ?? null,
          anchorLocalX: prevAnchorLocal?.x, anchorLocalY: prevAnchorLocal?.y,
          mirrorCmdIdx: cmdIdx === 1 && rawPath[lastDrawIdx]?.[0] === 'C' && isClosingEndpoint(lastDrawIdx, rawPath[lastDrawIdx][5] as number, rawPath[lastDrawIdx][6] as number)
            ? lastDrawIdx
            : cmdIdx - 1,
          mirrorXOff: 3, mirrorYOff: 4,
        });
        // cp2 = in-handle of endpoint. Mirror = cp1 of next C cmd (cmdIdx+1, xOff=1,2)
        anchors.push({
          cmdIdx, commandType: 'C', xOff: 3, yOff: 4, localX: cx2, localY: cy2, ...h2,
          kind: 'handle', nodeIndex: endpointNodeIndex, pairScreenX: ep.screenX, pairScreenY: ep.screenY,
          anchorLocalX: ex, anchorLocalY: ey,
          mirrorCmdIdx: closesPath ? 1 : cmdIdx + 1, mirrorXOff: 1, mirrorYOff: 2,
        });
        if (!closesPath) {
          anchors.push({ cmdIdx, commandType: 'C', xOff: 5, yOff: 6, localX: ex, localY: ey, ...ep, kind: 'anchor', nodeIndex: endpointNodeIndex, pairScreenX: null, pairScreenY: null });
        }
        prevAnchorScreen = ep;
        prevAnchorLocal = { x: ex, y: ey };
      } else if (cmd[0] === 'Q') {
        const cx = cmd[1] as number, cy = cmd[2] as number;
        const ex = cmd[3] as number, ey = cmd[4] as number;
        const ep = toScreen(ex, ey);
        const h  = toScreen(cx, cy);
        const controlNodeIndex = Math.max(0, nextNodeIndex - 1);
        const closesPath = isClosingEndpoint(cmdIdx, ex, ey);
        const endpointNodeIndex = closesPath ? 0 : nextNodeIndex;
        if (!closesPath) nextNodeIndex += 1;
        anchors.push({
          cmdIdx, commandType: 'Q', xOff: 1, yOff: 2, localX: cx, localY: cy, ...h,
          kind: 'handle', nodeIndex: controlNodeIndex, pairScreenX: prevAnchorScreen?.screenX ?? null, pairScreenY: prevAnchorScreen?.screenY ?? null,
        });
        if (!closesPath) {
          anchors.push({ cmdIdx, commandType: 'Q', xOff: 3, yOff: 4, localX: ex, localY: ey, ...ep, kind: 'anchor', nodeIndex: endpointNodeIndex, pairScreenX: null, pairScreenY: null });
        }
        prevAnchorScreen = ep;
        prevAnchorLocal = { x: ex, y: ey };
      } else if (cmd[0] === 'Z' && firstAnchorLocal && prevAnchorLocal) {
        const closesPath = (
          Math.abs(prevAnchorLocal.x - firstAnchorLocal.x) > 1e-6
          || Math.abs(prevAnchorLocal.y - firstAnchorLocal.y) > 1e-6
        );
        if (closesPath) {
          addLinearSegmentHandles(
            cmdIdx,
            prevAnchorLocal,
            firstAnchorLocal,
            Math.max(0, nextNodeIndex - 1),
            0,
            true,
          );
        }
        prevAnchorLocal = firstAnchorLocal;
        prevAnchorScreen = toScreen(firstAnchorLocal.x, firstAnchorLocal.y);
      }
    });

    setVectorAnchors(anchors);
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    // Anchor coordinates are stored in the overlay's screen space. Fabric's
    // object transform matrix already includes translation, rotation, scale,
    // and any parent-group transform, so refresh the overlay on each active
    // object transform event instead of moving the path's local nodes.
    const refreshTransformedVectorOverlay = (event: { target?: FabricObject }) => {
      const editedObject = vectorEditObjRef.current;
      if (editedObject && (!event.target || event.target === editedObject)) {
        refreshVectorAnchors();
      }
    };

    c.on('object:moving', refreshTransformedVectorOverlay);
    c.on('object:scaling', refreshTransformedVectorOverlay);
    c.on('object:rotating', refreshTransformedVectorOverlay);
    c.on('object:modified', refreshTransformedVectorOverlay);

    return () => {
      c.off('object:moving', refreshTransformedVectorOverlay);
      c.off('object:scaling', refreshTransformedVectorOverlay);
      c.off('object:rotating', refreshTransformedVectorOverlay);
      c.off('object:modified', refreshTransformedVectorOverlay);
    };
  }, [refreshVectorAnchors]);

  const activateVectorEdit = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    // Leave any previous session cleanly, then drop the Fabric selection while
    // the edit flag is still off so the resulting selection:cleared does not
    // immediately close the editor we are about to open.
    if (vectorEditObjRef.current && vectorEditObjRef.current !== obj) {
      vectorEditObjRef.current.set({ hasControls: true, hasBorders: true });
    }
    vectorEditActiveRef.current = false;
    c.discardActiveObject();
    vectorEditActiveRef.current = true;
    // Every edit session starts with independent (non-mirrored) handles.
    vectorMirroredNodesRef.current = new Set();
    syncVectorMirroredNodes();
    const activeViewportTransform = [...(c.viewportTransform ?? [1, 0, 0, 1, 0, 0])];
    vectorEditObjRef.current = obj;
    obj.set({ hasControls: false, hasBorders: false });
    c.requestRenderAll();
    // Initialize vector-node screen coordinates from the camera the main
    // canvas is using now; panning remains the shared workspace scroll offset.
    refreshVectorAnchors(activeViewportTransform);
    setIsVectorEditActive(true);
  }, [refreshVectorAnchors, syncVectorMirroredNodes]);

  // Wire postPenCloseRef so closePenPath (defined earlier) can call activateVectorEdit
  postPenCloseRef.current = activateVectorEdit;

  const deactivateVectorEdit = useCallback((opts?: { restoreSelection?: boolean }) => {
    const restoreSelection = opts?.restoreSelection ?? true;
    const c = canvasRef.current;
    const obj = vectorEditObjRef.current;
    // Clear every piece of edit state first so selection events fired by the
    // restore below can never re-enter this function.
    vectorEditObjRef.current = null;
    vectorDragStartRef.current = null;
    vectorExitTapRef.current = null;
    vectorEditActiveRef.current = false;
    vectorSmoothBaseRef.current = null;
    vectorMirroredNodesRef.current = new Set();
    syncVectorMirroredNodes();
    setVectorAnchors([]);
    setSelectedVectorAnchorIdx(null);
    setIsVectorEditActive(false);
    if (!c) return;
    if (obj) {
      // Always give the path its normal Fabric controls back.
      obj.set({ hasControls: true, hasBorders: true });
      let top: FabricObject = obj;
      while ((top as FabricObject & { group?: FabricObject }).group) {
        top = (top as FabricObject & { group?: FabricObject }).group as FabricObject;
      }
      const stillOnCanvas = c.getObjects().includes(top);
      if (restoreSelection && stillOnCanvas) c.setActiveObject(obj);
    }
    c.requestRenderAll();
  }, [syncVectorMirroredNodes]);

  exitVectorEditRef.current = deactivateVectorEdit;

  /**
   * The path currently open in the Vector Node Editor (null when not editing).
   * While editing, the Fabric selection is intentionally discarded, so style
   * panels (Style & Fill, Stroke) use this as their target instead of
   * `selectedObject`.
   */
  const getVectorEditObject = useCallback((): FabricObject | null => vectorEditObjRef.current, []);

  // Clicking the grey workspace around the artboard is "outside" too, but
  // Fabric never sees it (it only listens on its own canvas element).
  useEffect(() => {
    if (!isVectorEditActive) return;
    let tap: { x: number; y: number } | null = null;
    const inWorkspaceBackdrop = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el?.closest?.('[data-testid="canvas-workspace"]') && !el.closest('[data-canvas-surface]');
    };
    const onDown = (e: PointerEvent) => {
      tap = e.isPrimary && e.button === 0 && inWorkspaceBackdrop(e.target) ? { x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: PointerEvent) => {
      const start = tap; tap = null;
      if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
      deactivateVectorEdit({ restoreSelection: false });
      const c = canvasRef.current;
      c?.discardActiveObject();
      c?.requestRenderAll();
    };
    const onCancel = () => { tap = null; };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
    };
  }, [isVectorEditActive, deactivateVectorEdit]);

  /** Write a new path to the edited object, re-fit its bounds and refresh the overlay. */
  const commitVectorPath = useCallback((obj: FabricObject, newPath: [string, ...number[]][]) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ path: newPath });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    newPath.forEach((cmd) => {
      for (let k = 1; k + 1 < cmd.length; k += 2) {
        const px = cmd[k] as number, py = cmd[k + 1] as number;
        if (Number.isFinite(px) && Number.isFinite(py)) {
          minX = Math.min(minX, px); minY = Math.min(minY, py);
          maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
        }
      }
    });
    if (Number.isFinite(minX)) {
      const newPo = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldPo = (obj as any).pathOffset ?? { x: 0, y: 0 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any).set({
        pathOffset: newPo,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        left: (obj.left ?? 0) + (newPo.x - oldPo.x) * (obj.scaleX ?? 1),
        top: (obj.top ?? 0) + (newPo.y - oldPo.y) * (obj.scaleY ?? 1),
      });
    }
    obj.dirty = true;
    obj.setCoords();
    c.requestRenderAll();
    refreshVectorAnchors();
  }, [refreshVectorAnchors]);

  const vectorAnchorDragStart = useCallback((anchorIdx: number) => {
    const anchor = vectorAnchors[anchorIdx];
    if (!anchor) return;
    setSelectedVectorAnchorIdx(anchor.nodeIndex);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const startCmd = (vectorEditObjRef.current as any)?.path?.[anchor.cmdIdx] as [string, ...number[]] | undefined;
    vectorDragStartRef.current = {
      anchorIdx,
      localX: anchor.localX,
      localY: anchor.localY,
      originalCmd: startCmd ? ([...startCmd] as [string, ...number[]]) : undefined,
      moved: false,
    };
  }, [vectorAnchors]);

  const vectorAnchorDragMove = useCallback((totalClientDx: number, totalClientDy: number) => {
    const c = canvasRef.current; if (!c) return;
    const obj = vectorEditObjRef.current; if (!obj) return;
    const drag = vectorDragStartRef.current; if (!drag) return;
    const anchor = vectorAnchors[drag.anchorIdx]; if (!anchor) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rawPath: [string, ...number[]][] = [...((obj as any).path ?? [])];
    const vt = c.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const canvasDx = totalClientDx / (vt[0] || 1);
    const canvasDy = totalClientDy / (vt[3] || 1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inv = util.invertTransform(obj.calcTransformMatrix() as any);
    const localDx = inv[0] * canvasDx + inv[2] * canvasDy;
    const localDy = inv[1] * canvasDx + inv[3] * canvasDy;

    const newHandleX = drag.localX + localDx;
    const newHandleY = drag.localY + localDy;

    // A tap on a virtual (straight-segment) handle must not rewrite the path:
    // only promote L/Z to a cubic once the handle has really been dragged.
    if (Math.hypot(localDx, localDy) < 1e-6 && !drag.moved) return;
    drag.moved = true;

    // Linear paths expose virtual handles at their one-third/two-thirds
    // positions. Promote that segment to a cubic only after the user drags one;
    // the default control points reproduce the original straight line exactly.
    let newPath: [string, ...number[]][];
    if (anchor.virtualSegment) {
      const { start, end, role } = anchor.virtualSegment;
      const defaultCp1 = {
        x: start.x + (end.x - start.x) / 3,
        y: start.y + (end.y - start.y) / 3,
      };
      const defaultCp2 = {
        x: start.x + (end.x - start.x) * 2 / 3,
        y: start.y + (end.y - start.y) * 2 / 3,
      };
      const cp1 = role === 'out' ? { x: newHandleX, y: newHandleY } : defaultCp1;
      const cp2 = role === 'in' ? { x: newHandleX, y: newHandleY } : defaultCp2;
      const cubic: [string, ...number[]] = ['C', cp1.x, cp1.y, cp2.x, cp2.y, end.x, end.y];
      // Replacing Z with a cubic that ends at the initial anchor keeps the
      // closing segment closed without adding a duplicate anchor node.
      newPath = rawPath.map((cmd, i) => i === anchor.cmdIdx ? cubic : cmd);
    } else {
      newPath = rawPath.map((cmd, i) => {
        if (i !== anchor.cmdIdx) return cmd;
        const nc = [...cmd] as [string, ...number[]];
        nc[anchor.xOff] = newHandleX;
        nc[anchor.yOff] = newHandleY;
        return nc;
      });
    }

    // Handles are independent by default. The opposite handle is only moved when
    // the user has explicitly switched this node to symmetric/mirrored mode.
    // Neighbouring straight (L/Z) segments are never converted by mirroring.
    if (
      vectorMirroredNodesRef.current.has(anchor.nodeIndex) &&
      anchor.kind === 'handle' &&
      anchor.anchorLocalX !== undefined &&
      anchor.anchorLocalY !== undefined &&
      anchor.mirrorCmdIdx !== undefined &&
      anchor.mirrorCmdIdx >= 0 && anchor.mirrorCmdIdx < rawPath.length
    ) {
      const mirrorCmd = rawPath[anchor.mirrorCmdIdx];
      if (mirrorCmd && mirrorCmd[0] === 'C') {
        const aX = anchor.anchorLocalX;
        const aY = anchor.anchorLocalY;
        // Mirror = anchor + (anchor - newHandle)
        const mirX = 2 * aX - newHandleX;
        const mirY = 2 * aY - newHandleY;
        newPath = newPath.map((cmd, i) => {
          if (i !== anchor.mirrorCmdIdx) return cmd;
          const nc = [...cmd] as [string, ...number[]];
          nc[anchor.mirrorXOff!] = mirX;
          nc[anchor.mirrorYOff!] = mirY;
          return nc;
        });
      }
    }
    commitVectorPath(obj, newPath);
  }, [vectorAnchors, commitVectorPath]);

  const vectorAnchorDragEnd = useCallback(() => {
    const drag = vectorDragStartRef.current;
    vectorDragStartRef.current = null;
    if (!drag?.moved) return; // plain tap/selection: no path change, no history entry
    const obj = vectorEditObjRef.current;
    const anchor = vectorAnchors[drag.anchorIdx];
    if (obj && anchor?.virtualSegment && drag.originalCmd && drag.originalCmd[0] !== 'C') {
      // If the user dragged a virtual handle back onto its default 1/3 - 2/3
      // position, the cubic is geometrically a straight line again: restore
      // the original L/Z command instead of leaving a collinear curve behind.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const path: [string, ...number[]][] = [...((obj as any).path ?? [])];
      const cmd = path[anchor.cmdIdx];
      const { start, end } = anchor.virtualSegment;
      if (cmd && cmd[0] === 'C') {
        const eps = 1e-3;
        const near = (a: number, b: number) => Math.abs(a - b) < eps;
        const straight =
          near(cmd[1], start.x + (end.x - start.x) / 3) && near(cmd[2], start.y + (end.y - start.y) / 3) &&
          near(cmd[3], start.x + (end.x - start.x) * 2 / 3) && near(cmd[4], start.y + (end.y - start.y) * 2 / 3);
        if (straight) {
          path[anchor.cmdIdx] = drag.originalCmd;
          commitVectorPath(obj, path);
        }
      }
    }
    pushUndo();
  }, [pushUndo, vectorAnchors, commitVectorPath]);

  /* ─── Vector node add / delete / nudge ─── */

  /** Explicitly link (mirror) or unlink the opposite handles of the selected node. */
  const setSelectedVectorNodeMirrored = useCallback((enabled: boolean) => {
    if (selectedVectorAnchorIdx === null) return;
    if (enabled) vectorMirroredNodesRef.current.add(selectedVectorAnchorIdx);
    else vectorMirroredNodesRef.current.delete(selectedVectorAnchorIdx);
    syncVectorMirroredNodes();
  }, [selectedVectorAnchorIdx, syncVectorMirroredNodes]);

  const setSelectedVectorNodePosition = useCallback((x: number, y: number) => {
    const c = canvasRef.current;
    const obj = vectorEditObjRef.current;
    if (!c || !obj || selectedVectorAnchorIdx === null) return;
    const anchorsOnly = vectorAnchors.filter((anchor) => anchor.kind === 'anchor');
    const target = anchorsOnly[selectedVectorAnchorIdx];
    if (!target || !Number.isFinite(x) || !Number.isFinite(y)) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = [...((obj as any).path ?? [])];
    const newPath = rawPath.map((cmd, index) => {
      if (index !== target.cmdIdx) return cmd;
      const next = [...cmd] as [string, ...number[]];
      next[target.xOff] = x;
      next[target.yOff] = y;
      return next;
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ path: newPath });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    newPath.forEach((cmd) => {
      for (let index = 1; index + 1 < cmd.length; index += 2) {
        const px = cmd[index] as number;
        const py = cmd[index + 1] as number;
        if (Number.isFinite(px) && Number.isFinite(py)) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
      }
    });
    if (Number.isFinite(minX)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldOffset = (obj as any).pathOffset ?? { x: 0, y: 0 };
      const nextOffset = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      // Keep the path's transformed position stable while its bounds change.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any).set({
        pathOffset: nextOffset,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        left: (obj.left ?? 0) + (nextOffset.x - oldOffset.x) * (obj.scaleX ?? 1),
        top: (obj.top ?? 0) + (nextOffset.y - oldOffset.y) * (obj.scaleY ?? 1),
      });
    }
    obj.dirty = true;
    obj.setCoords();
    c.requestRenderAll();
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, vectorAnchors, refreshVectorAnchors, pushUndo]);

  const setSelectedVectorNodeCurveType = useCallback((curve: 'corner' | 'curve') => {
    const c = canvasRef.current;
    const obj = vectorEditObjRef.current;
    if (!c || !obj || selectedVectorAnchorIdx === null) return;
    const anchorsOnly = vectorAnchors.filter((anchor) => anchor.kind === 'anchor');
    const target = anchorsOnly[selectedVectorAnchorIdx];
    if (!target) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = [...((obj as any).path ?? [])];
    const command = rawPath[target.cmdIdx];
    if (!command) return;
    let nextCommand: [string, ...number[]] | null = null;
    const x = command[target.xOff] as number;
    const y = command[target.yOff] as number;
    if (curve === 'corner' && (command[0] === 'C' || command[0] === 'Q')) {
      nextCommand = ['L', x, y];
    } else if (curve === 'curve' && command[0] === 'L') {
      const previous = [...anchorsOnly.slice(0, selectedVectorAnchorIdx)].reverse()[0];
      if (previous) {
        const dx = x - previous.localX;
        const dy = y - previous.localY;
        // Offset both control points perpendicular to the straight segment so
        // selecting Curve creates visible curvature instead of encoding the
        // same line with collinear cubic handles.
        const curveOffsetX = -dy * 0.2;
        const curveOffsetY = dx * 0.2;
        nextCommand = [
          'C',
          previous.localX + dx / 3 + curveOffsetX,
          previous.localY + dy / 3 + curveOffsetY,
          previous.localX + (dx * 2) / 3 + curveOffsetX,
          previous.localY + (dy * 2) / 3 + curveOffsetY,
          x,
          y,
        ];
      }
    }
    if (!nextCommand) return;
    rawPath[target.cmdIdx] = nextCommand;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ path: rawPath });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    rawPath.forEach((cmd) => {
      for (let index = 1; index + 1 < cmd.length; index += 2) {
        const px = cmd[index] as number;
        const py = cmd[index + 1] as number;
        if (Number.isFinite(px) && Number.isFinite(py)) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
      }
    });
    if (Number.isFinite(minX)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldOffset = (obj as any).pathOffset ?? { x: 0, y: 0 };
      const nextOffset = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any).set({
        pathOffset: nextOffset,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        left: (obj.left ?? 0) + (nextOffset.x - oldOffset.x) * (obj.scaleX ?? 1),
        top: (obj.top ?? 0) + (nextOffset.y - oldOffset.y) * (obj.scaleY ?? 1),
      });
    }
    obj.dirty = true;
    obj.setCoords();
    c.requestRenderAll();
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, vectorAnchors, refreshVectorAnchors, pushUndo]);


  /** Smooth availability + current percent for the selected node (drives the Smooth capsule). */
  const selectedVectorNodeSmooth = useMemo(() => {
    const obj = vectorEditObjRef.current;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const path: PathCommand[] = ((obj as any)?.path ?? []) as PathCommand[];
    return describeNodeSmoothness(path, selectedVectorAnchorIdx);
    // vectorAnchors changes after every path commit, which keeps this in sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vectorAnchors, selectedVectorAnchorIdx]);

  /** Live smoothing while the slider moves: no history entry until release. */
  const setSelectedVectorNodeSmoothness = useCallback((percent: number) => {
    const obj = vectorEditObjRef.current;
    if (!obj || selectedVectorAnchorIdx === null) return;
    if (!vectorSmoothBaseRef.current || vectorSmoothBaseRef.current.nodeIndex !== selectedVectorAnchorIdx) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const current: PathCommand[] = (((obj as any).path ?? []) as PathCommand[]).map((cmd) => [...cmd] as PathCommand);
      vectorSmoothBaseRef.current = { nodeIndex: selectedVectorAnchorIdx, path: current };
    }
    const next = smoothNode(vectorSmoothBaseRef.current.path, selectedVectorAnchorIdx, percent);
    if (next) commitVectorPath(obj, next);
  }, [selectedVectorAnchorIdx, commitVectorPath]);

  /** Slider release: one undo/redo entry for the whole gesture. */
  const commitSelectedVectorNodeSmoothness = useCallback(() => {
    vectorSmoothBaseRef.current = null;
    pushUndo();
  }, [pushUndo]);

  /** Nudge the currently selected anchor by (dx, dy) in design units */
  const nudgeSelectedVectorNode = useCallback((dx: number, dy: number) => {
    const c = canvasRef.current; if (!c) return;
    const obj = vectorEditObjRef.current; if (!obj) return;
    if (selectedVectorAnchorIdx === null) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = (obj as any).path ?? [];
    const anchorsOnly = vectorAnchors.filter(a => a.kind === 'anchor');
    const target = anchorsOnly[selectedVectorAnchorIdx];
    if (!target) return;

    // `dx` / `dy` are design pixels, independent of zoom; only the linear part
    // of the inverse transform applies to a movement.
    const inv = util.invertTransform(obj.calcTransformMatrix());
    const localDx = inv[0] * dx + inv[2] * dy;
    const localDy = inv[1] * dx + inv[3] * dy;
    const nextX = target.localX + localDx;
    const nextY = target.localY + localDy;

    // A closed outline draws back to its first node: move that end with it.
    let lastDraw = rawPath.length - 1;
    while (lastDraw > 0 && rawPath[lastDraw][0] === 'Z') lastDraw--;
    const end = rawPath[lastDraw];
    const movesClosingEnd = rawPath[target.cmdIdx]?.[0] === 'M' && lastDraw > target.cmdIdx
      && Math.abs((end[end.length - 2] as number) - target.localX) < 1e-6
      && Math.abs((end[end.length - 1] as number) - target.localY) < 1e-6;

    const newPath = rawPath.map((cmd, i) => {
      const nc = [...cmd] as PathCommand;
      if (i === target.cmdIdx) {
        nc[target.xOff] = nextX;
        nc[target.yOff] = nextY;
      } else if (movesClosingEnd && i === lastDraw) {
        nc[nc.length - 2] = nextX;
        nc[nc.length - 1] = nextY;
      }
      return nc;
    });

    replacePathGeometry(obj, newPath);
    c.requestRenderAll();
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, vectorAnchors, refreshVectorAnchors, pushUndo]);

  /* ─── Reverse direction / split at node ─── */

  const reverseVectorDirection = useCallback(() => {
    const c = canvasRef.current;
    const obj = vectorEditObjRef.current;
    if (!c || !obj) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const path = ((obj as any).path ?? []) as PathCommand[];
    const next = reversePath(path);
    if (!next) return;
    // Keep the same physical node (and its mirroring) selected.
    const remap = (node: number) => reversedNodeIndex(path, node);
    const mirrored = [...vectorMirroredNodesRef.current]
      .map(remap)
      .filter((node): node is number => node !== null);
    vectorMirroredNodesRef.current = new Set(mirrored);
    vectorSmoothBaseRef.current = null;
    replacePathGeometry(obj, next);
    syncVectorMirroredNodes();
    setSelectedVectorAnchorIdx(selectedVectorAnchorIdx === null ? null : remap(selectedVectorAnchorIdx));
    c.requestRenderAll();
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, syncVectorMirroredNodes, refreshVectorAnchors, pushUndo]);

  /** What `Split at Point` would do for the selected node; null when it cannot. */
  const vectorSplitKind = useMemo(() => {
    const obj = vectorEditObjRef.current;
    if (!obj || selectedVectorAnchorIdx === null) return null;
    const target = vectorAnchors.filter((a) => a.kind === 'anchor')[selectedVectorAnchorIdx];
    if (!target) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = splitPathAt(((obj as any).path ?? []) as PathCommand[], target.cmdIdx);
    // Cutting into two layers is not offered for a path nested inside a group.
    if (!result || (result.kind === 'split' && obj.group)) return null;
    return result.kind;
  }, [vectorAnchors, selectedVectorAnchorIdx]);

  const splitVectorAtSelectedNode = useCallback(async () => {
    const c = canvasRef.current;
    const obj = vectorEditObjRef.current;
    if (!c || !obj || selectedVectorAnchorIdx === null) return;
    const target = vectorAnchors.filter((a) => a.kind === 'anchor')[selectedVectorAnchorIdx];
    if (!target) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = splitPathAt(((obj as any).path ?? []) as PathCommand[], target.cmdIdx);
    if (!result) return;

    let second: FabricObject | null = null;
    if (result.kind === 'split') {
      if (obj.group) return;
      second = await obj.clone(EXTRA_PROPS);
      // The session may have ended while the copy was being made.
      if (vectorEditObjRef.current !== obj || !c.getObjects().includes(obj)) return;
    }

    vectorMirroredNodesRef.current = new Set();
    vectorSmoothBaseRef.current = null;
    syncVectorMirroredNodes();

    if (result.kind === 'open') {
      replacePathGeometry(obj, result.path);
      setSelectedVectorAnchorIdx(0);
    } else if (second) {
      // The copy keeps the original's editing flags off; give it normal controls.
      second.set({ hasControls: true, hasBorders: true });
      tagObj(second, 'path');
      replacePathGeometry(second, result.second);
      replacePathGeometry(obj, result.first);
      c.insertAt(c.getObjects().indexOf(obj) + 1, second);
    }
    c.requestRenderAll();
    refreshVectorAnchors();
    pushUndo();
    syncObjects();
  }, [selectedVectorAnchorIdx, vectorAnchors, syncVectorMirroredNodes, refreshVectorAnchors, pushUndo, syncObjects]);

  /** Delete the currently selected anchor node */
  const deleteSelectedVectorNode = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = vectorEditObjRef.current; if (!obj) return;
    if (selectedVectorAnchorIdx === null) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = (obj as any).path ?? [];
    const anchorsOnly = vectorAnchors.filter(a => a.kind === 'anchor');
    const target = anchorsOnly[selectedVectorAnchorIdx];
    if (!target) return;

    // Remove the command at cmdIdx (and any adjacent handle commands for C segments)
    const newPath = rawPath.filter((_, i) => i !== target.cmdIdx);
    if (newPath.length < 1) return; // Must keep at least M

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ path: newPath });
    // Update bbox
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    newPath.forEach(cmd => {
      for (let k = 1; k + 1 < cmd.length; k += 2) {
        const px = cmd[k] as number, py = cmd[k + 1] as number;
        if (Number.isFinite(px) && Number.isFinite(py)) {
          minX = Math.min(minX, px); minY = Math.min(minY, py);
          maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
        }
      }
    });
    if (Number.isFinite(minX)) {
      const newPo = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const oldPo = (obj as any).pathOffset ?? { x: 0, y: 0 };
      const dX = newPo.x - oldPo.x, dY = newPo.y - oldPo.y;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any).set({
        pathOffset: newPo, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY),
        left: (obj.left ?? 0) + dX * (obj.scaleX ?? 1),
        top: (obj.top ?? 0) + dY * (obj.scaleY ?? 1),
      });
    }
    obj.dirty = true;
    obj.setCoords();
    c.requestRenderAll();
    shiftVectorMirroredNodes(selectedVectorAnchorIdx, -1);
    setSelectedVectorAnchorIdx(prev => prev === null ? null : Math.max(0, prev - 1));
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, vectorAnchors, refreshVectorAnchors, pushUndo, shiftVectorMirroredNodes]);

  /** Insert a new anchor at the midpoint after the selected anchor */
  const addVectorNodeAfter = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = vectorEditObjRef.current; if (!obj) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawPath: [string, ...number[]][] = (obj as any).path ?? [];
    const anchorsOnly = vectorAnchors.filter(a => a.kind === 'anchor');
    const targetIdx = selectedVectorAnchorIdx ?? (anchorsOnly.length > 0 ? 0 : null);
    if (targetIdx === null) return;
    const target = anchorsOnly[targetIdx];
    const next = anchorsOnly[targetIdx + 1];
    if (!target) return;

    // Midpoint between target and next anchor (or +30px right if last node)
    const mx = next ? (target.localX + next.localX) / 2 : target.localX + 30;
    const my = next ? (target.localY + next.localY) / 2 : target.localY;

    const insertAfterCmdIdx = target.cmdIdx;
    const newCmd: [string, ...number[]] = ['L', mx, my];
    const newPath = [
      ...rawPath.slice(0, insertAfterCmdIdx + 1),
      newCmd,
      ...rawPath.slice(insertAfterCmdIdx + 1),
    ];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).set({ path: newPath });
    obj.dirty = true;
    obj.setCoords();
    c.requestRenderAll();
    shiftVectorMirroredNodes(targetIdx, 1);
    setSelectedVectorAnchorIdx(targetIdx + 1);
    refreshVectorAnchors();
    pushUndo();
  }, [selectedVectorAnchorIdx, vectorAnchors, refreshVectorAnchors, pushUndo, shiftVectorMirroredNodes]);

  /* ─── Pan Mode ─── */
  const setPanMode = useCallback((active: boolean) => {
    panModeRef.current = active;
    const c = canvasRef.current; if (!c) return;
    if (active) {
      c.selection = false;
      c.discardActiveObject();
      c.defaultCursor = 'grab';
      c.hoverCursor = 'grab';
      c.moveCursor = 'grabbing';
    } else {
      c.selection = true;
      c.defaultCursor = 'default';
      c.hoverCursor = 'move';
      c.moveCursor = 'move';
    }
    c.requestRenderAll();
  }, []);

  /* ─── Selection mode (single / multi tap-to-select) ─── */
  const setSelectionMode = useCallback((mode: SelectionMode) => {
    selectionModeRef.current = mode;
    multiTapRef.current = null;
  }, []);

  /* ─── Zoom Level ─── */
  /**
   * Sets the zoom and keeps one point of the artboard fixed on screen.
   *
   * Pan is the container's scroll offset, so scroll is the equivalent of
   * panX/panY: with the artboard inset by `margin`, the design point under a
   * viewport point (ax, ay) is
   *   world = (scroll + a - margin) / zoom
   * and after the zoom change we solve for the scroll that puts that same
   * world point back under (ax, ay):
   *   scroll = world * newZoom + newMargin - a
   *
   * `anchor` is in container-viewport pixels (the wheel passes the cursor).
   * Without one, the viewport center is used (slider, +/-, presets, shortcuts).
   */
  const applyZoom = useCallback((rawZ: number, anchor?: { x: number; y: number }) => {
    const c = canvasRef.current; if (!c) return;
    if (!Number.isFinite(rawZ) || rawZ <= 0) return;
    const z = Math.min(Math.max(rawZ, MIN_ZOOM), MAX_ZOOM);
    const oldZ = c.getZoom();
    if (!Number.isFinite(oldZ) || oldZ <= 0) return;
    if (Math.abs(z - oldZ) < 1e-6) return;

    const ct = containerEl.current;
    const dw = designWidth.current;
    const dh = designHeight.current;
    let worldX = 0, worldY = 0, ax = 0, ay = 0;
    if (ct) {
      const vw = ct.clientWidth;
      const vh = ct.clientHeight;
      ax = anchor && Number.isFinite(anchor.x) ? anchor.x : vw / 2;
      ay = anchor && Number.isFinite(anchor.y) ? anchor.y : vh / 2;
      worldX = (ct.scrollLeft + ax - getPanMargin(vw, dw * oldZ)) / oldZ;
      worldY = (ct.scrollTop + ay - getPanMargin(vh, dh * oldZ)) / oldZ;
    }

    c.setDimensions({ width: Math.round(dw * z), height: Math.round(dh * z) });
    c.setViewportTransform([z, 0, 0, z, 0, 0]);
    // Commit the new scroll-area size before touching scroll, otherwise the
    // browser clamps the new offset against the old (smaller/larger) content.
    flushSync(() => setZoom(z));

    if (ct) {
      ct.scrollLeft = worldX * z + getPanMargin(ct.clientWidth, dw * z) - ax;
      ct.scrollTop = worldY * z + getPanMargin(ct.clientHeight, dh * z) - ay;
    }
  }, [containerEl]);
  applyZoomRef.current = applyZoom;

  const setZoomLevel = useCallback((percent: number) => {
    applyZoom(percent / 100);
  }, [applyZoom]);

  const zoomIn = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    applyZoom(c.getZoom() * 1.25);
  }, [applyZoom]);

  const zoomOut = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    applyZoom(c.getZoom() * 0.8);
  }, [applyZoom]);

  const resetZoom = useCallback(() => { fitToContainer(); }, [fitToContainer]);

  /** Relative zoom; `anchor` is in workspace pixels (Spiexel Remote pinch). */
  const zoomBy = useCallback((factor: number, anchor?: { x: number; y: number }) => {
    const c = canvasRef.current; if (!c) return;
    applyZoomRef.current(c.getZoom() * factor, anchor);
  }, []);

  /** Re-centers the artboard in the scrollable workspace (reset pan) without changing the zoom level. */
  const centerCanvas = useCallback(() => {
    const c = canvasRef.current;
    const ct = containerEl.current;
    if (!c || !ct) return;
    // Same geometry fitToContainer uses (margins come from getPanMargin).
    const z = c.getZoom();
    const cw = Math.round(designWidth.current * z);
    const ch = Math.round(designHeight.current * z);
    const centered = getCenteredScroll(ct.clientWidth, ct.clientHeight, cw, ch);
    ct.scrollLeft = centered.left;
    ct.scrollTop = centered.top;
  }, [containerEl]);

  /* ─── Bezier Curve ─── */
  const addBezierCurve = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const pathStr = `M ${cx - 90},${cy} C ${cx - 45},${cy - 90} ${cx + 45},${cy - 90} ${cx + 90},${cy}`;
    const obj = new Path(pathStr, { stroke: '#00F5FF', strokeWidth: 3, fill: 'transparent', strokeLineCap: 'round' });
    tagObj(obj, 'path');
    c.add(obj); c.setActiveObject(obj); c.renderAll();
    activateVectorEdit(obj);
  }, [getCenter, activateVectorEdit]);

  /* ─── Spline Path ─── */
  const addSplinePath = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const { cx, cy } = getCenter();
    const pathStr = [
      `M ${cx - 100},${cy}`,
      `Q ${cx - 50},${cy - 80} ${cx},${cy}`,
      `Q ${cx + 50},${cy + 80} ${cx + 100},${cy}`,
    ].join(' ');
    const obj = new Path(pathStr, { stroke: '#00F5FF', strokeWidth: 3, fill: 'transparent', strokeLineCap: 'round' });
    tagObj(obj, 'path');
    c.add(obj); c.setActiveObject(obj); c.renderAll();
    activateVectorEdit(obj);
  }, [getCenter, activateVectorEdit]);

  /* ─── Universal Mask (clipPath) ─── */
  const applyMaskFromSelection = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const active = c.getActiveObjects();
    if (active.length < 2) return;

    const allObjs = c.getObjects();
    // Sort by z-order: topmost (highest index) becomes the clip shape
    const sorted = [...active].sort((a, b) => allObjs.indexOf(a) - allObjs.indexOf(b));
    const target = sorted[0];       // bottom-most object = content
    const maskShape = sorted[sorted.length - 1]; // topmost = clip shape

    maskShape.clone(EXTRA_PROPS).then((clonedMask: FabricObject) => {
      // absolutePositioned:true → Fabric uses canvas-absolute coordinates directly,
      // so no manual coordinate offset math is needed. The clone sits exactly where
      // the original mask shape was on the canvas, clipping the target object.
      clonedMask.set({ absolutePositioned: true });
      clonedMask.setCoords();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (target as any).clipPath = clonedMask;
      c.remove(maskShape);
      c.discardActiveObject();
      c.setActiveObject(target);
      target.setCoords();
      c.requestRenderAll();
      pushUndo();
    });
  }, [pushUndo]);

  const releaseMask = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const obj = c.getActiveObject(); if (!obj) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).clipPath = undefined;
    obj.setCoords();
    c.requestRenderAll();
    pushUndo();
  }, [pushUndo]);

  /* ─── Expose push helpers for external callers (panels, nudge, etc.) ─── */
  const pushUndoNow = useCallback(() => {
    if (undoDebounceRef.current) { clearTimeout(undoDebounceRef.current); undoDebounceRef.current = null; }
    pushUndo();
  }, [pushUndo]);

  const commitChange = useCallback(() => {
    syncObjects();
    scheduleHistoryCommit();
  }, [scheduleHistoryCommit, syncObjects]);

  /* ─── Undo / Redo ─── */
  const restoreHistorySnapshot = useCallback(async (snapshot: string): Promise<boolean> => {
    const c = canvasRef.current;
    if (!c || !snapshot) return false;
    const previousRenderOnAddRemove = c.renderOnAddRemove;
    isHistoryProcessingRef.current = true;
    c.renderOnAddRemove = false;
    try {
      // Fabric 7 enlivenObjects() resolves the full object graph first and
      // only then clears/replaces the canvas. Do not clear manually here:
      // keeping the previous frame visible prevents flashing and keeps a
      // failed async restore non-destructive.
      await (c as any).loadFromJSON(expandHistorySnapshot(snapshot));
      refitBackgroundImage();
      return true;
    } catch (error) {
      console.error('[history] Unable to restore snapshot', error);
      return false;
    } finally {
      c.renderOnAddRemove = previousRenderOnAddRemove;
      if (previousRenderOnAddRemove) c.requestRenderAll();
      isHistoryProcessingRef.current = false;
    }
  }, [expandHistorySnapshot, refitBackgroundImage]);

  const undo = useCallback(async () => {
    const c = canvasRef.current;
    if (!c || undoStack.current.length === 0 || isHistoryProcessingRef.current) return;
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    const current = getHistorySnapshot() || lastCommittedSnapshotRef.current;
    const prev = undoStack.current[undoStack.current.length - 1];
    const restored = await restoreHistorySnapshot(prev);
    if (!restored) return;
    undoStack.current.pop();
    if (current) redoStack.current.push(current);
    lastCommittedSnapshotRef.current = prev;
    pruneHistoryAssets();
    options.onUndoRedoChange(undoStack.current.length > 0, redoStack.current.length > 0);
    setHistoryVersion((v) => v + 1);
    options.onBackgroundRestored?.(describePaintedBackground(c));
    syncObjects(); setSelectedObject(null); options.onSelectionChange([]);
  }, [getHistorySnapshot, options, pruneHistoryAssets, restoreHistorySnapshot, syncObjects]);

  const redo = useCallback(async () => {
    const c = canvasRef.current;
    if (!c || redoStack.current.length === 0 || isHistoryProcessingRef.current) return;
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    const current = getHistorySnapshot() || lastCommittedSnapshotRef.current;
    const next = redoStack.current[redoStack.current.length - 1];
    const restored = await restoreHistorySnapshot(next);
    if (!restored) return;
    redoStack.current.pop();
    if (current) undoStack.current.push(current);
    lastCommittedSnapshotRef.current = next;
    pruneHistoryAssets();
    options.onUndoRedoChange(undoStack.current.length > 0, redoStack.current.length > 0);
    setHistoryVersion((v) => v + 1);
    options.onBackgroundRestored?.(describePaintedBackground(c));
    syncObjects(); setSelectedObject(null); options.onSelectionChange([]);
  }, [getHistorySnapshot, options, pruneHistoryAssets, restoreHistorySnapshot, syncObjects]);

  /* ─── History timeline (desktop dropdown) ─── */
  /** Oldest → newest: undo entries, the current state, then redoable states. */
  const getHistoryTimeline = useCallback(() => ({
    snapshots: [...undoStack.current, lastCommittedSnapshotRef.current, ...[...redoStack.current].reverse()],
    current: undoStack.current.length,
  }), []);

  /** Restores any timeline entry in one load; skipped states stay on the other stack. */
  const jumpToHistory = useCallback(async (target: number) => {
    const c = canvasRef.current;
    if (!c || isHistoryProcessingRef.current) return;
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
      pushUndo();
    }
    const from = undoStack.current.length;
    if (target === from || target < 0 || target > from + redoStack.current.length) return;
    const current = getHistorySnapshot() || lastCommittedSnapshotRef.current;
    const timeline = [...undoStack.current, current, ...[...redoStack.current].reverse()];
    if (!(await restoreHistorySnapshot(timeline[target]))) return;
    undoStack.current = timeline.slice(0, target);
    redoStack.current = timeline.slice(target + 1).reverse();
    lastCommittedSnapshotRef.current = timeline[target];
    pruneHistoryAssets();
    options.onUndoRedoChange(undoStack.current.length > 0, redoStack.current.length > 0);
    setHistoryVersion((v) => v + 1);
    options.onBackgroundRestored?.(describePaintedBackground(c));
    syncObjects(); setSelectedObject(null); options.onSelectionChange([]);
  }, [getHistorySnapshot, options, pruneHistoryAssets, pushUndo, restoreHistorySnapshot, syncObjects]);

  /* ─── Per-document history transfer (desktop document tabs) ─── */
  const captureHistory = useCallback((): CanvasHistoryState => ({
    undo: [...undoStack.current],
    redo: [...redoStack.current],
    last: lastCommittedSnapshotRef.current,
    assets: Array.from(historyAssetRefToSourceRef.current.entries()),
  }), []);

  const restoreHistory = useCallback((history: CanvasHistoryState) => {
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    undoStack.current = [...history.undo];
    redoStack.current = [...history.redo];
    // The asset sequence counter is never reset, so refs from different
    // documents can never collide when these maps are swapped.
    historyAssetRefToSourceRef.current = new Map(history.assets);
    historyAssetSourceToRefRef.current = new Map(history.assets.map(([ref, source]) => [source, ref]));
    if (history.last) lastCommittedSnapshotRef.current = history.last;
    options.onUndoRedoChange(undoStack.current.length > 0, redoStack.current.length > 0);
    setHistoryVersion((v) => v + 1);
  }, [options]);

  /* ─── Export (Fixed: Enforces Explicit Snapshot Clipping Parameters) ─── */
  /**
   * Runs `render` against the live canvas with the viewport locked to the
   * artboard, selection cleared and (optionally) the background removed, then
   * restores the editor view exactly as it was.
   */
  const withExportFrame = useCallback(<T,>(transparent: boolean, render: (c: Canvas) => T): T | null => {
    const c = canvasRef.current; if (!c) return null;

    const activeObj = c.getActiveObject();
    const savedVpTransform = c.viewportTransform;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const savedBackground = (c as any).backgroundColor;
    const savedBackgroundImage = getBackgroundImage(c);

    // Clear selection UI artifacts from the export render
    c.discardActiveObject();

    // Lock workspace viewport rendering origin directly to physical vector artboard boundaries
    c.setViewportTransform([1, 0, 0, 1, 0, 0]);
    c.setDimensions({ width: designWidth.current, height: designHeight.current });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (transparent) (c as any).backgroundColor = '';
    // A transparent export drops the artboard image too.
    if (transparent && savedBackgroundImage) (c as unknown as { backgroundImage?: undefined }).backgroundImage = undefined;
    // Flush object/image caches before export. This is important for
    // WebView and Electron, where a queued render can otherwise lag one
    // opacity-slider frame behind the exported bitmap.
    c.renderAll();

    try {
      return render(c);
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (transparent) (c as any).backgroundColor = savedBackground;
      if (transparent && savedBackgroundImage) {
        (c as unknown as { backgroundImage?: FabricObject }).backgroundImage = savedBackgroundImage;
      }
      // Seamlessly restore view matrix to UI working states
      if (savedVpTransform) c.setViewportTransform(savedVpTransform);
      if (activeObj) c.setActiveObject(activeObj);
      fitToContainer();
    }
  }, [fitToContainer]);

  const exportCanvas = useCallback((
    format: 'png' | 'jpeg' | 'webp',
    quality: number,
    multiplier: number,
    options?: { transparent?: boolean },
  ): string => {
    // Only alpha-capable formats can keep a transparent background.
    const transparent = Boolean(options?.transparent) && format !== 'jpeg';
    return withExportFrame(transparent, (c) => c.toDataURL({
      format,
      quality,
      multiplier,
      left: 0,
      top: 0,
      width: designWidth.current,
      height: designHeight.current,
    })) ?? '';
  }, [withExportFrame]);

  /**
   * Blob-based raster export for saving / sharing. Unlike `exportCanvas` it never builds a
   * base64 data URL (huge strings fail silently on mobile WebViews) and it steps the scale
   * down when the device cannot allocate a canvas that large, so the export still succeeds.
   * Rendering is identical to `exportCanvas`: same export frame, same artboard clip.
   */
  const exportCanvasBlob = useCallback(async (
    format: 'png' | 'jpeg' | 'webp',
    quality: number,
    multiplier: number,
    options?: { transparent?: boolean },
  ): Promise<{ blob: Blob; multiplier: number; requested: number }> => {
    const transparent = Boolean(options?.transparent) && format !== 'jpeg';
    const mime = format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : 'image/webp';
    const w = designWidth.current;
    const h = designHeight.current;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isMobile = isIOS || /Android/i.test(ua);
    // iOS Safari silently produces blank / null canvases above 16.7 MP; Android WebViews are memory-bound.
    const areaLimit = isIOS ? 16_777_216 : isMobile ? 67_108_864 : 268_435_456;
    const safeScale = Math.floor(Math.sqrt(areaLimit / Math.max(1, w * h)) * 20) / 20;

    // Requested scale first (desktop), then progressively smaller scales that are safe on this device.
    const attempts: number[] = [];
    const push = (m: number) => {
      if (m > 0 && m <= multiplier && !attempts.some((a) => Math.abs(a - m) < 0.01)) attempts.push(m);
    };
    if (!isMobile || multiplier <= safeScale) push(multiplier);
    push(safeScale);
    push(2);
    push(1.5);
    push(1);
    if (attempts.length === 0) attempts.push(1);

    let lastReason = 'The design could not be rendered';
    for (const m of attempts) {
      let el: HTMLCanvasElement | null = null;
      try {
        el = withExportFrame(transparent, (c) => c.toCanvasElement(m, { left: 0, top: 0, width: w, height: h })) ?? null;
      } catch (error) {
        lastReason = error instanceof Error ? error.message : lastReason;
      }
      if (!el || el.width === 0 || el.height === 0) {
        lastReason = 'The device could not allocate a canvas this large';
        continue;
      }
      const target = el;
      const blob = await new Promise<Blob | null>((resolve) => {
        try { target.toBlob(resolve, mime, quality); } catch { resolve(null); }
      });
      // Release the backing store right away; mobile browsers cap total canvas memory.
      target.width = 1;
      target.height = 1;
      if (blob && blob.size > 0) return { blob, multiplier: m, requested: multiplier };
      lastReason = 'The browser could not encode the image at this size';
    }
    throw new Error(`${lastReason}. Try a smaller scale.`);
  }, [withExportFrame]);

  /** Clean vector export of the whole artboard (no raster flattening of paths/shapes). */
  const exportSVG = useCallback((options?: { transparent?: boolean }): string => {
    const width = designWidth.current;
    const height = designHeight.current;
    return withExportFrame(Boolean(options?.transparent), (c) => c.toSVG({
      width: `${width}px`,
      height: `${height}px`,
      viewBox: { x: 0, y: 0, width, height },
      suppressPreamble: false,
    })) ?? '';
  }, [withExportFrame]);

  /* ─── Project persistence ─── */
  const getJSON = useCallback((): object => {
    const c = canvasRef.current; if (!c) return {};
    // Fabric 7's toJSON() ignores custom property arguments. Use toObject()
    // so saved projects retain the same editor state as undo snapshots.
    return (c as any).toObject(EXTRA_PROPS);
  }, []);

  const loadFromJSON = useCallback(async (json: object) => {
    const c = canvasRef.current; if (!c) return;
    // Guard against object:added/modified handlers pushing spurious undo entries
    // while Fabric atomically prepares and swaps in the restored object graph.
    if (undoDebounceRef.current) {
      clearTimeout(undoDebounceRef.current);
      undoDebounceRef.current = null;
    }
    const previousRenderOnAddRemove = c.renderOnAddRemove;
    isHistoryProcessingRef.current = true;
    c.renderOnAddRemove = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (c as any).loadFromJSON(json);
      refitBackgroundImage();
      undoStack.current = [];
      redoStack.current = [];
      historyAssetRefToSourceRef.current.clear();
      historyAssetSourceToRefRef.current.clear();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lastCommittedSnapshotRef.current = getHistorySnapshot();
      options.onUndoRedoChange(false, false);
      setHistoryVersion((v) => v + 1);
    } finally {
      c.renderOnAddRemove = previousRenderOnAddRemove;
      if (previousRenderOnAddRemove) c.requestRenderAll();
      isHistoryProcessingRef.current = false;
    }
    syncObjects();
  }, [getHistorySnapshot, options, refitBackgroundImage, syncObjects]);

  /* ─── Canvas / layer ops ─── */
  const setCanvasSize = useCallback((width: number, height: number) => {
    designWidth.current = width; designHeight.current = height; fitToContainer();
    refitBackgroundImage();
  }, [fitToContainer, refitBackgroundImage]);

  const cloneObjectWithEditorState = useCallback(async (source: FabricObject): Promise<FabricObject> => {
    const cloned = await source.clone(EXTRA_PROPS);
    const customStateProps = [
      '_layerTag',
      '_origFill',
      '_innerShadow',
      '_dropShadowOff',
      '_contactShadow',
      '_castShadow',
      '_textureKey',
      '_texture',
      '_depth3d',
      'cornerRadii',
      '_glow',
      'characterSpans',
      'wordSpacing',
      'typographyNeon',
      'typographyTransform',
      'typographyOriginalText',
      '_textCurve',
      '_textEffect',
      '_gradientConfig',
      '_perspective',
      'animation',
      'cornerRadius',
      'innerShadow',
      'effect3D',
      'customProperties',
    ];
    // Fabric's whitelist handles serialization/deserialization. This second
    // pass protects plain custom metadata from being shared or omitted by a
    // custom object implementation.
    customStateProps.forEach((key) => {
      const sourceValue = (source as any)[key];
      if (sourceValue !== undefined) {
        (cloned as any)[key] = clonePlainCustomValue(sourceValue);
      }
    });
    if (cloned.type === 'image') {
      // Fabric deserializes filters, but applying them again ensures the
      // duplicate's cache reflects the copied filter list immediately.
      (cloned as FabricImage & { applyFilters?: () => void }).applyFilters?.();
    }
    cloned.setCoords();
    return cloned;
  }, []);

  const exportLayer = useCallback(async (source: FabricObject, format: LayerExportFormat): Promise<string> => {
    if (typeof document === 'undefined') throw new Error('Layer export is only available in a browser canvas environment.');

    const cloned = await cloneObjectWithEditorState(source);
    const worldTransform = source.calcTransformMatrix();
    // A child inside a Fabric group stores local coordinates. Apply its full
    // canvas-space transform to the clone so the isolated export looks exactly
    // like the layer did in the design.
    (cloned as FabricObject & { group?: Group }).group = undefined;
    util.applyTransformToObject(cloned, worldTransform);
    cloned.set('visible', true);
    cloned.setCoords();

    // A perspective-warped layer is exported with its warped footprint.
    install3DRenderHooks([cloned]);
    const warpQuad = getPerspectiveDisplayQuad(cloned);
    const bounds = warpQuad
      ? (() => {
        const xs = warpQuad.map((p) => p.x);
        const ys = warpQuad.map((p) => p.y);
        const left = Math.min(...xs);
        const top = Math.min(...ys);
        return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
      })()
      : cloned.getBoundingRect();
    const shadow = cloned.shadow;
    const shadowPadding = shadow
      ? Math.ceil(Math.max(0, shadow.blur * 2 + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY)))
      : 0;
    const depth3d = (cloned as FabricObject & { _depth3d?: { enabled?: boolean; steps?: number } })._depth3d;
    const extrusionPadding = depth3d?.enabled ? Math.ceil(Math.max(1, depth3d.steps ?? 1) * 3 + 4) : 0;
    const padding = Math.max(2, shadowPadding, extrusionPadding);
    const width = Math.max(1, Math.ceil(bounds.width + padding * 2));
    const height = Math.max(1, Math.ceil(bounds.height + padding * 2));
    const center = cloned.getCenterPoint();
    cloned.setPositionByOrigin(
      new Point(center.x - bounds.left + padding, center.y - bounds.top + padding),
      'center',
      'center',
    );
    cloned.setCoords();

    const element = document.createElement('canvas');
    let exportCanvas: StaticCanvas | null = null;
    try {
      exportCanvas = new StaticCanvas(element, {
        width,
        height,
        backgroundColor: 'rgba(0,0,0,0)',
        enableRetinaScaling: false,
        renderOnAddRemove: false,
      });
      // The clone lives on a StaticCanvas, which has no before:render hook, so
      // install the texture / inner-shadow / 3D render hooks explicitly.
      install3DRenderHooks([cloned]);
      exportCanvas.add(cloned);
      exportCanvas.renderAll();

      // 1× is the editor's standard pixel density; no CSS zoom or device-pixel
      // scaling is applied to the downloadable artwork.
      return format === 'png'
        ? exportCanvas.toDataURL({ format: 'png', multiplier: 1, left: 0, top: 0, width, height })
        : exportCanvas.toSVG({ suppressPreamble: false });
    } finally {
      if (exportCanvas) await exportCanvas.dispose();
    }
  }, [cloneObjectWithEditorState]);

  const deleteSelected = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const editedVector = vectorEditObjRef.current;
    const selected = c.getActiveObjects();
    // While nodes are being edited nothing is "active" in Fabric; Delete then
    // targets the path being edited (its handles are cleared by object:removed).
    if (selected.length === 0 && editedVector) selected.push(editedVector);
    if (selected.length === 0) return;
    selected.forEach((o) => c.remove(o));
    c.discardActiveObject(); c.renderAll();
    setSelectedObject(null);
    options.onSelectionChange([]);
    pushUndo();
    syncObjects();
  }, [options, pushUndo, syncObjects]);

  const duplicateSelected = useCallback((offset = 20) => {
    const c = canvasRef.current; if (!c) return;
    const selected = c.getActiveObjects();
    if (selected.length === 0) return;
    Promise.all(selected.map((source) => cloneObjectWithEditorState(source))).then((clones) => {
      clones.forEach((cloned, index) => {
        const source = selected[index];
        cloned.set({ left: (cloned.left || 0) + offset, top: (cloned.top || 0) + offset });
        (cloned as FabricObject & { _name: string })._name = `${(source as FabricObject & { _name?: string })._name || 'Object'} copy`;
        (cloned as FabricObject & { _uid: string })._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        c.add(cloned);
      });
      c.discardActiveObject();
      if (clones.length === 1) {
        c.setActiveObject(clones[0]);
      } else {
        c.setActiveObject(new ActiveSelection(clones, { canvas: c }));
      }
      c.renderAll();
      pushUndo();
      syncObjects();
    });
  }, [cloneObjectWithEditorState, pushUndo, syncObjects]);

  /* ─── Copy / Paste (internal canvas clipboard) ─── */
  const clipboardRef = useRef<FabricObject[]>([]);

  /** Consecutive pastes of the same clipboard; drives the stepped offset. */
  const pasteCountRef = useRef(0);
  const PASTE_STEP = 24;

  const copySelected = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const selected = c.getActiveObjects();
    if (selected.length === 0) return;
    Promise.all(selected.map(async (source) => {
      const cloned = await cloneObjectWithEditorState(source);
      // Objects inside an ActiveSelection report group-relative left/top.
      // Bake the selection transform in so every clipboard entry is stored in
      // artboard (scene) coordinates and pastes next to the original.
      const parent = source.group;
      if (parent) {
        util.addTransformToObject(cloned, parent.calcTransformMatrix());
      }
      cloned.setCoords();
      return cloned;
    })).then((clones) => {
      clipboardRef.current = clones;
      pasteCountRef.current = 0;
    });
  }, [cloneObjectWithEditorState]);

  /** Pick a left/top delta for one axis: step towards the free side of the
   * artboard, cycling so repeated pastes never pile up or leave the artboard. */
  const pickPasteDelta = (count: number, step: number, current: number, min: number, max: number) => {
    if (max < min) return min - current; // larger than the artboard: pin to origin edge
    const posRoom = Math.floor((max - current) / step);
    const negRoom = Math.floor((current - min) / step);
    let delta = 0;
    if (posRoom >= 1) delta = (((count - 1) % posRoom) + 1) * step;
    else if (negRoom >= 1) delta = -(((count - 1) % negRoom) + 1) * step;
    return Math.min(max, Math.max(min, current + delta)) - current;
  };

  /** offset: step in px between consecutive pastes; 0 = paste in place. Any
   * non-numeric argument (e.g. a click event from a toolbar button) falls back
   * to the default step. */
  const pasteSelected = useCallback((offset?: unknown) => {
    const c = canvasRef.current; if (!c) return;
    const sources = clipboardRef.current;
    if (sources.length === 0) return;
    const step = typeof offset === 'number' && Number.isFinite(offset) ? Math.max(0, offset) : PASTE_STEP;
    const inPlace = step === 0;
    const count = inPlace ? 0 : pasteCountRef.current + 1;
    if (!inPlace) pasteCountRef.current = count;
    Promise.all(sources.map((source) => cloneObjectWithEditorState(source))).then((clones) => {
      clones.forEach((cloned) => cloned.setCoords());

      if (!inPlace) {
        // Combined artboard-space bounding box of everything being pasted.
        const rects = clones.map((o) => o.getBoundingRect());
        const minX = Math.min(...rects.map((r) => r.left));
        const minY = Math.min(...rects.map((r) => r.top));
        const maxX = Math.max(...rects.map((r) => r.left + r.width));
        const maxY = Math.max(...rects.map((r) => r.top + r.height));
        const boxW = maxX - minX;
        const boxH = maxY - minY;
        const dx = pickPasteDelta(count, step, minX, 0, designWidth.current - boxW);
        const dy = pickPasteDelta(count, step, minY, 0, designHeight.current - boxH);
        clones.forEach((cloned) => {
          cloned.set({ left: (cloned.left || 0) + dx, top: (cloned.top || 0) + dy });
          cloned.setCoords();
        });
      }

      clones.forEach((cloned, index) => {
        const source = sources[index];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (cloned as any)._uid = `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (cloned as any)._name = `${(source as any)._name || 'Object'} copy`;
        c.add(cloned);
      });
      c.discardActiveObject();
      if (clones.length === 1) {
        c.setActiveObject(clones[0]);
      } else {
        c.setActiveObject(new ActiveSelection(clones, { canvas: c }));
      }
      c.renderAll();
      pushUndo(); syncObjects();
    });
  }, [cloneObjectWithEditorState, pushUndo, syncObjects]);

  const selectAll = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const selectable = c.getObjects().filter((obj) => obj.selectable !== false);
    if (selectable.length === 0) return;
    c.discardActiveObject();
    c.setActiveObject(selectable.length === 1
      ? selectable[0]
      : new ActiveSelection(selectable, { canvas: c }));
    c.requestRenderAll();
  }, []);

  const clearSelection = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    if (vectorEditActiveRef.current) exitVectorEditRef.current({ restoreSelection: false });
    c.discardActiveObject();
    c.requestRenderAll();
    setSelectedObject(null);
    options.onSelectionChange([]);
  }, [options]);

  type StyleClipboard = {
    fill?: unknown;
    stroke?: unknown;
    strokeWidth?: number;
    opacity?: number;
    shadow?: unknown;
    innerShadow?: unknown;
    contactShadow?: unknown;
    castShadow?: unknown;
    glow?: unknown;
    texture?: unknown;
  };
  const styleClipboardRef = useRef<StyleClipboard | null>(null);

  const copyStyle = useCallback(() => {
    const active = canvasRef.current?.getActiveObject();
    if (!active) return;
    styleClipboardRef.current = {
      fill: clonePlainCustomValue(active.fill),
      stroke: clonePlainCustomValue(active.stroke),
      strokeWidth: active.strokeWidth,
      opacity: active.opacity,
      shadow: clonePlainCustomValue(active.shadow),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      innerShadow: clonePlainCustomValue((active as any)._innerShadow),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      contactShadow: clonePlainCustomValue((active as any)._contactShadow),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      castShadow: clonePlainCustomValue((active as any)._castShadow),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      glow: clonePlainCustomValue((active as any)._glow),
      texture: clonePlainCustomValue((active as any)._texture),
    };
  }, []);

  const pasteStyle = useCallback(() => {
    const c = canvasRef.current;
    const style = styleClipboardRef.current;
    if (!c || !style) return;
    c.getActiveObjects().forEach((obj) => {
      obj.set({
        fill: clonePlainCustomValue(style.fill) as any,
        stroke: clonePlainCustomValue(style.stroke) as any,
        strokeWidth: style.strokeWidth,
        opacity: style.opacity,
        shadow: clonePlainCustomValue(style.shadow) as any,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any)._innerShadow = clonePlainCustomValue(style.innerShadow);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any)._contactShadow = clonePlainCustomValue(style.contactShadow);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any)._castShadow = clonePlainCustomValue(style.castShadow);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (obj as any)._glow = clonePlainCustomValue(style.glow);
      (obj as any)._texture = clonePlainCustomValue(style.texture);
      obj.dirty = true;
      obj.setCoords();
    });
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const hasClipboard = useCallback(() => clipboardRef.current.length > 0, []);
  const hasStyleClipboard = useCallback(() => styleClipboardRef.current !== null, []);

  const resetRotation = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const selected = c.getActiveObjects();
    if (!selected.length) return;
    selected.forEach((obj) => { obj.set('angle', 0); obj.setCoords(); });
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const resetScale = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const selected = c.getActiveObjects();
    if (!selected.length) return;
    selected.forEach((obj) => {
      obj.set({ scaleX: 1, scaleY: 1 });
      obj.setCoords();
    });
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const bringForward = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).bringObjectForward(obj); c.renderAll(); pushUndo(); syncObjects();
  }, [pushUndo, syncObjects]);

  const sendBackward = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).sendObjectBackwards(obj); c.renderAll(); pushUndo(); syncObjects();
  }, [pushUndo, syncObjects]);

  const bringToFront = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).bringObjectToFront(obj); c.renderAll(); pushUndo(); syncObjects();
  }, [pushUndo, syncObjects]);

  const sendToBack = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (c as any).sendObjectToBack(obj); c.renderAll(); pushUndo(); syncObjects();
  }, [pushUndo, syncObjects]);

  const toggleVisibility = useCallback((obj: FabricObject) => {
    obj.set('visible', !obj.visible); canvasRef.current?.renderAll(); syncObjects();
  }, [syncObjects]);

  const renameObject = useCallback((obj: FabricObject, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    (obj as FabricObject & { _name: string; _isCustomName: boolean })._name = trimmed;
    (obj as FabricObject & { _isCustomName: boolean })._isCustomName = true;
    canvasRef.current?.renderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const setLayerTag = useCallback((obj: FabricObject, tag: LayerTag | undefined) => {
    (obj as FabricObject & { _layerTag?: LayerTag })._layerTag = tag;
    canvasRef.current?.renderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const restoreSoloVisibility = useCallback(() => {
    const c = canvasRef.current;
    const saved = soloVisibilityRef.current;
    if (!c || !saved) return;
    saved.forEach((visible, obj) => obj.set('visible', visible));
    soloVisibilityRef.current = null;
    soloObjectIdRef.current = null;
    setSoloObjectId(null);
  }, []);

  const toggleSolo = useCallback((obj: FabricObject) => {
    const c = canvasRef.current;
    if (!c) return;
    const id = objId(obj);
    if (soloObjectIdRef.current === id) {
      restoreSoloVisibility();
      c.renderAll();
      syncObjects();
      return;
    }
    if (soloVisibilityRef.current) restoreSoloVisibility();

    const allObjects: FabricObject[] = [];
    const collect = (items: FabricObject[]) => items.forEach((item) => {
      allObjects.push(item);
      const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
      if (children) collect(children);
    });
    collect(c.getObjects());
    soloVisibilityRef.current = new Map(allObjects.map((item) => [item, item.visible !== false]));

    allObjects.forEach((item) => item.set('visible', false));
    let current: FabricObject | undefined = obj;
    while (current) {
      current.set('visible', true);
      current = (current as FabricObject & { group?: FabricObject }).group;
    }
    if (obj.type === 'group') {
      const showDescendants = (item: FabricObject) => {
        const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.() ?? [];
        children.forEach((child) => {
          child.set('visible', true);
          showDescendants(child);
        });
      };
      showDescendants(obj);
    }
    soloObjectIdRef.current = id;
    setSoloObjectId(id);
    c.renderAll();
    syncObjects();
  }, [restoreSoloVisibility, syncObjects]);

  const toggleLock = useCallback((obj: FabricObject) => {
    const c = canvasRef.current;
    if (!c) return;
    const activeObjects = c.getActiveObjects();
    const targets = c.getActiveObject() === obj && activeObjects.length > 1
      ? activeObjects
      : [obj];
    const allLocked = targets.every((target) => target.selectable === false);
    const nextSelectable = allLocked;
    targets.forEach((target) => target.set({ selectable: nextSelectable, evented: nextSelectable }));
    if (!nextSelectable) c.discardActiveObject();
    c.renderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const setLayerLockMode = useCallback((obj: FabricObject, mode: LayerLockMode) => {
    const c = canvasRef.current;
    if (!c) return;

    if (mode === 'full') {
      obj.set({ selectable: false, evented: false });
      if (c.getActiveObject() === obj || c.getActiveObjects().includes(obj)) {
        c.discardActiveObject();
        setSelectedObject(null);
        options.onSelectionChange([]);
      }
    } else {
      const movementLocked = mode === 'movement';
      obj.set({
        selectable: true,
        evented: true,
        lockMovementX: movementLocked,
        lockMovementY: movementLocked,
        lockRotation: movementLocked,
        lockScaling: movementLocked,
        lockScalingX: movementLocked,
        lockScalingY: movementLocked,
      });
    }

    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [options, pushUndo, syncObjects]);

  const setLayerBlendMode = useCallback((obj: FabricObject, mode: LayerBlendMode) => {
    const c = canvasRef.current;
    if (!c) return;
    obj.set('globalCompositeOperation', mode);

    let parent = (obj as FabricObject & { group?: FabricObject }).group;
    while (parent) {
      const group = parent as FabricObject & { setDirty?: (dirty?: boolean) => void; group?: FabricObject };
      group.dirty = true;
      group.setDirty?.(true);
      parent = group.group;
    }

    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  const deleteObject = useCallback((obj: FabricObject) => {
    const c = canvasRef.current; if (!c) return;
    if (c.getActiveObject() === obj || c.getActiveObjects().includes(obj)) {
      c.discardActiveObject();
      setSelectedObject(null);
      options.onSelectionChange([]);
    }
    c.remove(obj); c.renderAll(); syncObjects();
  }, [options, syncObjects]);

  const getObjectById = useCallback((id: string): FabricObject | null => {
    const c = canvasRef.current; if (!c) return null;
    const find = (items: FabricObject[]): FabricObject | null => {
      for (const item of items) {
        if (objId(item) === id) return item;
        const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
        if (children) {
          const found = find(children);
          if (found) return found;
        }
      }
      return null;
    };
    return find(c.getObjects());
  }, []);

  const setLayersVisibility = useCallback((ids: string[], visible: boolean) => {
    const c = canvasRef.current;
    if (!c) return;
    const targets = [...new Set(ids)]
      .map((id) => getObjectById(id))
      .filter((obj): obj is FabricObject => Boolean(obj));
    if (targets.length === 0) return;

    targets.forEach((obj) => obj.set('visible', visible));
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [getObjectById, pushUndo, syncObjects]);

  const setLayersLockMode = useCallback((ids: string[], mode: LayerLockMode) => {
    const c = canvasRef.current;
    if (!c) return;
    const targets = [...new Set(ids)]
      .map((id) => getObjectById(id))
      .filter((obj): obj is FabricObject => Boolean(obj));
    if (targets.length === 0) return;

    targets.forEach((obj) => {
      if (mode === 'full') {
        obj.set({ selectable: false, evented: false });
      } else {
        const movementLocked = mode === 'movement';
        obj.set({
          selectable: true,
          evented: true,
          lockMovementX: movementLocked,
          lockMovementY: movementLocked,
          lockRotation: movementLocked,
          lockScaling: movementLocked,
          lockScalingX: movementLocked,
          lockScalingY: movementLocked,
        });
      }
    });

    if (mode === 'full' && targets.some((obj) => c.getActiveObjects().includes(obj))) {
      c.discardActiveObject();
      setSelectedObject(null);
      options.onSelectionChange([]);
    }
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [getObjectById, options, pushUndo, syncObjects]);

  const deleteObjectsByIds = useCallback((ids: string[]) => {
    const c = canvasRef.current;
    if (!c) return;
    const targets = [...new Set(ids)]
      .map((id) => getObjectById(id))
      .filter((obj): obj is FabricObject => Boolean(obj));
    if (targets.length === 0) return;

    const targetSet = new Set(targets);
    const topmostTargets = targets.filter((obj) => {
      let parent = (obj as FabricObject & { group?: FabricObject }).group;
      while (parent) {
        if (targetSet.has(parent)) return false;
        parent = (parent as FabricObject & { group?: FabricObject }).group;
      }
      return true;
    });

    c.discardActiveObject();
    topmostTargets.forEach((obj) => {
      const parent = (obj as FabricObject & { group?: Group }).group;
      if (parent) {
        parent.remove(obj);
        parent.dirty = true;
        (parent as Group & { setDirty?: (dirty?: boolean) => void }).setDirty?.(true);
      } else {
        c.remove(obj);
      }
    });
    setSelectedObject(null);
    options.onSelectionChange([]);
    c.requestRenderAll();
    pushUndo();
    syncObjects();
  }, [getObjectById, options, pushUndo, syncObjects]);

  const applyLayerOpacityToIds = useCallback((ids: string[], fraction: number) => {
    const c = canvasRef.current;
    if (!c) return;
    const targets = [...new Set(ids)]
      .map((id) => getObjectById(id))
      .filter((obj): obj is FabricObject => Boolean(obj));
    if (targets.length === 0) return;
    const alpha = Math.max(0, Math.min(1, fraction));
    const applyStrokeOpacityToTree = (target: FabricObject) => {
      if (typeof target.stroke === 'string' && target.stroke) {
        target.set('stroke', withAlpha(target.stroke, alpha));
        invalidateFabricObject(target);
      }
      const children = (target as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.() ?? [];
      children.forEach(applyStrokeOpacityToTree);
    };
    targets.forEach(applyStrokeOpacityToTree);

    // Keep shape/text fill alpha independent from stroke alpha; images still
    // use Fabric object opacity through the existing fill-opacity handler.
    applyFillOpacityToTargets(targets, alpha);
    syncObjects();
  }, [applyFillOpacityToTargets, getObjectById, syncObjects]);

  const selectObjectById = useCallback((id: string) => {
    const c = canvasRef.current; if (!c) return;
    const find = (items: FabricObject[]): FabricObject | null => {
      for (const item of items) {
        if (objId(item) === id) return item;
        const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
        if (children) {
          const found = find(children);
          if (found) return found;
        }
      }
      return null;
    };
    const obj = find(c.getObjects());
    if (obj) { c.setActiveObject(obj); c.renderAll(); }
  }, []);

  const selectObjectsByIds = useCallback((ids: string[]) => {
    const c = canvasRef.current; if (!c) return;
    const allObjects: FabricObject[] = [];
    const collect = (items: FabricObject[]) => items.forEach((item) => {
      allObjects.push(item);
      const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
      if (children) collect(children);
    });
    collect(c.getObjects());
    const selected = ids
      .map((id) => allObjects.find((obj) => objId(obj) === id))
      .filter((obj): obj is FabricObject => Boolean(obj));
    c.discardActiveObject();
    if (selected.length === 1) {
      c.setActiveObject(selected[0]);
    } else if (selected.length > 1) {
      c.setActiveObject(new ActiveSelection(selected, { canvas: c }));
    }
    c.requestRenderAll();
  }, []);

  /** Select > Inverse Selection: every unlocked, visible layer that is not currently selected. */
  const selectInverse = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const selected = new Set<FabricObject>(c.getActiveObjects());
    selectObjectsByIds(c.getObjects().filter((o) => isPickableLayer(o) && !selected.has(o)).map(objId));
  }, [selectObjectsByIds]);

  /** Select > Select Same Type: every unlocked, visible layer sharing a type with the selection. */
  const selectSameType = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const active = c.getActiveObjects();
    if (active.length === 0) return;
    const kinds = new Set(active.map(layerKind));
    selectObjectsByIds(c.getObjects().filter((o) => isPickableLayer(o) && kinds.has(layerKind(o))).map(objId));
  }, [selectObjectsByIds]);

  /** Tab / Shift+Tab: walk the Layers panel order (top to bottom), wrapping around. */
  const cycleLayerSelection = useCallback((direction: 1 | -1) => {
    const c = canvasRef.current; if (!c) return;
    const layers = [...c.getObjects()].reverse().filter(isPickableLayer);
    if (layers.length === 0) return;
    const positions = c.getActiveObjects().map((o) => layers.indexOf(o)).filter((i) => i >= 0);
    let next: number;
    if (positions.length === 0) next = direction === 1 ? 0 : layers.length - 1;
    else {
      const base = direction === 1 ? Math.max(...positions) : Math.min(...positions);
      next = (base + direction + layers.length) % layers.length;
    }
    selectObjectsByIds([objId(layers[next])]);
  }, [selectObjectsByIds]);
  const selectNextLayer = useCallback(() => cycleLayerSelection(1), [cycleLayerSelection]);
  const selectPreviousLayer = useCallback(() => cycleLayerSelection(-1), [cycleLayerSelection]);

  /** View > Zoom to Selection: fit and center the selected layer(s) with padding. */
  const zoomToSelection = useCallback(() => {
    const c = canvasRef.current;
    const ct = containerEl.current;
    const active = c?.getActiveObject();
    if (!c || !ct || !active) return;
    const rect = active.getBoundingRect();
    if (![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)) return;
    const pad = 64;
    const vw = ct.clientWidth;
    const vh = ct.clientHeight;
    const fit = Math.min(
      Math.max(vw - pad * 2, 1) / Math.max(rect.width, 1),
      Math.max(vh - pad * 2, 1) / Math.max(rect.height, 1),
    );
    applyZoom(Math.min(fit, 4));
    const z = c.getZoom();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    ct.scrollLeft = cx * z + getPanMargin(ct.clientWidth, designWidth.current * z) - ct.clientWidth / 2;
    ct.scrollTop = cy * z + getPanMargin(ct.clientHeight, designHeight.current * z) - ct.clientHeight / 2;
  }, [applyZoom, containerEl]);

  const groupSelected = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const selected = c.getActiveObjects();
    if (selected.length < 2) return;

    // Keep the original Fabric children: flattening them to one path here would
    // discard per-object paints, shadows, 3D depth, and other editor effects.
    c.discardActiveObject();
    const parent = (selected[0] as FabricObject & { group?: Group }).group ?? null;
    if (selected.some((obj) => ((obj as FabricObject & { group?: Group }).group ?? null) !== parent)) {
      c.setActiveObject(new ActiveSelection(selected, { canvas: c }));
      c.requestRenderAll();
      return;
    }

    const collection = parent ?? c;
    const originalOrder = parent ? parent.getObjects() : c.getObjects();
    const selectedSet = new Set(selected);
    const topmostSelectedIndex = Math.max(...selected.map((obj) => originalOrder.indexOf(obj)));
    if (topmostSelectedIndex < 0) {
      c.setActiveObject(new ActiveSelection(selected, { canvas: c }));
      c.requestRenderAll();
      return;
    }
    const groupIndex = originalOrder
      .slice(0, topmostSelectedIndex + 1)
      .filter((obj) => !selectedSet.has(obj))
      .length;
    if (parent) parent.remove(...selected);
    else c.remove(...selected);
    const group = new Group(selected);
    if (parent) {
      parent.insertAt(Math.min(groupIndex, parent.size()), group);
      parent.dirty = true;
      (parent as Group & { setDirty?: (dirty?: boolean) => void }).setDirty?.(true);
    } else {
      c.insertAt(Math.min(groupIndex, c.size()), group);
    }
    tagObj(group, 'group');
    c.setActiveObject(group);
    c.requestRenderAll();
    options.onSelectionChange([objId(group)]);
    setSelectedObject(group);
    pushUndo();
    syncObjects();
  }, [options, pushUndo, syncObjects]);

  const ungroupSelected = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const active = c.getActiveObject();
    if (!active || active.type !== 'group') return;

    // Fabric 7 removed Group.toActiveSelection(). Remove the children from
    // the group first so their canvas-space transforms are restored, then
    // reinsert them and recreate the visible multi-selection.
    const group = active as unknown as Group;
    const children = group.getObjects().slice();
    if (children.length === 0) return;
    group.remove(...children);
    c.remove(active);
    c.add(...children);
    const selection = new ActiveSelection(children, { canvas: c });
    c.setActiveObject(selection);
    c.requestRenderAll();
    const ids = selection.getObjects().map(objId);
    options.onSelectionChange(ids);
    setSelectedObject(selection);
    pushUndo();
    syncObjects();
  }, [options, pushUndo, syncObjects]);

  const reorderLayerTree = useCallback((tree: LayerOrderNode[]) => {
    const c = canvasRef.current;
    if (!c || tree.length === 0) return;

    const byId = new Map<string, FabricObject>();
    const collect = (items: FabricObject[]) => items.forEach((item) => {
      byId.set(objId(item), item);
      const children = (item as FabricObject & { getObjects?: () => FabricObject[] }).getObjects?.();
      if (children) collect(children);
    });
    collect(c.getObjects());

    const reparent = (node: LayerOrderNode, parent: Group | null) => {
      const obj = byId.get(node.id);
      if (!obj) return;
      const currentParent = obj.group instanceof Group ? obj.group : null;
      if (currentParent !== parent) {
        if (currentParent) {
          currentParent.remove(obj);
        } else {
          c.remove(obj);
        }
        if (parent) {
          parent.add(obj);
        } else {
          c.add(obj);
        }
      }
      const nextParent = obj instanceof Group ? obj : null;
      node.children.forEach((child) => reparent(child, nextParent));
    };

    tree.forEach((node) => reparent(node, null));

    const reorderCollection = (
      collection: {
        moveObjectTo?: (obj: FabricObject, index: number) => void;
        moveTo?: (obj: FabricObject, index: number) => void;
      },
      nodes: LayerOrderNode[],
    ) => {
      const move = collection.moveObjectTo ?? collection.moveTo;
      if (typeof move !== 'function') return;
      nodes.slice().reverse().forEach((node, index) => {
        const obj = byId.get(node.id);
        if (obj) move.call(collection, obj, index);
      });
    };
    reorderCollection(c, tree);
    const reorderChildren = (node: LayerOrderNode) => {
      const obj = byId.get(node.id);
      if (obj?.type === 'group') {
        reorderCollection(obj as Group, node.children);
      }
      node.children.forEach(reorderChildren);
    };
    tree.forEach(reorderChildren);

    c.requestRenderAll();
    c.renderAll();
    pushUndo();
    syncObjects();
  }, [pushUndo, syncObjects]);

  /* ─── Mockup frames ─── */
  const addMockupFrame = useCallback((id: MockupId) => {
    const c = canvasRef.current; if (!c) return;
    const def = getMockupDef(id);
    const group = buildMockupFrame(id);
    if (!def || !group) return;
    const { cx, cy } = getCenter();
    const k = Math.min(
      (designWidth.current * 0.62) / def.width,
      (designHeight.current * 0.62) / def.height,
      2.5,
    );
    group.scale(k);
    group.setCoords();
    centerObjectAt(group, cx, cy);
    tagObj(group, 'group');
    const meta = group as FabricObject & { _name: string; _isCustomName: boolean };
    meta._name = def.name;
    meta._isCustomName = true;
    c.add(group); c.setActiveObject(group); c.renderAll();
  }, [getCenter]);

  const getMockupInfo = useCallback(() => getMockupState(canvasRef.current?.getActiveObject()), []);

  const placeMockupImageFromFile = useCallback(async (file: File, target?: FabricObject): Promise<boolean> => {
    const c = canvasRef.current; if (!c) return false;
    const frame = target ?? c.getActiveObject();
    if (!isMockupFrame(frame)) return false;
    const element = await loadLocalImage(file);
    if (!c.getObjects().includes(frame)) return false;
    const ok = setMockupImage(frame, element, file.name);
    if (!ok) return false;
    c.requestRenderAll();
    syncObjects();
    scheduleHistoryCommit();
    return true;
  }, [scheduleHistoryCommit, syncObjects]);

  /** `commit: false` while a slider is dragging; commit once on release. */
  const updateMockupImageLayout = useCallback((patch: MockupLayoutPatch, commit = true) => {
    const c = canvasRef.current; if (!c) return;
    const frame = c.getActiveObject();
    if (!isMockupFrame(frame) || !updateMockupImage(frame, patch)) return;
    c.requestRenderAll();
    if (commit) { syncObjects(); scheduleHistoryCommit(); }
  }, [scheduleHistoryCommit, syncObjects]);

  const clearMockupFrameImage = useCallback(() => {
    const c = canvasRef.current; if (!c) return;
    const frame = c.getActiveObject();
    if (!isMockupFrame(frame) || !clearMockupImage(frame)) return;
    c.requestRenderAll();
    syncObjects();
    scheduleHistoryCommit();
  }, [scheduleHistoryCommit, syncObjects]);

  const getCanvas = () => canvasRef.current;

  return {
    getCanvas, objects, selectedObject, zoom, penPoints,
    dragInfo, smartGuides, isBrushActive, eyedropperActive,
    showTransformHud, hideTransformHud,
    // Shapes
    addRect, addCircle, addTriangle, addLine, addText, addImageFromFile,
    addStar, addHexagon, addPentagon, addHeart, addRightTriangle, addArrow,
    // Vector paths
    addBezierCurve, addSplinePath,
    // Pen tool
    activatePenTool, activateBezierPen, activateSplinePen, cancelPenTool, closePenPath,
    // Freehand / Arc
    activateDrawTool, drawTool, drawPreview, drawCommitCount,
    brushSettings, updateBrushSettings,
    // Brush engine
    activateBrush, deactivateBrush,
    // Eyedropper
    activateEyedropper, deactivateEyedropper, sampleEyedropperAt, finishEyedropper,
    // Undo/redo/export
    pushUndoNow, commitChange,
    undo, redo, exportCanvas, exportCanvasBlob, exportSVG, getJSON, loadFromJSON,
    // Offline GIF / video export (Animation Phase 2): same artboard-locked frame as the static exports.
    runExportSession: withExportFrame,
    // Per-document history transfer (document tabs)
    captureHistory, restoreHistory,
    // History timeline
    historyVersion, getHistoryTimeline, jumpToHistory,
    // Canvas ops
    setCanvasSize, setCanvasBackground, setCanvasBackgroundImage, getPaintedBackground, setGridOptions,
    // Pan + Zoom
    setPanMode, setZoomLevel, zoomIn, zoomOut, zoomBy, resetZoom, centerCanvas, zoomToSelection,
    // Selection mode (single / multi)
    setSelectionMode,
    // Mask (clipPath)
    applyMaskFromSelection, releaseMask,
    // Object ops
    deleteSelected, duplicateSelected, copySelected, pasteSelected, selectAll, clearSelection,
    selectInverse, selectSameType, selectNextLayer, selectPreviousLayer,
    copyStyle, pasteStyle, resetRotation, resetScale, hasClipboard, hasStyleClipboard,
    bringForward, sendBackward, bringToFront, sendToBack,
    toggleVisibility, toggleLock, setLayerLockMode, setLayersVisibility, setLayersLockMode,
    setLayerBlendMode, renameObject, setLayerTag, toggleSolo, soloObjectId,
    exportLayer,
    deleteObject, deleteObjectsByIds, getObjectById, selectObjectById, selectObjectsByIds,
    applyLayerOpacityToIds,
    groupSelected, ungroupSelected,
    moveObjectToIndex, reorderObjects, reorderLayerTree,
    // Image transforms
    flipHorizontal, flipVertical, rotate90,
    // Alignment
    alignObjects, distributeObjects,
    // Effects
    applyInnerShadow, applyTexture, getObjectTexture, setObjectTexture, getTextureTileWidth, apply3DDepth, applyGlow,
    applyGradientFill, fillShapeWithImage, cropImage, applyCircularCrop, addRasterLayer, applyImageFilters,
    // Decoupled fill / stroke opacity
    applyFillOpacity, applyObjectOpacity, getFillOpacity, applyStrokeOpacity, getStrokeOpacity,
    // Pen bezier live handle (for SVG overlay in Canvas.tsx)
    penLiveHandle,
    // Vector anchor editor
    vectorAnchors, isVectorEditActive,
    activateVectorEdit, deactivateVectorEdit, getVectorEditObject,
    vectorAnchorDragStart, vectorAnchorDragMove, vectorAnchorDragEnd,
    // Vector node editor panel
    selectedVectorAnchorIdx, setSelectedVectorAnchorIdx,
    addVectorNodeAfter, deleteSelectedVectorNode, nudgeSelectedVectorNode,
    reverseVectorDirection, splitVectorAtSelectedNode, vectorSplitKind,
    vectorMirroredNodes, setSelectedVectorNodeMirrored, setSelectedVectorNodePosition, setSelectedVectorNodeCurveType,
    selectedVectorNodeSmooth, setSelectedVectorNodeSmoothness, commitSelectedVectorNodeSmoothness,
    // Mockup frames
    addMockupFrame, getMockupInfo, placeMockupImageFromFile, updateMockupImageLayout, clearMockupFrameImage,
    // Util
    syncObjects, fitToContainer,
  };
}

export type CanvasController = ReturnType<typeof useFabricCanvas>;