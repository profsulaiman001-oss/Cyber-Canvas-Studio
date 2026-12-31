/** Spiexel Remote (Step 3): runs phone commands in the editor and mirrors editor state back. Renders nothing. */
import { useEffect, useRef, type RefObject } from 'react';
import { filters, Point, util, type FabricObject } from 'fabric';
import { useAnimation } from '@/components/animation/AnimationContext';
import { capturePose } from '@/components/animation/useTimelineEditing';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { DEFAULT_KEYFRAME_EASING, readLayerAnimation, snapKeyframeTime, upsertKeyframe, writeLayerKeyframes } from '@/lib/animation';
import { audioTrackStore } from '@/lib/audioTrack';
import { onLinkMessage, remoteInput, sendLinkMessage, useSpiexelLink } from '@/lib/spiexelLink';
import { useEditor } from '@/store/editorStore';

export type RemoteTool = 'select' | 'text' | 'shape' | 'brush' | 'eraser' | 'gradient' | 'retouch' | 'pan' | 'zoom' | 'crop' | 'eyedropper';
export type RemotePanel = 'layers' | 'threeD' | 'shadows' | 'effects' | 'brushStudio' | 'animate' | 'fill' | 'stroke' | 'properties' | 'adjust' | 'typography';
const PANELS: RemotePanel[] = ['fill', 'stroke', 'properties', 'adjust', 'typography', 'layers', 'threeD', 'shadows', 'effects', 'brushStudio', 'animate'];
interface Props {
  controller: CanvasController;
  workspaceRef: RefObject<HTMLDivElement | null>;
  onSave: () => void | Promise<void>;
  /** Returns a warning when the command could not run. */
  onTool: (tool: RemoteTool) => string | void;
  onPanel: (panel: RemotePanel) => void;
  onTimeline: () => void;
}
const TOOLS: RemoteTool[] = ['select', 'text', 'shape', 'brush', 'eraser', 'gradient', 'retouch', 'pan', 'zoom', 'crop', 'eyedropper'];
const ids = new WeakMap<object, number>();
let nextId = 0;
const keyOf = (o?: object) => { if (!o) return 0; if (!ids.has(o)) ids.set(o, ++nextId); return ids.get(o)!; };
const num = (v: unknown, limit = 10000) => Math.max(-limit, Math.min(limit, Number(v) || 0));
const isText = (o?: FabricObject) => !!o && ['i-text', 'text', 'textbox'].includes(o.type);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export default function RemoteBridge({ controller, workspaceRef, onSave, onTool, onPanel, onTimeline }: Props) {
  const { state } = useEditor();
  const animation = useAnimation();
  const pages = usePageManagerApi();
  const { connectedDeviceCount } = useSpiexelLink();
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef({ controller, state, animation, pages, onSave, onTool, onPanel, onTimeline, count: connectedDeviceCount });
  live.current = { controller, state, animation, pages, onSave, onTool, onPanel, onTimeline, count: connectedDeviceCount };
  const last = useRef('');
  const queued = useRef<ReturnType<typeof setTimeout> | null>(null);

  const snapshot = () => {
    const { controller: ctl, state: s, animation: anim } = live.current;
    const c = ctl.getCanvas();
    const o = c?.getActiveObject() as Loose;
    const type = !o ? 'none' : isText(o) ? 'text' : o.type === 'image' ? 'image'
      : ['group', 'activeselection'].includes(o.type) ? 'group' : 'shape';
    const blur = o?.filters?.find((f: Loose) => f.type === 'Blur');
    return {
      activeTool: s.activePanel === 'fill' ? 'gradient' : s.activePanel === 'add' ? 'shape'
        : s.activePanel === 'text' || s.activePanel === 'eraser' || s.activePanel === 'retouch' ? s.activePanel : s.activeTool,
      activeTab: s.activePanel ?? '',
      selectionType: type,
      selectionKey: keyOf(o),
      fontSize: Math.round(o?.fontSize ?? 0),
      fill: typeof o?.fill === 'string' ? o.fill : '',
      cornerRadius: Math.round(o?.cornerRadii?.topLeft ?? o?.rx ?? 0),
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
      void sendLinkMessage('remote', 'selection:state', next);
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

  const ack = (ok: boolean, message: string, kind?: 'save') => void sendLinkMessage('remote', 'ack', { ok, message, kind });
  const dot = useRef<HTMLDivElement | null>(null);
  const showCursor = (x: number, y: number) => {
    if (!dot.current) {
      dot.current = document.createElement('div');
      dot.current.style.cssText = 'position:fixed;width:14px;height:14px;margin:-7px 0 0 -7px;border:2px solid #00f5ff;border-radius:50%;box-shadow:0 0 8px #00f5ff;pointer-events:none;z-index:2147483647';
      document.body.appendChild(dot.current);
    }
    dot.current.style.left = `${x}px`;
    dot.current.style.top = `${y}px`;
  };
  useEffect(() => () => { dot.current?.remove(); dot.current = null; }, []);
  useEffect(() => { if (!connectedDeviceCount) { dot.current?.remove(); dot.current = null; } }, [connectedDeviceCount]);

  const run = (action: string, p: Loose = {}) => {
    const { controller: ctl, state: s, animation: anim, pages: pm } = live.current;
    const c = ctl.getCanvas();
    remoteInput.at = Date.now();
    if (action === 'hello') return push(true);
    if (action === 'cursorAt') return showCursor(num(p.x), num(p.y));
    if (!c) return ack(false, 'Editor is not ready');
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
        const factor = Math.max(0.85, Math.min(1.18, Number(p.scaleFactor) || 1));
        ctl.zoomBy(factor, el && Number.isFinite(p.centerX) && Number.isFinite(p.centerY)
          ? { x: num(p.centerX, 1) * el.clientWidth, y: num(p.centerY, 1) * el.clientHeight } : undefined);
        break;
      }
      case 'replaceAsset': {
        const src = String(p.src ?? '');
        if (o?.type !== 'image' || o.lockMovementX || !src.startsWith('data:image/')) return ack(false, 'Select an unlocked image first');
        flush();
        const center = o.getCenterPoint();
        const width = o.getScaledWidth(), height = o.getScaledHeight();
        // setSrc keeps the filter stack, so blur and adjustments carry over to the new pixels.
        void o.setSrc(src).then(() => {
          o.set({ cropX: 0, cropY: 0 });
          const scale = Math.min(width / o.width, height / o.height);
          o.set({ scaleX: scale, scaleY: scale, dirty: true });
          o.setPositionByOrigin(center, 'center', 'center');
          o.setCoords();
          c.requestRenderAll();
          anim.markOwnCommit();
          ctl.pushUndoNow();
          push();
          ack(true, 'Image replaced');
        }, () => ack(false, 'Could not replace the image'));
        return;
      }
      case 'release': flush(); break;
      case 'deselect': flush(); c.discardActiveObject(); c.requestRenderAll(); break;
      case 'prevLayer': case 'nextLayer': {
        const list = c.getObjects().filter((x: Loose) => x.visible !== false && x.selectable !== false && !x.excludeFromExport);
        if (!list.length) break;
        flush();
        const i = list.indexOf(o);
        // "Next" walks down the stack, matching the top-to-bottom order of the Layers list.
        const n = action === 'nextLayer' ? (i <= 0 ? list.length : i) - 1 : (i + 1) % list.length;
        c.discardActiveObject();
        c.setActiveObject(list[n]);
        c.requestRenderAll();
        break;
      }
      case 'tap': {
        // The pad maps onto the part of the artboard that is visible on the PC.
        const view = workspaceRef.current?.getBoundingClientRect();
        const rect = c.upperCanvasEl.getBoundingClientRect();
        if (!view || !rect.width) break;
        const left = Math.max(view.left, rect.left), top = Math.max(view.top, rect.top);
        const x = left + Math.max(0, num(p.x, 1)) * (Math.min(view.right, rect.right) - left);
        const y = top + Math.max(0, num(p.y, 1)) * (Math.min(view.bottom, rect.bottom) - top);
        const point = util.transformPoint(new Point((x - rect.left) * c.getWidth() / rect.width, (y - rect.top) * c.getHeight() / rect.height), util.invertTransform(c.viewportTransform));
        const hit = [...c.getObjects()].reverse().find((t: Loose) => t.visible !== false && t.selectable !== false && t.evented !== false && !t.excludeFromExport && t.containsPoint(point));
        flush();
        c.discardActiveObject();
        if (hit) c.setActiveObject(hit);
        c.requestRenderAll();
        const ring = document.createElement('div');
        ring.style.cssText = `position:fixed;left:${x - 12}px;top:${y - 12}px;width:24px;height:24px;border:2px solid #00f5ff;border-radius:50%;pointer-events:none;z-index:9999`;
        document.body.appendChild(ring);
        setTimeout(() => ring.remove(), 450);
        break;
      }
      case 'openPanel':
        if (!PANELS.includes(p.panel)) return ack(false, 'Unknown panel');
        live.current.onPanel(p.panel); ack(true, 'Panel opened'); break;
      case 'toggleTimeline': live.current.onTimeline(); ack(true, 'Timeline toggled'); break;
      case 'fitToScreen': case 'resetZoom': ctl.resetZoom(); ack(true, 'Fit to screen'); break;
      case 'undo': flush(); void Promise.resolve(ctl.undo()).then(() => { push(); ack(true, 'Undo'); }, () => ack(false, 'Undo failed')); break;
      case 'redo': flush(); void Promise.resolve(ctl.redo()).then(() => { push(); ack(true, 'Redo'); }, () => ack(false, 'Redo failed')); break;
      case 'saveProject':
        flush();
        void Promise.resolve(live.current.onSave()).then(() => ack(true, 'Project saved', 'save'), () => ack(false, 'Save failed', 'save'));
        break;
      case 'setTool': {
        if (!TOOLS.includes(p.tool)) return ack(false, 'Unknown tool');
        const warning = live.current.onTool(p.tool);
        ack(!warning, warning || `${p.tool[0].toUpperCase()}${p.tool.slice(1)} active`);
        break;
      }
      case 'prevArtboard': case 'nextArtboard': {
        const i = s.activePageIndex + (action === 'nextArtboard' ? 1 : -1);
        if (pm.busy || i < 0 || i >= s.pages.length) return ack(false, pm.busy ? 'Page is busy' : 'No more pages');
        flush(); void pm.goTo(i); ack(true, `Page ${i + 1}`);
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

  useEffect(() => {
    // Merge bursts of movement messages into one canvas update per frame.
    const pending = new Map<string, Loose>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const drain = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const batch = [...pending];
      pending.clear();
      batch.forEach(([key, p]) => runRef.current(key.split(':')[0], p));
    };
    const off = onLinkMessage((m) => {
      if (m.channel !== 'remote') return;
      const p = (m.payload ?? {}) as Loose;
      if (!['pan', 'nudge', 'adjustParam', 'scrubTimeline', 'cursorAt'].includes(m.action)) {
        drain();
        return runRef.current(m.action, p);
      }
      const key = `${m.action}:${p.target ?? ''}`;
      const prev = pending.get(key);
      pending.set(key, !prev ? p
        : m.action === 'pan' || m.action === 'nudge' ? { ...p, dx: Number(prev.dx || 0) + Number(p.dx || 0), dy: Number(prev.dy || 0) + Number(p.dy || 0) }
        : m.action === 'adjustParam' ? { ...p, delta: Number(prev.delta || 0) + Number(p.delta || 0) }
        : p);
      timer ??= setTimeout(drain, 16);
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);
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
