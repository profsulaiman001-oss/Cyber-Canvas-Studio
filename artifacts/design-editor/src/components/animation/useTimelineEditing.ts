import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useAnimation } from '@/components/animation/AnimationContext';
import { hasAnimatedLayers, isAnimatableLayer } from '@/lib/animationPlayer';
import {
  DEFAULT_KEYFRAME_EASING,
  evaluateKeyframes,
  patchKeyframe,
  readLayerAnimation,
  removeKeyframe,
  snapKeyframeTime,
  upsertKeyframe,
  writeLayerKeyframes,
  type AnimationEasing,
  type Keyframe,
} from '@/lib/animation';

export interface TimelineLayer {
  obj: FabricObject;
  uid: string;
  name: string;
  type: string;
  keyframes: Keyframe[];
}

export interface KeyframeSelection {
  layerUid: string;
  keyframeId: string;
}

type Tagged = FabricObject & { _uid?: string; _name?: string };

function layerUidOf(obj: FabricObject, index: number): string {
  return (obj as Tagged)._uid ?? `layer_${index}`;
}

function layerName(obj: FabricObject): string {
  const name = (obj as Tagged)._name;
  if (typeof name === 'string' && name.trim()) return name.trim();
  return obj.type ? obj.type.charAt(0).toUpperCase() + obj.type.slice(1) : 'Layer';
}

/**
 * The pose a new keyframe records for a layer at time `t`: its resting pose, or
 * - while the timeline is showing a moment - what its keyframes already draw
 * there, so adding a keyframe never makes the layer jump.
 */
function capturePose(obj: FabricObject, t: number, previewing: boolean): Omit<Keyframe, 'id' | 'time'> {
  const center = obj.getCenterPoint();
  const keyed = previewing ? evaluateKeyframes(readLayerAnimation(obj).keyframes, t) : null;
  return {
    x: round(keyed?.x ?? center.x),
    y: round(keyed?.y ?? center.y),
    scaleX: round(keyed?.scaleX ?? obj.scaleX, 4),
    scaleY: round(keyed?.scaleY ?? obj.scaleY, 4),
    angle: round(keyed?.angle ?? obj.angle),
    opacity: round(keyed?.opacity ?? obj.opacity, 3),
  };
}

function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/**
 * Everything the desktop timeline and the mobile Timeline tab share: the layer
 * list, the selected keyframe, and the keyframe edits. Keyframes are stored on
 * `layer.animation.keyframes`; a layer's resting coordinates are never written.
 */
