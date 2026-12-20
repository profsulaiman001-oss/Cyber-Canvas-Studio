/**
 * Live preview engine for layer motion presets (Animation Phase 1).
 *
 * Playback is strictly non-destructive. A `requestAnimationFrame` loop only
 * asks Fabric to repaint; the temporary position / scale / rotation / opacity
 * offsets are applied inside Fabric's `before:render` hook and put back in
 * `after:render`, within the same synchronous paint. Outside of that window
 * every layer is at its exact saved resting state, so auto-save, undo history,
 * thumbnails and PNG / PDF exports can never capture an animated frame (the
 * hooks also ignore any render that is not the visible canvas).
 */
import { Point, type Canvas, type FabricObject } from 'fabric';
import {
  entranceEnd,
  evaluateAnimation,
  hasActiveAnimation,
  isNeutral,
  PAGE_DURATION_MAX,
  readLayerAnimation,
  type EvalContext,
} from '@/lib/animation';

export interface AnimationDesignSize {
  width: number;
  height: number;
}

export interface AnimationPlayerOptions {
  getCanvas: () => Canvas | null;
  getDesignSize: () => AnimationDesignSize;
}

interface RestState {
  obj: FabricObject;
  left: number;
  top: number;
  angle: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
}

type Listener = () => void;

/** Layers that are editor helpers, never part of the design. */
export function isAnimatableLayer(obj: FabricObject | null | undefined): obj is FabricObject {
  if (!obj) return false;
  const o = obj as FabricObject & { _isPenAux?: boolean; _isAuxLayer?: boolean };
  return !o._isPenAux && !o._isAuxLayer;
}

/** Fabric keeps this flag `protected`; the preview only toggles it for the length of a playback. */
interface ControlsFlag { skipControlsDrawing: boolean }
const controlsFlag = (canvas: Canvas) => canvas as unknown as ControlsFlag;

export class AnimationPlayer {
  private readonly options: AnimationPlayerOptions;
  private canvas: Canvas | null = null;
  private playing = false;
  private raf = 0;
  private startedAt = 0;
  private length = 0;
  private pageDuration = 3;
  /** `null` = every layer on the page; otherwise only these layers animate. */
  private scope: FabricObject[] | null = null;
  private applied: RestState[] = [];
  private savedSkipControls = false;
  private readonly listeners = new Set<Listener>();

  constructor(options: AnimationPlayerOptions) {
    this.options = options;
  }

  /* ── external store (useSyncExternalStore) ── */
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getPlaying = (): boolean => this.playing;

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  /* ── canvas hooks ── */
  private ensureAttached(): Canvas | null {
    const canvas = this.options.getCanvas();
    if (canvas === this.canvas) return canvas;
    this.detach();
    if (!canvas) return null;
    canvas.on('before:render', this.onBeforeRender);
    canvas.on('after:render', this.onAfterRender);
    canvas.on('mouse:down', this.onPointerInteraction);
    this.canvas = canvas;
    return canvas;
  }

  private detach() {
    const canvas = this.canvas;
    if (!canvas) return;
    this.restoreApplied();
    canvas.off('before:render', this.onBeforeRender);
    canvas.off('after:render', this.onAfterRender);
    canvas.off('mouse:down', this.onPointerInteraction);
    this.canvas = null;
  }

