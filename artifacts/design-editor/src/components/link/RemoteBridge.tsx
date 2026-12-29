/** Spiexel Remote (Step 3): runs phone commands in the editor and mirrors editor state back. Renders nothing. */
import { useEffect, useRef, type RefObject } from 'react';
import { filters, type FabricObject } from 'fabric';
import { useAnimation } from '@/components/animation/AnimationContext';
import { capturePose } from '@/components/animation/useTimelineEditing';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { DEFAULT_KEYFRAME_EASING, readLayerAnimation, snapKeyframeTime, upsertKeyframe, writeLayerKeyframes } from '@/lib/animation';
import { audioTrackStore } from '@/lib/audioTrack';
import { onLinkMessage, sendLinkMessage, useSpiexelLink } from '@/lib/spiexelLink';
import { useEditor } from '@/store/editorStore';

export type RemoteTool = 'select' | 'text' | 'shape' | 'brush' | 'eraser' | 'gradient' | 'retouch';
interface Props {
  controller: CanvasController;
  workspaceRef: RefObject<HTMLDivElement | null>;
  onSave: () => void | Promise<void>;
  onTool: (tool: RemoteTool) => void;
}
const TOOLS: RemoteTool[] = ['select', 'text', 'shape', 'brush', 'eraser', 'gradient', 'retouch'];
const num = (v: unknown, limit = 10000) => Math.max(-limit, Math.min(limit, Number(v) || 0));
const isText = (o?: FabricObject) => !!o && ['i-text', 'text', 'textbox'].includes(o.type);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export default function RemoteBridge({ controller, workspaceRef, onSave, onTool }: Props) {
  const { state } = useEditor();
  const animation = useAnimation();
  const pages = usePageManagerApi();
  const { connectedDeviceCount } = useSpiexelLink();
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef({ controller, state, animation, pages, onSave, onTool, count: connectedDeviceCount });
  live.current = { controller, state, animation, pages, onSave, onTool, count: connectedDeviceCount };
  const last = useRef('');
  const queued = useRef<ReturnType<typeof setTimeout> | null>(null);

  const snapshot = () => {
    const { controller: ctl, state: s, animation: anim } = live.current;
    const c = ctl.getCanvas();
    const o = c?.getActiveObject() as Loose;
    const type = !o ? 'none' : isText(o) ? 'text' : o.type === 'image' ? 'image'
      : ['path', 'polyline', 'polygon'].includes(o.type) ? 'vector' : 'shape';
    const blur = o?.filters?.find((f: Loose) => f.type === 'Blur');
    return {
      activeTool: s.activePanel === 'fill' ? 'gradient' : s.activePanel === 'add' ? 'shape'
        : s.activePanel === 'text' || s.activePanel === 'eraser' || s.activePanel === 'retouch' ? s.activePanel : s.activeTool,
      activeTab: s.activePanel ?? '',
      selectionType: type,
      zoom: c?.getZoom() ?? 1,
      isPlaying: anim.playing,
      timelineTime: Math.round(anim.getTime() * 100) / 100,
      timelineDuration: anim.getLength(),
      muted: audioTrackStore.getSnapshot()?.muted ?? false,
      locked: !!o?.lockMovementX,
      bold: o?.fontWeight === 'bold' || Number(o?.fontWeight) >= 600,
      align: o?.textAlign ?? '',
      params: {
        rotation: Math.round(o?.angle ?? 0),
        opacity: Math.round((o?.opacity ?? 1) * 100),
        '3dDepth': o?._depth3d?.enabled ? o._depth3d.steps : 0,
        blur: Math.round((blur?.blur ?? 0) * 100),
      },
    };
  };

  /** Sends the state at most every 100ms, and only when it changed (or `force`). */
  const push = (force = false) => {
    if (force) last.current = '';
    if (queued.current || !live.current.count) return;
    queued.current = setTimeout(() => {
      queued.current = null;
      const next = snapshot();
      const key = JSON.stringify(next);
      if (key === last.current) return;
      last.current = key;
      void sendLinkMessage('remote', 'state', next);
    }, 100);
  };

  // Gestures and dial turns become one undo step once they pause.
  const flush = () => {
    if (!commitTimer.current) return;
    clearTimeout(commitTimer.current);
    commitTimer.current = null;
    live.current.animation.markOwnCommit();
    live.current.controller.pushUndoNow();
  };
  const commitSoon = () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(flush, 350);
  };

  const run = (action: string, p: Loose = {}) => {
    const { controller: ctl, state: s, animation: anim, pages: pm } = live.current;
    const c = ctl.getCanvas();
    if (action === 'hello') return push(true);
    if (!c) return;
    const o = c.getActiveObject() as Loose;
    const changed = () => { o.setCoords(); o.dirty = true; c.requestRenderAll(); commitSoon(); };

    switch (action) {
      case 'pan': {
        const el = workspaceRef.current;
        if (el) { el.scrollLeft -= num(p.dx, 500); el.scrollTop -= num(p.dy, 500); }
        break;
      }
      case 'zoom': {
        const el = workspaceRef.current;
        const factor = Math.max(0.5, Math.min(2, Number(p.scaleFactor) || 1));
        ctl.zoomBy(factor, el && Number.isFinite(p.centerX) && Number.isFinite(p.centerY)
          ? { x: num(p.centerX, 1) * el.clientWidth, y: num(p.centerY, 1) * el.clientHeight } : undefined);
        break;
      }
      case 'fitToScreen': case 'resetZoom': ctl.resetZoom(); break;
      case 'undo': flush(); void Promise.resolve(ctl.undo()).then(() => push()); break;
      case 'redo': flush(); void Promise.resolve(ctl.redo()).then(() => push()); break;
      case 'saveProject': flush(); void live.current.onSave(); break;
      case 'setTool': if (TOOLS.includes(p.tool)) live.current.onTool(p.tool); break;
      case 'prevArtboard': case 'nextArtboard': {
        const i = s.activePageIndex + (action === 'nextArtboard' ? 1 : -1);
        if (!pm.busy && i >= 0 && i < s.pages.length) { flush(); void pm.goTo(i); }
        break;
      }
      case 'togglePlay': if (anim.playing) anim.stop(); else anim.playPage(); break;
      case 'scrubTimeline': anim.seek(Math.max(0, num(p.time))); break;
      case 'toggleMute': {
        const track = audioTrackStore.getSnapshot();
        if (track) audioTrackStore.setMuted(!track.muted);
        break;
      }
      case 'adjustParam': {
        const delta = num(p.delta, 360);
        if (p.target === 'timeline') { anim.seek(Math.max(0, Math.min(anim.getLength(), anim.getTime() + delta))); break; }
        if (!o) break;
        if (p.target === 'rotation') { if (o.lockRotation) break; o.rotate((o.angle + delta + 360) % 360); }
        else if (p.target === 'opacity') o.set('opacity', Math.max(0, Math.min(1, o.opacity + delta / 100)));
        else if (p.target === '3dDepth') {
          const cfg = o._depth3d ?? { color: '#0e7490', angle: 225, steps: 0 };
          const steps = Math.max(0, Math.min(40, (o._depth3d?.enabled ? cfg.steps : 0) + delta));
          o._depth3d = { ...cfg, steps, enabled: steps > 0 };
          if (o.group) o.group.dirty = true;
        } else if (p.target === 'blur' && o.type === 'image') {
          const old = o.filters.find((f: Loose) => f.type === 'Blur');
          const blur = Math.max(0, Math.min(1, (old?.blur ?? 0) + delta / 100));
          o.filters = [...o.filters.filter((f: Loose) => f !== old), ...(blur ? [new filters.Blur({ blur })] : [])];
          o.applyFilters();
        } else break;
        changed();
        break;
      }
      default: {
        if (!o) break;
        if (action === 'nudge') {
          if (o.lockMovementX) break;
          o.set({ left: o.left + num(p.dx, 500), top: o.top + num(p.dy, 500) });
          changed();
        } else if (action === 'duplicate') { flush(); ctl.duplicateSelected(); }
        else if (action === 'delete') { flush(); if (!o.lockMovementX) ctl.deleteSelected(); }
        else if (action === 'toggleLock') ctl.toggleLock(o);
        else if (action === 'bringForward') ctl.bringForward(o);
        else if (action === 'sendBackward') ctl.sendBackward(o);
        else if (action === 'addKeyframe') {
          const t = snapKeyframeTime(anim.getTime(), anim.getLength() || undefined);
          const pose = capturePose(o, t, anim.isPreviewingTime());
          writeLayerKeyframes(o, upsertKeyframe(readLayerAnimation(o).keyframes, { time: t, ...pose, easing: DEFAULT_KEYFRAME_EASING }).frames);
          anim.markOwnCommit();
          ctl.commitChange();
          anim.seek(t);
        } else if (isText(o)) {
          if (action === 'fontSize') o.set('fontSize', Math.max(6, Math.min(800, o.fontSize + num(p.delta, 20))));
          else if (action === 'bold') o.set('fontWeight', snapshot().bold ? 'normal' : 'bold');
          else if (action === 'align' && ['left', 'center', 'right'].includes(p.value)) o.set('textAlign', p.value);
          else break;
          o.initDimensions?.();
          changed();
        }
      }
    }
    push();
  };

  const runRef = useRef(run);
  runRef.current = run;
  const pushRef = useRef(push);
  pushRef.current = push;

  useEffect(() => onLinkMessage((m) => {
    if (m.channel === 'remote') runRef.current(m.action, (m.payload ?? {}) as Loose);
  }), []);
  // A new or returning phone gets the full state at once.
  useEffect(() => { if (connectedDeviceCount) pushRef.current(true); }, [connectedDeviceCount]);
  // Selection, tool, tab, page and playback changes all re-render the editor.
  useEffect(() => { pushRef.current(); });
  useEffect(() => animation.subscribeTime(() => pushRef.current()), [animation.subscribeTime]);
  // Zoom and direct canvas edits do not always re-render, so watch the canvas too.
  useEffect(() => {
    if (!connectedDeviceCount) return;
    const timer = setInterval(() => pushRef.current(), 400);
    return () => clearInterval(timer);
  }, [connectedDeviceCount]);

  return null;
}