export function useTimelineEditing(controller: CanvasController) {
  const animation = useAnimation();
  const time = useSyncExternalStore(animation.subscribeTime, animation.getTime, animation.getTime);
  const [selection, setSelection] = useState<KeyframeSelection | null>(null);
  // Keyframes live on Fabric objects, so edits bump this to re-read them.
  const [version, setVersion] = useState(0);

  const canvas = controller.getCanvas();
  const objects = canvas ? canvas.getObjects().filter(isAnimatableLayer) : [];
  const duration = Math.max(animation.pageDuration, animation.getLength());

  // `controller.objects` changes on every undo / redo / reload, `version` on every keyframe edit.
  const layers = useMemo<TimelineLayer[]>(
    () => [...objects].reverse().map((obj, i) => ({
      obj,
      uid: layerUidOf(obj, objects.length - 1 - i),
      name: layerName(obj),
      type: obj.type ?? 'object',
      keyframes: readLayerAnimation(obj).keyframes ?? [],
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller.objects, version, canvas, objects.length],
  );

  const active = canvas?.getActiveObject() ?? null;
  const activeObj = active && active.type !== 'activeselection' && isAnimatableLayer(active) && !active.group ? active : null;
  const activeLayer = activeObj ? layers.find((l) => l.obj === activeObj) ?? null : null;

  // A selection whose keyframe vanished (undo, delete) quietly clears itself.
  const selectedLayer = selection ? layers.find((l) => l.uid === selection.layerUid) ?? null : null;
  const selectedKeyframe = selectedLayer && selection
    ? selectedLayer.keyframes.find((k) => k.id === selection.keyframeId) ?? null
    : null;

  const hasMotion = canvas ? hasAnimatedLayers(objects) : false;

  const commit = useCallback(() => {
    animation.markOwnCommit();
    controller.getCanvas()?.requestRenderAll();
    controller.commitChange();
    setVersion((v) => v + 1);
  }, [animation, controller]);

  const selectLayer = useCallback((layer: TimelineLayer) => {
    const c = controller.getCanvas();
    if (!c) return;
    if (c.getActiveObject() !== layer.obj) {
      c.setActiveObject(layer.obj);
      c.requestRenderAll();
    }
    setVersion((v) => v + 1);
  }, [controller]);

  const selectKeyframe = useCallback((layer: TimelineLayer, keyframeId: string | null, seekTo?: number) => {
    selectLayer(layer);
    setSelection(keyframeId ? { layerUid: layer.uid, keyframeId } : null);
    if (seekTo !== undefined) animation.seek(seekTo);
  }, [animation, selectLayer]);

  const addKeyframe = useCallback((): boolean => {
    if (!activeLayer) return false;
    const t = snapKeyframeTime(animation.getTime(), duration);
    const pose = capturePose(activeLayer.obj, t, animation.isPreviewingTime());
    const { frames, id } = upsertKeyframe(activeLayer.keyframes, {
      time: t,
      ...pose,
      easing: DEFAULT_KEYFRAME_EASING,
    });
    writeLayerKeyframes(activeLayer.obj, frames);
    setSelection({ layerUid: activeLayer.uid, keyframeId: id });
    commit();
    // Show the moment again so the new keyframe is immediately visible on the canvas.
    animation.seek(t);
    return true;
  }, [activeLayer, animation, commit, duration]);

  /** Live retime while dragging (no history entry yet; `commit` records it on release). */
  const moveKeyframe = useCallback((layer: TimelineLayer, keyframeId: string, seconds: number) => {
    const next = snapKeyframeTime(seconds, duration);
    const current = readLayerAnimation(layer.obj).keyframes ?? [];
    writeLayerKeyframes(layer.obj, patchKeyframe(current, keyframeId, { time: next }));
    controller.getCanvas()?.requestRenderAll();
    setVersion((v) => v + 1);
    return next;
  }, [controller, duration]);

  const setEasing = useCallback((easing: AnimationEasing) => {
    if (!selectedLayer || !selectedKeyframe) return;
    const current = readLayerAnimation(selectedLayer.obj).keyframes ?? [];
    writeLayerKeyframes(selectedLayer.obj, patchKeyframe(current, selectedKeyframe.id, { easing }));
    commit();
  }, [commit, selectedKeyframe, selectedLayer]);

  const deleteKeyframe = useCallback(() => {
    if (!selectedLayer || !selectedKeyframe) return;
    const current = readLayerAnimation(selectedLayer.obj).keyframes ?? [];
    writeLayerKeyframes(selectedLayer.obj, removeKeyframe(current, selectedKeyframe.id));
    setSelection(null);
    commit();
  }, [commit, selectedKeyframe, selectedLayer]);

  const canAdd = activeLayer !== null;
  const addHint = canAdd
    ? 'Add a keyframe for the selected layer at the playhead'
    : active && active.type === 'activeselection'
      ? 'Select a single layer to add a keyframe'
      : 'Select a layer to add a keyframe';

  return {
    animation,
    time,
    duration,
    layers,
    activeLayer,
    selectedLayer,
    selectedKeyframe,
    hasMotion,
    canAdd,
    addHint,
    selectLayer,
    selectKeyframe,
    addKeyframe,
    moveKeyframe,
    setEasing,
    deleteKeyframe,
    commit,
  };
}

export type TimelineEditing = ReturnType<typeof useTimelineEditing>;

export const formatTime = (seconds: number): string => `${Math.max(0, seconds).toFixed(2)}s`;
