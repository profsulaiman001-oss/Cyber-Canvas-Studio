/**
 * Live preview engine for layer motion: Phase 1 presets and Phase 3 keyframes.
 *
 * Playback and timeline scrubbing are strictly non-destructive. A `requestAnimationFrame` loop only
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
  evaluateKeyframes,
  evaluateTextFx,
  hasActiveAnimation,
  isNeutral,
  isTextLayer,
  keyframeEnd,
  PAGE_DURATION_MAX,
  readLayerAnimation,
  type EvalContext,
  type LayerAnimation,
} from '@/lib/animation';
import { clearTextFxState, setTextFxState } from '@/lib/textFxRender';

export interface AnimationDesignSize {
  width: number;
  height: number;
}

export interface AnimationPlayerOptions {
  getCanvas: () => Canvas | null;
  getDesignSize: () => AnimationDesignSize;
  /** Page duration used while scrubbing (playback captures it when it starts). */
  getPageDuration?: () => number;
  /**
   * Audio track hooks (Animation Phase 4A). The player only tells the audio when
   * the transport moves; it never reads or changes the audio itself.
   */
  audio?: {
    /** True when a decoded audio track exists (the page can then play without any motion). */
    hasAudio: () => boolean;
    /** Playback starts, or jumps while playing, at this timeline position (seconds). */
    start: (timelineTime: number) => void;
    /** Playback stops / pauses. Must be safe to call at any time. */
    stop: () => void;
  };
}

export interface RestState {
  obj: FabricObject;
  left: number;
  top: number;
  angle: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  /** A text effect (Phase 5A) was attached for this frame and must be detached again. */
  textFx?: boolean;
}

type Listener = () => void;

/** A running hover / tap mini-preview (Phase 5A): a throw-away animation shown on the chosen layers. */
interface MiniRun {
  layers: FabricObject[];
  animation: LayerAnimation;
  startedAt: number;
  length: number;
  pageDuration: number;
}

/** Layers that are editor helpers, never part of the design. */
export function isAnimatableLayer(obj: FabricObject | null | undefined): obj is FabricObject {
  if (!obj) return false;
  const o = obj as FabricObject & { _isPenAux?: boolean; _isAuxLayer?: boolean };
  return !o._isPenAux && !o._isAuxLayer;
}

/**
 * The one place a motion frame is applied to layers. The live preview (below)
 * and the offline GIF / video export (lib/animationExport.ts) both call it, so
 * an exported frame is the same evaluation as the canvas preview at that time.
 *
 * Returns the resting state of every layer it moved. The caller MUST hand that
 * list to `restoreRestStates` (in a `finally`) before anything else can read the
 * layers, so resting coordinates are never left modified.
 */
export function applyAnimationAtTime(
  layers: FabricObject[],
  t: number,
  ctx: EvalContext,
  /** Where a layer's animation comes from; the hover / tap mini-preview substitutes a throw-away one. */
  getAnimation: (obj: FabricObject) => LayerAnimation | null = readLayerAnimation,
): RestState[] {
  const applied: RestState[] = [];
  for (const obj of layers) {
    if (obj.visible === false || obj.group) continue;
    const anim = getAnimation(obj);
    if (!anim || !hasActiveAnimation(anim)) continue;
    // Phase 3 keyframes give the layer's base pose at `t` (absolute values); the
    // Phase 1 In / Loop / Out presets then layer their offsets on top of it.
    const keyed = evaluateKeyframes(anim.keyframes, t);
    const offsets = evaluateAnimation(anim, t, ctx);
    // Phase 5A text entrances are drawn by the text renderer, not by offsets.
    const textFx = isTextLayer(obj) ? evaluateTextFx(anim, t) : null;
    if (!keyed && isNeutral(offsets) && !textFx) continue;

    applied.push({
      obj,
      left: obj.left,
      top: obj.top,
      angle: obj.angle,
      scaleX: obj.scaleX,
      scaleY: obj.scaleY,
      opacity: obj.opacity,
      textFx: Boolean(textFx),
    });
    if (textFx) setTextFxState(obj, textFx);
    const center = obj.getCenterPoint();
    const baseX = keyed?.x ?? center.x;
    const baseY = keyed?.y ?? center.y;
    obj.scaleX = (keyed?.scaleX ?? obj.scaleX) * offsets.scale;
    obj.scaleY = (keyed?.scaleY ?? obj.scaleY) * offsets.scale;
    obj.angle = (keyed?.angle ?? obj.angle) + offsets.rotation;
    obj.opacity = (keyed?.opacity ?? obj.opacity) * offsets.opacity;
    // Scale / rotate around the layer's own centre, then move by the offset.
    obj.setPositionByOrigin(new Point(baseX + offsets.x, baseY + offsets.y), 'center', 'center');
  }
  return applied;
}

