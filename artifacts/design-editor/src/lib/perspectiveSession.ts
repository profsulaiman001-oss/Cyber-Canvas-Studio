import { FabricImage, type Canvas, type FabricObject } from 'fabric';
import {
  CORNER_LABELS,
  EDGE_ORDER,
  ZERO_ADJUST,
  applyAdjust,
  cloneQuad,
  dragCorner,
  dragEdge,
  drawProjectiveMesh,
  edgeMidpoint,
  isValidQuad,
  meshDivisions,
  projectedGridLines,
  quadBounds,
  rectToQuad,
  type EdgeId,
  type PerspectiveAdjust,
  type PerspectiveMode,
  type Pt,
  type Quad,
} from '@/lib/perspectiveMath';

/**
 * Interactive 4-corner Perspective / Distort session for one Fabric object.
 *
 * How it stays non-destructive and offline:
 *  1. On start the object is rasterised once at high resolution (its original
 *     vectors / pixels are untouched and stay on the canvas).
 *  2. While editing, the object's own `render` is swapped for a projective mesh
 *     warp of that raster, so the live preview is drawn by Fabric itself - at
 *     the object's real z-order, zoom and device pixel ratio, and exports stay
 *     WYSIWYG. Its `toObject` is wrapped so history snapshots, autosave and
 *     JSON export keep serialising the untouched original.
 *  3. The cyan cage is a throw-away SVG layer inside the canvas wrapper. It is
 *     not a Fabric object, so nothing can be left behind on the canvas.
 *  4. Apply bakes the warp into a new image at full resolution, swaps it in at
 *     the same layer index and commits exactly one undo step. Cancel / destroy
 *     restore the original object and remove every overlay node.
 */

const ACCENT = '#00F5FF';
const SURFACE = '#0d1117';
// Kept deliberately modest: a 12 MP snapshot plus preview copies can exhaust a phone
// WebView's canvas memory (context loss = black, frozen canvas).
const MAX_RASTER_SIDE = 3072;
const MAX_RASTER_PIXELS = 6_000_000;
const PREVIEW_LO = 640;
const PREVIEW_HI = 1536;
const COORD_LIMIT = 10_000;
const SVG_NS = 'http://www.w3.org/2000/svg';

export type PerspectiveEndReason = 'applied' | 'cancelled' | 'lost' | 'error';

export interface PerspectiveUiState {
  mode: PerspectiveMode;
  adjust: PerspectiveAdjust;
  gridOn: boolean;
  gridDivisions: number;
  dirty: boolean;
  busy: boolean;
  /** Non-fatal problem to show in the panel (e.g. Apply failed). */
  error: string | null;
  /** Pixel size of the high-resolution snapshot (for the panel readout). */
  sourceSize: { width: number; height: number };
}

export interface PerspectiveSessionDeps {
  /** Fired after every state change so the React panel can re-render. */
  onChange: (state: PerspectiveUiState) => void;
  /** Fired exactly once when the session is over (after all cleanup). */
  onEnd: (reason: PerspectiveEndReason) => void;
  /** Pushes one history snapshot and refreshes the layer list. */
  commit: () => void;
}

type AnyObj = FabricObject & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const LOCK_KEYS = ['lockMovementX', 'lockMovementY', 'lockRotation', 'lockScalingX', 'lockScalingY'] as const;
const GEOMETRY_KEYS = ['left', 'top', 'scaleX', 'scaleY', 'angle', 'skewX', 'skewY', 'flipX', 'flipY', 'width', 'height'] as const;

/** Objects the tool can warp: a single, top-level, visible object. */
export function isPerspectiveEligible(obj: FabricObject | null | undefined): obj is FabricObject {
  if (!obj) return false;
  const o = obj as AnyObj;
  if (o.type === 'activeselection' || o.type === 'activeSelection') return false;
  if (o.group && o.group.type !== undefined && o.group.type !== 'activeselection') return false;
  if (o.visible === false) return false;
  if (o._isPenAux || o._isAuxLayer) return false;
  return true;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

/** Downscales `src` so its longest side is at most `maxSide` (returns `src` when already small). */
function fitCanvas(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) return src;
  const k = maxSide / longest;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(src.width * k));
  out.height = Math.max(1, Math.round(src.height * k));
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Two half-steps keep fine detail better than one huge jump.
    if (k < 0.5) {
      const mid = document.createElement('canvas');
      mid.width = Math.max(1, Math.round(src.width * Math.sqrt(k)));
      mid.height = Math.max(1, Math.round(src.height * Math.sqrt(k)));
      const mctx = mid.getContext('2d');
      if (mctx) {
        mctx.imageSmoothingEnabled = true;
        mctx.imageSmoothingQuality = 'high';
        mctx.drawImage(src, 0, 0, mid.width, mid.height);
        ctx.drawImage(mid, 0, 0, out.width, out.height);
        mid.width = 0;
        return out;
      }
    }
    ctx.drawImage(src, 0, 0, out.width, out.height);
  }
  return out;
}