  private readonly onPointerInteraction = () => {
    if (this.playing) this.stop();
  };

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') this.stop();
  };

  private readonly onBeforeRender = (event: { ctx: CanvasRenderingContext2D }) => {
    // Leftovers from a render that threw before `after:render` are put back first.
    this.restoreApplied();
    const canvas = this.canvas;
    if (!this.playing || !canvas || event.ctx !== canvas.getContext()) return;

    const size = this.options.getDesignSize();
    const ctx: EvalContext = { width: size.width, height: size.height, pageDuration: this.pageDuration };
    const t = Math.min(this.length, (performance.now() - this.startedAt) / 1000);

    for (const obj of this.currentLayers(canvas)) {
      if (obj.visible === false || obj.group) continue;
      const anim = readLayerAnimation(obj);
      if (!hasActiveAnimation(anim)) continue;
      const offsets = evaluateAnimation(anim, t, ctx);
      if (isNeutral(offsets)) continue;

      this.applied.push({
        obj,
        left: obj.left,
        top: obj.top,
        angle: obj.angle,
        scaleX: obj.scaleX,
        scaleY: obj.scaleY,
        opacity: obj.opacity,
      });
      const center = obj.getCenterPoint();
      obj.scaleX *= offsets.scale;
      obj.scaleY *= offsets.scale;
      obj.angle += offsets.rotation;
      obj.opacity *= offsets.opacity;
      // Scale / rotate around the layer's own centre, then move by the offset.
      obj.setPositionByOrigin(new Point(center.x + offsets.x, center.y + offsets.y), 'center', 'center');
    }
  };

  private readonly onAfterRender = () => {
    this.restoreApplied();
  };

  private restoreApplied() {
    if (this.applied.length === 0) return;
    for (const rest of this.applied) {
      const { obj } = rest;
      obj.left = rest.left;
      obj.top = rest.top;
      obj.angle = rest.angle;
      obj.scaleX = rest.scaleX;
      obj.scaleY = rest.scaleY;
      obj.opacity = rest.opacity;
    }
    this.applied = [];
  }

  private currentLayers(canvas: Canvas): FabricObject[] {
    const all = canvas.getObjects().filter(isAnimatableLayer);
    if (!this.scope) return all;
    const wanted = new Set(this.scope);
    return all.filter((obj) => wanted.has(obj));
  }

  /* ── transport ── */
  /**
   * Play the open page. Pass `layers` to preview only those layers (everything
   * else stays at rest). Runs for the page duration, longer if an entrance
   * would otherwise be cut off, then restores every layer and stops.
   */
  play(layers: FabricObject[] | null, pageDuration: number): boolean {
    const canvas = this.ensureAttached();
    if (!canvas) return false;
    if (this.playing) this.stop();

    const scope = layers ? layers.filter(isAnimatableLayer) : null;
    const candidates = (scope ?? canvas.getObjects().filter(isAnimatableLayer));
    if (!candidates.some((obj) => hasActiveAnimation(readLayerAnimation(obj)))) return false;

    // Layers inside a multi-selection use the selection's coordinate space; drop
    // the selection so each one animates in plain page space.
    const active = canvas.getActiveObject();
    if (active && active.type === 'activeselection') canvas.discardActiveObject();

    let length = pageDuration;
    for (const obj of candidates) {
      const anim = readLayerAnimation(obj);
      if (anim.in && anim.in.preset !== 'none') length = Math.max(length, entranceEnd(anim));
    }

    this.scope = scope;
    this.pageDuration = pageDuration;
    this.length = Math.min(PAGE_DURATION_MAX, length);
    this.startedAt = performance.now();
    this.playing = true;
    // Selection handles belong to the resting geometry, so hide them while moving.
    this.savedSkipControls = controlsFlag(canvas).skipControlsDrawing;
    controlsFlag(canvas).skipControlsDrawing = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.raf = requestAnimationFrame(this.tick);
    this.notify();
    return true;
  }

  private readonly tick = () => {
    if (!this.playing) return;
    if ((performance.now() - this.startedAt) / 1000 >= this.length) {
      this.stop();
      return;
    }
    this.canvas?.requestRenderAll();
    this.raf = requestAnimationFrame(this.tick);
  };

  stop() {
    const wasPlaying = this.playing;
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.restoreApplied();
    const canvas = this.canvas;
    if (canvas) {
      if (wasPlaying) controlsFlag(canvas).skipControlsDrawing = this.savedSkipControls;
      canvas.requestRenderAll();
    }
    this.scope = null;
    if (wasPlaying) this.notify();
  }

  dispose() {
    this.stop();
    this.detach();
  }
}