/** Puts every layer returned by `applyAnimationAtTime` back at its exact resting state. */
export function restoreRestStates(states: RestState[]): void {
  for (const rest of states) {
    const { obj } = rest;
    obj.left = rest.left;
    obj.top = rest.top;
    obj.angle = rest.angle;
    obj.scaleX = rest.scaleX;
    obj.scaleY = rest.scaleY;
    obj.opacity = rest.opacity;
    if (rest.textFx) clearTextFxState(obj);
    // Hit-testing and selection handles read these cached corners, so they must match the resting pose.
    obj.setCoords();
  }
}

/** True when at least one of these layers has an In / Loop / Out preset or a keyframe. */
export function hasAnimatedLayers(layers: FabricObject[]): boolean {
  return layers.some((obj) => hasActiveAnimation(readLayerAnimation(obj)));
}

/**
 * Playback length of a page in seconds: the page duration, extended when an
 * entrance would otherwise be cut off, capped at `PAGE_DURATION_MAX`. Shared by
 * the preview player and the GIF / video export so both run the same length.
 */
export function getAnimationLength(layers: FabricObject[], pageDuration: number): number {
  let length = pageDuration;
  for (const obj of layers) {
    const anim = readLayerAnimation(obj);
    if (anim.in && anim.in.preset !== 'none') length = Math.max(length, entranceEnd(anim));
    length = Math.max(length, keyframeEnd(anim));
  }
  return Math.min(PAGE_DURATION_MAX, length);
}

/** Fabric keeps this flag `protected`; the preview only toggles it while a preview is on screen. */
interface ControlsFlag { skipControlsDrawing: boolean }
const controlsFlag = (canvas: Canvas) => canvas as unknown as ControlsFlag;

export class AnimationPlayer {
  private readonly options: AnimationPlayerOptions;
  private canvas: Canvas | null = null;
  private playing = false;
  private raf = 0;
  private startedAt = 0;
  /** Timeline position (seconds) the running playback started from. */
  private startOffset = 0;
  private length = 0;
  private pageDuration = 3;
  /** `null` = every layer on the page; otherwise only these layers animate. */
  private scope: FabricObject[] | null = null;
  private applied: RestState[] = [];
  private savedSkipControls = false;
  private controlsHidden = false;
  private readonly listeners = new Set<Listener>();

  /* Mini-preview (Phase 5A): a quick look at one preset; nothing is stored on any layer. */
  private mini: MiniRun | null = null;
  private miniRaf = 0;

  /* Timeline (Phase 3): while the timeline is open the canvas can show any moment. */
  private timelineActive = false;
  /** Moment the canvas currently shows; `null` shows every layer at rest. */
  private previewTime: number | null = null;
  /** The person is editing a layer: show its resting pose until the next scrub or play. */
  private suspended = false;
  /** Playhead position in seconds (kept even while the canvas shows the resting pose). */
  private time = 0;
  private readonly timeListeners = new Set<Listener>();

  constructor(options: AnimationPlayerOptions) {
    this.options = options;
  }

  /* ── external stores (useSyncExternalStore) ── */
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getPlaying = (): boolean => this.playing;

  subscribeTime = (listener: Listener): (() => void) => {
    this.timeListeners.add(listener);
    return () => { this.timeListeners.delete(listener); };
  };

  getTime = (): number => this.time;

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private notifyTime() {
    this.timeListeners.forEach((listener) => listener());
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
    canvas.on('selection:created', this.onSelectionChange);
    canvas.on('selection:updated', this.onSelectionChange);
    canvas.on('selection:cleared', this.onSelectionChange);
    this.canvas = canvas;
    return canvas;
  }

  private detach() {
    const canvas = this.canvas;
    if (!canvas) return;
    this.stopMini(false);
    this.restoreApplied();
    if (this.controlsHidden) {
      controlsFlag(canvas).skipControlsDrawing = this.savedSkipControls;
      this.controlsHidden = false;
    }
    canvas.off('before:render', this.onBeforeRender);
    canvas.off('after:render', this.onAfterRender);
    canvas.off('mouse:down', this.onPointerInteraction);
    canvas.off('selection:created', this.onSelectionChange);
    canvas.off('selection:updated', this.onSelectionChange);
    canvas.off('selection:cleared', this.onSelectionChange);
    this.canvas = null;
  }

  /** Selection handles belong to the resting geometry, so they are hidden while a moving frame is on screen. */
  private get previewShowing(): boolean {
    return this.playing || this.mini !== null || (this.timelineActive && this.previewTime !== null && !this.suspended);
  }