function releaseCanvas(c: HTMLCanvasElement | null) {
  if (c) {
    c.width = 0;
    c.height = 0;
  }
}

interface DragState {
  kind: 'corner' | 'edge';
  index: number;
  edge?: EdgeId;
  pointerId: number;
  startDesign: Pt;
  baseQuad: Quad;
}

export class PerspectiveSession {
  readonly target: FabricObject;

  private readonly canvas: Canvas;
  private readonly deps: PerspectiveSessionDeps;
  private alive = true;
  private applying = false;
  private busy = false;
  private failing = false;
  private lastError: string | null = null;

  private mode: PerspectiveMode = 'free';
  private adjust: PerspectiveAdjust = { ...ZERO_ADJUST };
  private gridOn = false;
  private gridDivisions = 4;

  private readonly initialQuad: Quad;
  private quad: Quad;
  private baseQuad: Quad;

  /** High-res snapshot used by Apply. */
  private source: HTMLCanvasElement;
  private previewLo: HTMLCanvasElement;
  private previewHi: HTMLCanvasElement;
  /** Raster pixels per design unit of `source`. */
  private readonly density: number;

  // Saved original state, restored on cancel.
  private readonly saved: {
    hasControls: boolean;
    hasBorders: boolean;
    locks: Record<(typeof LOCK_KEYS)[number], unknown>;
    geometry: Record<(typeof GEOMETRY_KEYS)[number], unknown>;
    hadOwnRender: boolean;
    hadOwnToObject: boolean;
    opacity: number;
    blend: string | undefined;
  };
  private readonly origRender: (ctx: CanvasRenderingContext2D) => void;
  private readonly origToObject: (...args: unknown[]) => Record<string, unknown>;

  // Live-preview bookkeeping
  private live = false;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private cache: HTMLCanvasElement | null = null;
  private cacheKey = '';

  // Overlay DOM
  private host: HTMLElement;
  private layer: HTMLDivElement;
  private svg: SVGSVGElement;
  private polygon: SVGPolygonElement;
  private gridGroup: SVGGElement;
  private cornerEls: SVGGElement[] = [];
  private edgeEls: SVGGElement[] = [];
  private layoutSig = '';
  private drag: DragState | null = null;
  private readonly coarse: boolean;
  private readonly cleanups: Array<() => void> = [];