  private updateControls() {
    const canvas = this.canvas;
    if (!canvas) return;
    const want = this.previewShowing;
    if (want && !this.controlsHidden) {
      this.savedSkipControls = controlsFlag(canvas).skipControlsDrawing;
      controlsFlag(canvas).skipControlsDrawing = true;
      this.controlsHidden = true;
    } else if (!want && this.controlsHidden) {
      controlsFlag(canvas).skipControlsDrawing = this.savedSkipControls;
      this.controlsHidden = false;
    }
  }

  /** A different layer (or none) is selected: a mini-preview of the old selection ends and the layer rests. */
  private readonly onSelectionChange = () => {
    this.stopMini();
  };

  private readonly onPointerInteraction = () => {
    this.stopMini();
    if (this.playing) this.stop();
    this.suspendPreview();
  };

  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') this.stop();
  };

  private readonly onBeforeRender = (event: { ctx: CanvasRenderingContext2D }) => {
    // Leftovers from a render that threw before `after:render` are put back first.
    this.restoreApplied();
    const canvas = this.canvas;
    if (!canvas || event.ctx !== canvas.getContext()) return;

    const mini = this.mini;
    if (mini) {
      const size = this.options.getDesignSize();
      const miniCtx: EvalContext = { width: size.width, height: size.height, pageDuration: mini.pageDuration };
      const elapsed = Math.min(mini.length, (performance.now() - mini.startedAt) / 1000);
      this.applied.push(...applyAnimationAtTime(mini.layers, elapsed, miniCtx, () => mini.animation));
      return;
    }

    let t: number | null = null;
    let pageDuration = this.pageDuration;
    if (this.playing) {
      t = Math.min(this.length, this.startOffset + (performance.now() - this.startedAt) / 1000);
      this.time = t;
    } else if (this.timelineActive && this.previewTime !== null && !this.suspended) {
      t = this.previewTime;
      pageDuration = this.options.getPageDuration?.() ?? this.pageDuration;
    }
    if (t === null) return;

    const size = this.options.getDesignSize();
    const ctx: EvalContext = { width: size.width, height: size.height, pageDuration };
    this.applied.push(...applyAnimationAtTime(this.currentLayers(canvas), t, ctx));
  };

  private readonly onAfterRender = () => {
    this.restoreApplied();
  };

  private restoreApplied() {
    if (this.applied.length === 0) return;
    restoreRestStates(this.applied);
    this.applied = [];
  }

  private currentLayers(canvas: Canvas): FabricObject[] {
    const all = canvas.getObjects().filter(isAnimatableLayer);
    if (!this.scope) return all;
    const wanted = new Set(this.scope);
    return all.filter((obj) => wanted.has(obj));
  }

  /* ── mini-preview (Phase 5A) ── */
  /**
   * Plays `animation` (a throw-away, never stored on a layer) on `layers` for
   * `length` seconds, then every layer is back at rest. Ignored while the page
   * is playing. Starting another preview replaces the running one.
   */
  playMini(layers: FabricObject[], animation: LayerAnimation, length: number, pageDuration: number): boolean {
    const canvas = this.ensureAttached();
    if (!canvas || this.playing) return false;
    const eligible = layers.filter((obj) => isAnimatableLayer(obj) && !obj.group && obj.visible !== false
      && !(obj as FabricObject & { isEditing?: boolean }).isEditing);
    if (eligible.length === 0) return false;
    this.stopMini(false);
    this.mini = { layers: eligible, animation, startedAt: performance.now(), length, pageDuration };
    this.updateControls();
    this.miniRaf = requestAnimationFrame(this.miniTick);
    canvas.requestRenderAll();
    return true;
  }

  private readonly miniTick = () => {
    const mini = this.mini;
    if (!mini) return;
    if ((performance.now() - mini.startedAt) / 1000 >= mini.length) {
      this.stopMini();
      return;
    }
    this.canvas?.requestRenderAll();
    this.miniRaf = requestAnimationFrame(this.miniTick);
  };

  /** Ends a mini-preview; the layers go back to their exact resting state. Safe to call at any time. */
  stopMini(render = true) {
    if (!this.mini) return;
    this.mini = null;
    if (this.miniRaf) cancelAnimationFrame(this.miniRaf);
    this.miniRaf = 0;
    this.restoreApplied();
    this.updateControls();
    if (render) this.canvas?.requestRenderAll();
  }

  /* ── timeline ── */
  /** The bottom / mobile timeline is open: scrubbing is allowed and a paused frame stays on screen. */
  setTimelineActive(active: boolean) {
    if (this.timelineActive === active) return;
    this.timelineActive = active;
    if (!active) {
      if (this.playing) this.stop();
      this.previewTime = null;
      this.suspended = false;
    }
    this.updateControls();
    this.canvas?.requestRenderAll();
    this.notifyTime();
  }

  /** Shows the canvas at timeline position `t` (seconds). Layers keep their resting coordinates. */
  seek(t: number) {
    const canvas = this.ensureAttached();
    if (!canvas) return;
    this.stopMini(false);
    const next = Math.min(PAGE_DURATION_MAX, Math.max(0, t));
    this.time = next;
    this.suspended = false;
    if (this.timelineActive) this.previewTime = next;
    if (this.playing) {
      this.startOffset = next;
      this.startedAt = performance.now();
      // Scrubbing while playing re-syncs the audio; scrubbing while paused stays silent.
      this.options.audio?.start(next);
    }
    this.updateControls();
    canvas.requestRenderAll();
    this.notifyTime();
  }

  /** Back to showing the resting pose (the person is editing a layer), until the next scrub or play. */
  suspendPreview() {
    if (this.playing || this.previewTime === null || this.suspended) return;
    this.suspended = true;
    this.updateControls();
    this.canvas?.requestRenderAll();
  }

  /** True while the canvas shows a timeline moment instead of the resting pose. */
  isPreviewingTime(): boolean {
    return this.timelineActive && this.previewTime !== null && !this.suspended && !this.playing;
  }

  /** Drops any shown moment and returns the playhead to 0 (page change, project reload). */
  reset() {
    this.stopMini(false);
    this.stop();
    this.previewTime = null;
    this.suspended = false;
    this.time = 0;
    this.updateControls();
    this.canvas?.requestRenderAll();
    this.notifyTime();
  }

  /* ── transport ── */
  /**
   * Play the open page. Pass `layers` to preview only those layers (everything
   * else stays at rest). With the timeline open, playback continues from the
   * playhead (from 0 when it is at the end). Runs for the page duration, longer
   * if an entrance or keyframe would otherwise be cut off, then restores every
   * layer and stops.
   */
  play(layers: FabricObject[] | null, pageDuration: number): boolean {
    const canvas = this.ensureAttached();
    if (!canvas) return false;
    this.stopMini(false);
    if (this.playing) this.stop();

    const scope = layers ? layers.filter(isAnimatableLayer) : null;
    const candidates = (scope ?? canvas.getObjects().filter(isAnimatableLayer));
    // A page with an audio track can play without any motion; a layer-only preview still needs motion.
    const audioOnly = scope === null && Boolean(this.options.audio?.hasAudio());
    if (!hasAnimatedLayers(candidates) && !audioOnly) return false;

    // Layers inside a multi-selection use the selection's coordinate space; drop
    // the selection so each one animates in plain page space.
    const active = canvas.getActiveObject();
    if (active && active.type === 'activeselection') canvas.discardActiveObject();

    this.scope = scope;
    this.pageDuration = pageDuration;
    this.length = getAnimationLength(candidates, pageDuration);
    const resume = this.timelineActive && this.previewTime !== null && this.previewTime < this.length - 0.01;
    this.startOffset = resume ? (this.previewTime as number) : 0;
    this.time = this.startOffset;
    this.startedAt = performance.now();
    this.playing = true;
    this.suspended = false;
    if (this.timelineActive) this.previewTime = this.startOffset;
    this.updateControls();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.raf = requestAnimationFrame(this.tick);
    // Audio starts in the same tick as the clock, from the same timeline position.
    this.options.audio?.start(this.startOffset);
    this.notify();
    this.notifyTime();
    return true;
  }

  private readonly tick = () => {
    if (!this.playing) return;
    const t = Math.min(this.length, this.startOffset + (performance.now() - this.startedAt) / 1000);
    this.time = t;
    this.notifyTime();
    if (t >= this.length) {
      this.stop();
      return;
    }
    this.canvas?.requestRenderAll();
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Pauses. With the timeline open the paused frame stays on screen; otherwise every layer returns to rest. */
  stop() {
    const wasPlaying = this.playing;
    this.playing = false;
    // Pause / Stop / end / page change / hidden window: the audio always goes with the clock.
    this.options.audio?.stop();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.restoreApplied();
    if (wasPlaying) {
      if (this.timelineActive) this.previewTime = this.time;
      else { this.previewTime = null; this.time = 0; }
    }
    this.updateControls();
    this.canvas?.requestRenderAll();
    this.scope = null;
    if (wasPlaying) {
      this.notify();
      this.notifyTime();
    }
  }

  dispose() {
    this.stopMini(false);
    this.stop();
    this.detach();
  }
}