  private constructor(
    canvas: Canvas,
    target: FabricObject,
    deps: PerspectiveSessionDeps,
    source: HTMLCanvasElement,
    quad: Quad,
    density: number,
  ) {
    this.canvas = canvas;
    this.target = target;
    this.deps = deps;
    this.source = source;
    this.density = density;
    this.initialQuad = cloneQuad(quad);
    this.quad = cloneQuad(quad);
    this.baseQuad = cloneQuad(quad);
    this.previewHi = fitCanvas(source, PREVIEW_HI);
    this.previewLo = fitCanvas(this.previewHi, PREVIEW_LO);
    this.coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

    const t = target as AnyObj;
    this.saved = {
      hasControls: t.hasControls !== false,
      hasBorders: t.hasBorders !== false,
      locks: Object.fromEntries(LOCK_KEYS.map((k) => [k, t[k]])) as Record<(typeof LOCK_KEYS)[number], unknown>,
      geometry: Object.fromEntries(GEOMETRY_KEYS.map((k) => [k, t[k]])) as Record<(typeof GEOMETRY_KEYS)[number], unknown>,
      hadOwnRender: Object.prototype.hasOwnProperty.call(t, 'render'),
      hadOwnToObject: Object.prototype.hasOwnProperty.call(t, 'toObject'),
      opacity: typeof t.opacity === 'number' ? t.opacity : 1,
      blend: t.globalCompositeOperation,
    };
    this.origRender = t.render;
    this.origToObject = t.toObject;

    // DOM host: the Fabric wrapper (`.canvas-container`) so the cage lines up
    // with the canvas exactly and scrolls / zooms with it.
    const upper = (canvas as unknown as { upperCanvasEl: HTMLCanvasElement }).upperCanvasEl;
    this.host = (upper.parentElement as HTMLElement) ?? upper;
    this.layer = document.createElement('div');
    this.layer.setAttribute('data-perspective-overlay', 'true');
    Object.assign(this.layer.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '8',
      overflow: 'visible',
    } as Partial<CSSStyleDeclaration>);
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('data-testid', 'perspective-cage');
    Object.assign(this.svg.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      overflow: 'visible',
      pointerEvents: 'none',
      touchAction: 'none',
    } as Partial<CSSStyleDeclaration>);
    this.polygon = document.createElementNS(SVG_NS, 'polygon');
    this.gridGroup = document.createElementNS(SVG_NS, 'g');
  }

  /** Starts a session, or returns null when the object cannot be rasterised. */
  static start(canvas: Canvas, target: FabricObject, deps: PerspectiveSessionDeps): PerspectiveSession | null {
    if (!isPerspectiveEligible(target)) return null;
    const t = target as AnyObj;

    const bounds = target.getBoundingRect();
    const bw = Math.max(1, bounds.width);
    const bh = Math.max(1, bounds.height);

    // Pick raster density: native resolution for images, 2x minimum for
    // vectors / text, always within canvas size limits.
    let mult = 2;
    if (t.type === 'image') {
      const sx = Math.abs(t.scaleX ?? 1) || 1;
      const sy = Math.abs(t.scaleY ?? 1) || 1;
      mult = 1 / Math.min(sx, sy);
    }
    mult = clamp(mult, 2, 8);
    mult = Math.min(mult, MAX_RASTER_SIDE / Math.max(bw, bh), Math.sqrt(MAX_RASTER_PIXELS / (bw * bh)));
    mult = Math.max(0.1, mult);

    // Snapshot with neutral opacity / blend / shadow so they are carried over
    // as live layer properties instead of being baked into the pixels.
    const prevOpacity = t.opacity;
    const prevBlend = t.globalCompositeOperation;
    let raster: HTMLCanvasElement | null = null;
    try {
      t.opacity = 1;
      t.globalCompositeOperation = 'source-over';
      raster = (t as FabricObject).toCanvasElement({
        multiplier: mult,
        enableRetinaScaling: false,
        withoutShadow: true,
      }) as HTMLCanvasElement;
    } catch {
      raster = null;
    } finally {
      t.opacity = prevOpacity;
      t.globalCompositeOperation = prevBlend;
    }
    if (!raster || raster.width < 2 || raster.height < 2) return null;

    // Fabric centres the object in its raster, so the raster covers
    // [centre - size/2, centre + size/2] in design units.
    const centre = target.getCenterPoint();
    const wUnits = raster.width / mult;
    const hUnits = raster.height / mult;
    const quad = rectToQuad(centre.x - wUnits / 2, centre.y - hUnits / 2, wUnits, hUnits);

    const session = new PerspectiveSession(canvas, target, deps, raster, quad, mult);
    try {
      session.install();
    } catch (error) {
      // Never leave the render hook / overlay behind when setup fails half-way.
      console.error('[perspective] install failed', error);
      session.alive = false;
      try { session.uninstall(true); } catch { /* best effort */ }
      throw error;
    }
    return session;
  }

  /* ───────────────────────────── lifecycle ───────────────────────────── */

  private install() {
    const t = this.target as AnyObj;

    // Lock the original so it cannot be dragged / resized underneath the cage,
    // and hide Fabric's own selection chrome.
    t.hasControls = false;
    t.hasBorders = false;
    for (const k of LOCK_KEYS) t[k] = true;

    // Serialisation (history, autosave, JSON export) must keep seeing the
    // untouched original, including its real lock flags.
    const savedLocks = this.saved.locks;
    t.toObject = (...args: unknown[]) => {
      const out = this.origToObject.apply(t, args) as Record<string, unknown>;
      for (const k of LOCK_KEYS) {
        if (k in out) out[k] = savedLocks[k];
      }
      return out;
    };

    // Live preview: Fabric calls render() for every object on every frame.
    t.render = (ctx: CanvasRenderingContext2D) => this.renderPreview(ctx);

    this.buildOverlay();
    this.attachCanvasListeners();
    this.syncLayout(true);
    this.canvas.requestRenderAll();
    this.emit();
  }

  /** Removes every temporary hook / node. Idempotent. */
  private uninstall(restoreOriginal: boolean) {
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    this.cleanups.splice(0).forEach((fn) => {
      try { fn(); } catch { /* listener already gone */ }
    });
    this.layer.remove();
    this.cornerEls = [];
    this.edgeEls = [];

    const t = this.target as AnyObj;
    if (!this.saved.hadOwnRender) delete t.render; else t.render = this.origRender;
    if (!this.saved.hadOwnToObject) delete t.toObject; else t.toObject = this.origToObject;
    if (restoreOriginal) {
      t.hasControls = this.saved.hasControls;
      t.hasBorders = this.saved.hasBorders;
      for (const k of LOCK_KEYS) t[k] = this.saved.locks[k];
    }

    releaseCanvas(this.cache);
    this.cache = null;
    if (this.previewLo !== this.previewHi) releaseCanvas(this.previewLo);
    if (this.previewHi !== this.source) releaseCanvas(this.previewHi);
    releaseCanvas(this.source);
  }

  /** Discards the edit and puts the original object back exactly as it was. */
  cancel(reason: PerspectiveEndReason = 'cancelled') {
    if (!this.alive) return;
    this.alive = false;
    const t = this.target as AnyObj;
    const onCanvas = this.canvas.getObjects().includes(this.target);
    this.uninstall(true);

    // A keyboard nudge etc. may have moved the hidden-from-history original.
    let moved = false;
    if (onCanvas) {
      for (const k of GEOMETRY_KEYS) {
        if (t[k] !== this.saved.geometry[k]) {
          moved = true;
          t[k] = this.saved.geometry[k];
        }
      }
      if (moved) t.setCoords?.();
      t.dirty = true;
      this.canvas.requestRenderAll();
      if (moved) this.deps.commit();
    }
    this.deps.onEnd(reason);
  }

  /** Tear-down used by React cleanup. Same as cancel. */
  destroy() {
    this.cancel('cancelled');
  }

  private attachCanvasListeners() {
    const canvas = this.canvas as unknown as {
      on: (name: string, fn: (e: unknown) => void) => void;
      off: (name: string, fn: (e: unknown) => void) => void;
    };
    // Re-sync the cage after every render (zoom, resize, pan, fit-to-screen).
    const onAfterRender = () => this.syncLayout(false);
    // The original vanished (delete, undo, tab switch, project load): end quietly.
    const onRemoved = (e: unknown) => {
      const removed = (e as { target?: FabricObject }).target;
      if (!this.alive || this.applying || removed !== this.target) return;
      this.alive = false;
      this.uninstall(false);
      this.deps.onEnd('lost');
    };
    // A tap that just misses a handle would otherwise clear the selection and
    // silently throw the edit away: keep the object selected while editing.
    const onCleared = () => {
      if (!this.alive || this.applying || this.busy) return;
      if (!this.canvas.getObjects().includes(this.target)) return;
      if (this.canvas.getActiveObject() === this.target) return;
      try {
        this.canvas.setActiveObject(this.target);
        this.canvas.requestRenderAll();
      } catch { /* selection restore is best effort */ }
    };
    canvas.on('after:render', onAfterRender);
    canvas.on('object:removed', onRemoved);
    canvas.on('selection:cleared', onCleared);
    this.cleanups.push(() => canvas.off('selection:cleared', onCleared));
    this.cleanups.push(() => canvas.off('after:render', onAfterRender));
    this.cleanups.push(() => canvas.off('object:removed', onRemoved));
  }

  /* ───────────────────────────── public API ───────────────────────────── */

  getState(): PerspectiveUiState {
    return {
      mode: this.mode,
      adjust: { ...this.adjust },
      gridOn: this.gridOn,
      gridDivisions: this.gridDivisions,
      dirty: this.isDirty(),
      busy: this.busy,
      error: this.lastError,
      sourceSize: { width: this.source.width, height: this.source.height },
    };
  }

  setMode(mode: PerspectiveMode) {
    if (!this.alive || this.mode === mode) return;
    this.mode = mode;
    this.refreshCursors();
    this.emit();
  }

  /** Live slider update. Call `settle()` on release for the full-quality preview. */
  setAdjust(patch: Partial<PerspectiveAdjust>) {
    if (!this.alive || this.busy) return;
    const next = { ...this.adjust, ...patch };
    const candidate = applyAdjust(this.baseQuad, next);
    if (!isValidQuad(candidate)) return;
    this.adjust = next;
    this.quad = candidate;
    this.markLive();
    this.refresh();
  }

  setGrid(on: boolean) {
    if (!this.alive) return;
    this.gridOn = on;
    this.refresh();
  }

  setGridDivisions(n: number) {
    if (!this.alive) return;
    this.gridDivisions = clamp(Math.round(n), 2, 12);
    this.refresh();
  }

  /** Restores the original four corners and zeroes every slider. */
  reset() {
    if (!this.alive || this.busy) return;
    this.quad = cloneQuad(this.initialQuad);
    this.baseQuad = cloneQuad(this.initialQuad);
    this.adjust = { ...ZERO_ADJUST };
    this.markLive();
    this.refresh();
  }

  settle() {
    if (!this.alive) return;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.live) {
      this.live = false;
      this.canvas.requestRenderAll();
    }
  }

  /**
   * Bakes the warp into a new high-resolution image, swaps it in at the same
   * layer index and pushes one undo step. Resolves true on success.
   */
  async apply(): Promise<boolean> {
    if (!this.alive || this.busy || !this.isDirty()) return false;
    this.busy = true;
    this.emit();
    await nextFrame();
    if (!this.alive) return false;

    try {
      const quad = cloneQuad(this.quad);
      const b = quadBounds(quad);
      const pad = 2;

      // Output density: keep the source's pixel density, within canvas limits.
      let density = this.density;
      const maxByWidth = (MAX_RASTER_SIDE - pad * 2) / Math.max(b.width, 1);
      const maxByHeight = (MAX_RASTER_SIDE - pad * 2) / Math.max(b.height, 1);
      const maxByPixels = Math.sqrt(MAX_RASTER_PIXELS / Math.max(b.width * b.height, 1));
      density = Math.max(0.05, Math.min(density, maxByWidth, maxByHeight, maxByPixels));

      const outW = Math.max(2, Math.ceil(b.width * density) + pad * 2);
      const outH = Math.max(2, Math.ceil(b.height * density) + pad * 2);
      const out = document.createElement('canvas');
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('2D canvas unavailable');

      const quadPx = quad.map((p) => ({
        x: (p.x - b.left) * density + pad,
        y: (p.y - b.top) * density + pad,
      })) as Quad;
      const ok = drawProjectiveMesh(
        ctx,
        this.source,
        this.source.width,
        this.source.height,
        quadPx,
        meshDivisions(quadPx, 24, 48),
        0.6,
      );
      if (!ok) throw new Error('Degenerate corner layout');

      const dataUrl = out.toDataURL('image/png');
      releaseCanvas(out);
      const img = await FabricImage.fromURL(dataUrl);
      if (!this.alive) return false;

      const t = this.target as AnyObj;
      const s = this.saved;
      const asAny = img as AnyObj;
      img.set({
        left: b.left - pad / density,
        top: b.top - pad / density,
        originX: 'left',
        originY: 'top',
        scaleX: 1 / density,
        scaleY: 1 / density,
        angle: 0,
        opacity: s.opacity,
      });
      if (s.blend) asAny.globalCompositeOperation = s.blend;
      if (t.shadow) asAny.shadow = t.shadow;
      for (const k of LOCK_KEYS) {
        if (s.locks[k] !== undefined) asAny[k] = s.locks[k];
      }
      const customName = t._isCustomName === true && typeof t._name === 'string' && t._name.trim();
      asAny._name = customName ? t._name : `Perspective ${typeof t._name === 'string' && t._name ? t._name : 'Layer'}`;
      asAny._isCustomName = true;
      if (t._layerTag) asAny._layerTag = t._layerTag;
      img.setCoords();

      // Swap in place. `applying` stops the object:removed listener from
      // treating this as a lost target.
      this.applying = true;
      const index = this.canvas.getObjects().indexOf(this.target);
      this.alive = false;
      this.uninstall(true);
      this.canvas.remove(this.target);
      this.canvas.insertAt(index < 0 ? this.canvas.getObjects().length : index, img);
      this.canvas.setActiveObject(img);
      this.canvas.requestRenderAll();
      this.deps.commit();
      this.applying = false;
      this.deps.onEnd('applied');
      return true;
    } catch (error) {
      console.error('[perspective] apply failed', error);
      this.applying = false;
      if (this.alive) {
        this.busy = false;
        this.lastError = 'Apply failed. Try a smaller distortion or reduce the object size.';
        this.emit();
      }
      return false;
    }
  }

  /* ───────────────────────────── internals ───────────────────────────── */

  private isDirty() {
    return this.quad.some((p, i) => Math.abs(p.x - this.initialQuad[i].x) > 0.01 || Math.abs(p.y - this.initialQuad[i].y) > 0.01);
  }

  private emit() {
    if (!this.alive && !this.applying) return;
    this.deps.onChange(this.getState());
  }

  private markLive() {
    this.live = true;
    this.lastError = null;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      this.settle();
    }, 200);
  }

  /** Quad moved: repaint the canvas preview, the cage, and the panel. */
  private refresh() {
    this.canvas.requestRenderAll();
    this.updateOverlay();
    this.emit();
  }

  /** Design (artboard) -> CSS px inside the canvas wrapper. */
  private toScreen(p: Pt): Pt {
    const v = this.canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    return { x: p.x * v[0] + p.y * v[2] + v[4], y: p.x * v[1] + p.y * v[3] + v[5] };
  }

  /** Client pixels -> design units (handles CSS scaling of the wrapper). */
  private clientToDesign(clientX: number, clientY: number): Pt {
    const r = this.host.getBoundingClientRect();
    const cssW = this.canvas.getWidth() || r.width || 1;
    const cssH = this.canvas.getHeight() || r.height || 1;
    const cx = (clientX - r.left) * (cssW / (r.width || 1));
    const cy = (clientY - r.top) * (cssH / (r.height || 1));
    const [a, b, c, d, e, f] = this.canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const det = a * d - b * c || 1;
    return {
      x: (d * (cx - e) - c * (cy - f)) / det,
      y: (-b * (cx - e) + a * (cy - f)) / det,
    };
  }

  /* ───────────────────────── live preview (render hook) ───────────────────────── */

  private renderPreview(ctx: CanvasRenderingContext2D) {
    try {
      this.renderPreviewUnsafe(ctx);
    } catch (error) {
      // A throw inside Fabric's render loop would stop every later frame and
      // leave a dead canvas. Draw the untouched original and end the session.
      console.error('[perspective] preview render failed', error);
      try { this.origRender.call(this.target as AnyObj, ctx); } catch { /* ignore */ }
      if (!this.failing) {
        this.failing = true;
        setTimeout(() => this.cancel('error'), 0);
      }
    }
  }

  private renderPreviewUnsafe(ctx: CanvasRenderingContext2D) {
    const t = this.target as AnyObj;
    // Fabric temporarily re-parents an object to a scratch canvas when it
    // renders *itself* (layer thumbnails, per-layer export). Those must see the
    // real, unwarped object.
    if ((t.canvas as unknown) !== this.canvas) {
      this.origRender.call(t, ctx);
      return;
    }
    if (t.visible === false || !this.alive) return;

    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b) || 1;
    const quad = this.quad;
    const b = quadBounds(quad);

    ctx.save();
    try {
    ctx.globalAlpha *= this.saved.opacity;
    if (this.saved.blend && this.saved.blend !== 'source-over') {
      ctx.globalCompositeOperation = this.saved.blend as GlobalCompositeOperation;
    }

    const source = this.live ? this.previewLo : this.previewHi;
    const seam = 0.7 / scale;

    if (this.live) {
      const n = meshDivisions(quad, 8, 16);
      drawProjectiveMesh(ctx, source, source.width, source.height, quad, n, seam);
    } else {
      // Idle: cache the settled mesh so panning / unrelated redraws are one blit.
      const padPx = 2;
      const cw = Math.ceil(b.width * scale) + padPx * 2;
      const ch = Math.ceil(b.height * scale) + padPx * 2;
      const cacheable = cw <= MAX_RASTER_SIDE && ch <= MAX_RASTER_SIDE && cw * ch <= MAX_RASTER_PIXELS;
      if (!cacheable) {
        drawProjectiveMesh(ctx, source, source.width, source.height, quad, meshDivisions(quad, 16, 32), seam);
      } else {
        const key = [
          scale.toFixed(4),
          ...quad.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`),
        ].join('|');
        if (this.cacheKey !== key || !this.cache) {
          const cache = this.cache ?? document.createElement('canvas');
          cache.width = cw;
          cache.height = ch;
          const cctx = cache.getContext('2d');
          if (cctx) {
            cctx.clearRect(0, 0, cw, ch);
            cctx.setTransform(scale, 0, 0, scale, (-b.left) * scale + padPx, (-b.top) * scale + padPx);
            drawProjectiveMesh(cctx, source, source.width, source.height, quad, meshDivisions(quad, 16, 32), seam);
          }
          this.cache = cache;
          this.cacheKey = key;
        }
        ctx.drawImage(
          this.cache,
          b.left - padPx / scale,
          b.top - padPx / scale,
          this.cache.width / scale,
          this.cache.height / scale,
        );
      }
    }
    } finally {
      ctx.restore();
    }
  }

  /* ───────────────────────────── cage overlay ───────────────────────────── */

  private makeSvg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  private buildOverlay() {
    const hitR = this.coarse ? 26 : 15;
    const cornerHalf = this.coarse ? 9 : 7;
    const edgeR = this.coarse ? 6.5 : 5;

    this.polygon.setAttribute('fill', 'rgba(0,245,255,0.07)');
    this.polygon.setAttribute('stroke', ACCENT);
    this.polygon.setAttribute('stroke-width', '1.5');
    this.polygon.setAttribute('stroke-linejoin', 'round');
    this.polygon.style.filter = 'drop-shadow(0 0 4px rgba(0,245,255,0.55))';
    this.polygon.style.pointerEvents = 'none';
    this.gridGroup.style.pointerEvents = 'none';
    this.svg.append(this.polygon, this.gridGroup);

    const shortLabels = ['TL', 'TR', 'BR', 'BL'];

    // Edge handles first so corners always sit on top when they overlap.
    EDGE_ORDER.forEach((edge, i) => {
      const g = this.makeSvg('g', { 'data-testid': `perspective-edge-${edge}`, tabindex: 0, role: 'button', 'aria-label': `${edge} edge handle` });
      const hit = this.makeSvg('circle', { r: hitR - 4, fill: 'transparent' });
      const dot = this.makeSvg('circle', { r: edgeR, fill: ACCENT, 'fill-opacity': 0.9, stroke: SURFACE, 'stroke-width': 1.5 });
      hit.style.pointerEvents = 'all';
      dot.style.pointerEvents = 'none';
      g.append(hit, dot);
      this.styleHandle(g);
      this.bindHandle(g, { kind: 'edge', index: i, edge });
      this.edgeEls.push(g);
      this.svg.append(g);
    });

    CORNER_LABELS.forEach((name, i) => {
      const g = this.makeSvg('g', { 'data-testid': `perspective-corner-${i}`, tabindex: 0, role: 'button', 'aria-label': `${name} corner handle` });
      const title = this.makeSvg('title');
      title.textContent = name;
      const hit = this.makeSvg('circle', { r: hitR, fill: 'transparent' });
      const box = this.makeSvg('rect', {
        x: -cornerHalf, y: -cornerHalf, width: cornerHalf * 2, height: cornerHalf * 2,
        rx: 4, fill: SURFACE, stroke: ACCENT, 'stroke-width': 2,
      });
      const label = this.makeSvg('text', {
        'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 7.5,
        'font-weight': 700, 'font-family': 'system-ui, sans-serif', fill: ACCENT,
      });
      label.textContent = shortLabels[i];
      hit.style.pointerEvents = 'all';
      box.style.pointerEvents = 'none';
      label.style.pointerEvents = 'none';
      box.style.filter = 'drop-shadow(0 0 5px rgba(0,245,255,0.7))';
      g.append(title, hit, box, label);
      this.styleHandle(g);
      this.bindHandle(g, { kind: 'corner', index: i });
      this.cornerEls.push(g);
      this.svg.append(g);
    });

    this.layer.append(this.svg);
    this.host.append(this.layer);
    this.refreshCursors();
  }

  private styleHandle(g: SVGGElement) {
    g.style.touchAction = 'none';
    g.style.outline = 'none';
    g.style.cursor = 'grab';
  }

  private refreshCursors() {
    const cursor = this.mode === 'skew' ? 'ew-resize' : 'grab';
    this.cornerEls.forEach((g) => { g.style.cursor = cursor === 'ew-resize' ? 'move' : 'grab'; });
    this.edgeEls.forEach((g) => { g.style.cursor = 'move'; });
  }

  private bindHandle(g: SVGGElement, info: { kind: 'corner' | 'edge'; index: number; edge?: EdgeId }) {
    const stop = (e: Event) => { e.stopPropagation(); };

    const onDown = (e: PointerEvent) => {
      if (!this.alive || this.busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      e.stopPropagation();
      try { g.setPointerCapture(e.pointerId); } catch { /* capture is best effort */ }
      // Manual edits become the new base so the sliders act as deltas from here.
      this.baseQuad = cloneQuad(this.quad);
      this.adjust = { ...ZERO_ADJUST };
      this.drag = {
        ...info,
        pointerId: e.pointerId,
        startDesign: this.clientToDesign(e.clientX, e.clientY),
        baseQuad: cloneQuad(this.quad),
      };
      g.style.cursor = 'grabbing';
      this.markLive();
      this.emit();
    };

    const onMove = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.pointerId !== e.pointerId || !this.alive) return;
      e.preventDefault();
      const p = this.clientToDesign(e.clientX, e.clientY);
      const dx = p.x - d.startDesign.x;
      const dy = p.y - d.startDesign.y;
      const build = (k: number): Quad => {
        const q = d.kind === 'corner'
          ? dragCorner(d.baseQuad, d.index, dx * k, dy * k, this.mode)
          : dragEdge(d.baseQuad, d.edge as EdgeId, dx * k, dy * k, this.mode);
        for (const pt of q) {
          pt.x = clamp(pt.x, -COORD_LIMIT, COORD_LIMIT);
          pt.y = clamp(pt.y, -COORD_LIMIT, COORD_LIMIT);
        }
        return q;
      };
      let next = build(1);
      if (!isValidQuad(next)) {
        // Slide to the nearest valid shape instead of freezing at the last frame.
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          if (isValidQuad(build(mid))) lo = mid; else hi = mid;
        }
        next = build(lo);
        if (!isValidQuad(next)) return;
      }
      this.quad = next;
      this.baseQuad = cloneQuad(next);
      this.markLive();
      this.refresh();
    };

    const onUp = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.pointerId !== e.pointerId) return;
      this.drag = null;
      try { g.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      g.style.cursor = 'grab';
      this.settle();
      this.emit();
    };

    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 10 : 1;
      const dir: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
      };
      const delta = dir[e.key];
      if (!delta || !this.alive || this.busy) return;
      e.preventDefault();
      e.stopPropagation();
      const base = cloneQuad(this.quad);
      const next = info.kind === 'corner'
        ? dragCorner(base, info.index, delta[0], delta[1], this.mode)
        : dragEdge(base, info.edge as EdgeId, delta[0], delta[1], this.mode);
      if (!isValidQuad(next)) return;
      this.quad = next;
      this.baseQuad = cloneQuad(next);
      this.adjust = { ...ZERO_ADJUST };
      this.markLive();
      this.refresh();
      this.settle();
    };

    g.addEventListener('pointerdown', onDown);
    g.addEventListener('pointermove', onMove);
    g.addEventListener('pointerup', onUp);
    g.addEventListener('pointercancel', onUp);
    g.addEventListener('keydown', onKey);
    // Keep the workspace's own pan / pinch / marquee logic out of handle drags.
    g.addEventListener('mousedown', stop);
    g.addEventListener('touchstart', stop, { passive: true });
    g.addEventListener('click', stop);
    this.cleanups.push(() => {
      g.removeEventListener('pointerdown', onDown);
      g.removeEventListener('pointermove', onMove);
      g.removeEventListener('pointerup', onUp);
      g.removeEventListener('pointercancel', onUp);
      g.removeEventListener('keydown', onKey);
      g.removeEventListener('mousedown', stop);
      g.removeEventListener('touchstart', stop);
      g.removeEventListener('click', stop);
    });
  }

  /** Resizes the SVG to the canvas box when zoom / size / viewport changed. */
  private syncLayout(force: boolean) {
    if (!this.alive) return;
    const w = this.canvas.getWidth();
    const h = this.canvas.getHeight();
    const v = this.canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
    const sig = `${w}x${h}|${v.map((n) => n.toFixed(4)).join(',')}`;
    if (!force && sig === this.layoutSig) return;
    this.layoutSig = sig;
    this.svg.setAttribute('width', String(w));
    this.svg.setAttribute('height', String(h));
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.updateOverlay();
  }

  private updateOverlay() {
    if (!this.alive) return;
    const pts = this.quad.map((p) => this.toScreen(p));
    this.polygon.setAttribute('points', pts.map((p) => `${p.x},${p.y}`).join(' '));

    // Grid guide: projective subdivision lines, so they converge like the surface.
    const lines = this.gridOn ? projectedGridLines(this.quad, this.gridDivisions) : [];
    while (this.gridGroup.childElementCount > lines.length) this.gridGroup.lastElementChild?.remove();
    while (this.gridGroup.childElementCount < lines.length) {
      this.gridGroup.append(this.makeSvg('line', {
        stroke: ACCENT, 'stroke-opacity': 0.75, 'stroke-width': 1, 'stroke-dasharray': '4 3',
      }));
    }
    lines.forEach(([a, b], i) => {
      const el = this.gridGroup.children[i] as SVGLineElement;
      const sa = this.toScreen(a);
      const sb = this.toScreen(b);
      el.setAttribute('x1', String(sa.x));
      el.setAttribute('y1', String(sa.y));
      el.setAttribute('x2', String(sb.x));
      el.setAttribute('y2', String(sb.y));
    });

    this.cornerEls.forEach((g, i) => g.setAttribute('transform', `translate(${pts[i].x} ${pts[i].y})`));
    EDGE_ORDER.forEach((edge, i) => {
      const m = this.toScreen(edgeMidpoint(this.quad, edge));
      this.edgeEls[i]?.setAttribute('transform', `translate(${m.x} ${m.y})`);
    });
  }
}
