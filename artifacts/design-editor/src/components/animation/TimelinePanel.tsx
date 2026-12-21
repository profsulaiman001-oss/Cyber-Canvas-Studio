import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { AlignHorizontalDistributeCenter, ChevronDown, Pause, Play, Plus, SkipBack, Trash2 } from 'lucide-react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { EASINGS, snapKeyframeTime, type AnimationSection } from '@/lib/animation';
import {
  CLIP_GRID, getClipBars, rangeToTiming, resolveClipDrag,
  type ClipBar, type ClipDragMode, type DraggableSection,
} from '@/lib/clipBars';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAnimation } from '@/components/animation/AnimationContext';
import { formatTime, useTimelineEditing, type TimelineLayer } from '@/components/animation/useTimelineEditing';
import { LayerTypeIcon } from '@/components/animation/LayerTypeIcon';
import { AddAudioButton, AudioTimelineRow, useAudioTrack } from '@/components/animation/AudioTrackControls';

const ACCENT = '#00F5FF';
const NAME_COL = 148;
const ROW_H = 30;
const SNAP_PX = 7;
const RULER_H = 20;
const AUDIO_ROW_H = 46;

interface TimelinePanelProps {
  controller: CanvasController;
}

function IconButton({
  label, onClick, disabled, active, danger, children, testId,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={active}
          data-testid={testId}
          className="flex h-6 w-6 items-center justify-center rounded-md border transition-colors hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-35"
          style={{
            color: danger ? '#ff6b6b' : active ? ACCENT : '#cbd5e1',
            borderColor: active ? 'rgba(0,245,255,0.55)' : 'rgba(255,255,255,0.12)',
            background: active ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.04)',
          }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Ruler label step: roughly one label per 56px, from a friendly set. */
function pickTickStep(duration: number, widthPx: number): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5];
  const wanted = (duration * 56) / Math.max(1, widthPx);
  return steps.find((s) => s >= wanted) ?? 5;
}

/** Dark-glass clip-bar looks: cyan In, violet Loop, amber Out. */
const CLIP_STYLE: Record<AnimationSection, { bg: string; border: string; text: string; glow: string }> = {
  in: {
    bg: 'linear-gradient(180deg, rgba(0,245,255,0.30), rgba(0,190,205,0.15))',
    border: 'rgba(0,245,255,0.5)', text: '#c4fbff', glow: 'rgba(0,245,255,0.45)',
  },
  loop: {
    bg: 'linear-gradient(180deg, rgba(139,124,255,0.20), rgba(110,100,230,0.10))',
    border: 'rgba(139,124,255,0.38)', text: '#d4cfff', glow: 'rgba(139,124,255,0.4)',
  },
  out: {
    bg: 'linear-gradient(180deg, rgba(255,176,64,0.30), rgba(255,120,80,0.15))',
    border: 'rgba(255,176,64,0.5)', text: '#ffe3b8', glow: 'rgba(255,176,64,0.45)',
  },
};

interface ClipDragState {
  layer: TimelineLayer;
  section: DraggableSection;
  mode: ClipDragMode;
  start: number;
  end: number;
  startX: number;
  width: number;
  lockedDuration: number;
  targets: number[];
  moved: boolean;
  pointerId: number;
}

function Diamond({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="block h-[9px] w-[9px] rotate-45 transition-colors"
      style={{
        background: selected ? ACCENT : '#11141A',
        border: `1px solid ${selected ? ACCENT : 'rgba(0,245,255,0.6)'}`,
        boxShadow: selected ? '0 0 8px rgba(0,245,255,0.75)' : 'none',
      }}
    />
  );
}

/**
 * Collapsible bottom keyframe timeline (Animation Phase 3, desktop).
 *
 * Scrubbing and playing only ever change what the canvas DRAWS (see
 * lib/animationPlayer.ts); keyframes are saved on `layer.animation.keyframes`
 * and a layer's resting coordinates are never rewritten.
 */
export default function TimelinePanel({ controller }: TimelinePanelProps) {
  const { timelineOpen } = useAnimation();
  // Collapsed by default: nothing is read or measured until the person opens it.
  return timelineOpen ? <TimelineBody controller={controller} /> : null;
}

function TimelineBody({ controller }: TimelinePanelProps) {
  const edit = useTimelineEditing(controller);
  const { animation, time, duration: liveDuration, layers, selectedLayer, selectedKeyframe, pageDuration } = edit;
  const audioTrack = useAudioTrack();
  const rulerRef = useRef<HTMLDivElement>(null);
  const [rulerWidth, setRulerWidth] = useState(640);
  const scrubbing = useRef(false);
  // While a clip bar is dragged the ruler scale stays put, so the bar tracks the pointer 1:1.
  const [lockedDuration, setLockedDuration] = useState<number | null>(null);
  const duration = lockedDuration ?? liveDuration;
  const [selectedBar, setSelectedBar] = useState<{ uid: string; section: AnimationSection } | null>(null);
  const [readout, setReadout] = useState<{ x: number; y: number; text: string } | null>(null);
  const [snapGuide, setSnapGuide] = useState<number | null>(null);
  const clipDrag = useRef<ClipDragState | null>(null);
  const drag = useRef<{
    layer: TimelineLayer; id: string; startX: number; startTime: number; width: number; moved: boolean; pointerId: number;
  } | null>(null);

  // Keep the player in timeline mode only while the panel is open.
  useEffect(() => animation.acquireTimeline(), [animation.acquireTimeline]);

  useEffect(() => {
    const el = rulerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setRulerWidth(el.clientWidth || 640));
    observer.observe(el);
    setRulerWidth(el.clientWidth || 640);
    return () => observer.disconnect();
  }, []);

  const ticks = useMemo(() => {
    const step = pickTickStep(duration, rulerWidth);
    const list: number[] = [];
    for (let t = 0; t <= duration + 1e-6; t += step) list.push(Math.round(t * 100) / 100);
    return { step, list };
  }, [duration, rulerWidth]);

  const pct = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;

  const timeFromClientX = (clientX: number): number => {
    const rect = rulerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const p = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return snapKeyframeTime(p * duration, duration);
  };

  const beginScrub = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbing.current = true;
    animation.seek(timeFromClientX(event.clientX));
  };
  const moveScrub = (event: ReactPointerEvent<HTMLElement>) => {
    if (scrubbing.current) animation.seek(timeFromClientX(event.clientX));
  };
  const endScrub = (event: ReactPointerEvent<HTMLElement>) => {
    scrubbing.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onLanePointerDown = (event: ReactPointerEvent<HTMLElement>, layer: TimelineLayer) => {
    edit.selectKeyframe(layer, null);
    beginScrub(event);
  };

  const onKeyframeDown = (event: ReactPointerEvent<HTMLButtonElement>, layer: TimelineLayer, id: string, at: number) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = rulerRef.current?.getBoundingClientRect().width ?? rulerWidth;
    drag.current = { layer, id, startX: event.clientX, startTime: at, width, moved: false, pointerId: event.pointerId };
    edit.selectKeyframe(layer, id, at);
  };
  const onKeyframeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dx = event.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    const next = edit.moveKeyframe(d.layer, d.id, d.startTime + (dx / Math.max(1, d.width)) * duration);
    animation.seek(next);
  };
  const onKeyframeUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (d?.moved) edit.commit();
  };

  /* ── Clip bars: drag to move (delay), drag an edge to resize (duration) ── */
  const barRange = (section: DraggableSection, delay: number, dur: number) => {
    const start = section === 'in' ? delay : pageDuration - delay - dur;
    return { start, end: start + dur };
  };

  const onBarDown = (event: ReactPointerEvent<HTMLDivElement>, layer: TimelineLayer, bar: ClipBar) => {
    event.stopPropagation();
    edit.selectLayer(layer);
    setSelectedBar({ uid: layer.uid, section: bar.section });
    if (bar.section === 'loop') return;
    if (animation.playing) animation.stop();
    const handle = (event.target as HTMLElement).dataset.handle;
    const mode: ClipDragMode = handle === 'start' ? 'resize-start' : handle === 'end' ? 'resize-end' : 'move';
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = rulerRef.current?.getBoundingClientRect().width ?? rulerWidth;
    // Snap to the edges of every other bar, the page start and the page end.
    const targets = [0, pageDuration];
    for (const other of layers) {
      for (const b of getClipBars(other.anim, pageDuration)) {
        if (b.section === 'loop') continue;
        if (other.uid === layer.uid && b.section === bar.section) continue;
        targets.push(b.start, b.end);
      }
    }
    clipDrag.current = {
      layer, section: bar.section, mode, start: bar.start, end: bar.end,
      startX: event.clientX, width: Math.max(1, width), lockedDuration: duration,
      targets, moved: false, pointerId: event.pointerId,
    };
  };

  const onBarMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = clipDrag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dx = event.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    if (!d.moved) { d.moved = true; setLockedDuration(d.lockedDuration); }
    const perPx = d.lockedDuration / d.width;
    const result = resolveClipDrag({
      section: d.section, mode: d.mode, start: d.start, end: d.end,
      deltaSec: dx * perPx, pageDuration, snapTargets: d.targets, snapThreshold: SNAP_PX * perPx,
    });
    const timing = rangeToTiming(d.section, result.start, result.end, pageDuration);
    edit.setSectionTiming(d.layer, d.section, timing);
    const range = barRange(d.section, timing.delay, timing.duration);
    setReadout({ x: event.clientX, y: event.clientY, text: `${range.start.toFixed(2)}s – ${range.end.toFixed(2)}s` });
    setSnapGuide(result.snapped);
    // Show the middle of the animation so the move or resize is visible on the canvas.
    animation.seek(Math.max(0, Math.min(d.lockedDuration, (range.start + range.end) / 2)));
  };

  const onBarUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = clipDrag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    clipDrag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setReadout(null);
    setSnapGuide(null);
    setLockedDuration(null);
    // One clean undo step per drag.
    if (d.moved) edit.commit();
  };

  const onBarKey = (event: React.KeyboardEvent<HTMLDivElement>, layer: TimelineLayer, bar: ClipBar) => {
    if (bar.section === 'loop') return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const result = resolveClipDrag({
      section: bar.section, mode: 'move', start: bar.start, end: bar.end,
      deltaSec: event.key === 'ArrowRight' ? CLIP_GRID : -CLIP_GRID,
      pageDuration, snapTargets: [], snapThreshold: 0,
    });
    edit.setSectionTiming(layer, bar.section, rangeToTiming(bar.section, result.start, result.end, pageDuration));
    edit.commit();
  };

  const barBox = (start: number, end: number) => {
    const from = Math.min(duration, Math.max(0, start));
    const to = Math.min(duration, Math.max(from, end));
    return { left: `${(from / duration) * 100}%`, width: `${((to - from) / duration) * 100}%` };
  };

  const playing = animation.playing;

  return (
    <div
      className="shrink-0 select-none"
      style={{ background: '#0d1117', borderTop: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="timeline-panel"
    >
      {/* Transport bar */}
      <div className="flex h-9 items-center gap-1.5 px-2">
        <IconButton
          label={playing ? 'Pause' : 'Play'}
          onClick={playing ? animation.stop : animation.playPage}
          disabled={!edit.hasMotion && !playing && !audioTrack?.buffer}
          active={playing}
          testId="timeline-play"
        >
          {playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
        </IconButton>
        <IconButton label="Stop and jump to start" onClick={animation.stopToStart} testId="timeline-stop">
          <SkipBack size={12} fill="currentColor" />
        </IconButton>
        <span className="min-w-[88px] font-mono text-[11px] text-slate-300" data-testid="timeline-time">
          <span style={{ color: ACCENT }}>{time.toFixed(2)}s</span>
          <span className="text-slate-500"> / {duration.toFixed(2)}s</span>
        </span>

        <Tooltip>
          <TooltipTrigger asChild>
            {/* The wrapper keeps the tooltip reachable while the button is disabled. */}
            <span>
              <button
                type="button"
                onClick={() => edit.addKeyframe()}
                disabled={!edit.canAdd}
                data-testid="timeline-add-keyframe"
                className="flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-[#00F5FF]/10 disabled:pointer-events-none disabled:opacity-40"
                style={{ color: ACCENT, borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.05)' }}
              >
                <Plus size={11} />
                Keyframe
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{edit.addHint}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <button
                type="button"
                onClick={() => edit.staggerAll()}
                disabled={edit.staggerCount < 2}
                data-testid="timeline-stagger"
                className="flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-40"
                style={{ color: '#cbd5e1', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
              >
                <AlignHorizontalDistributeCenter size={11} />
                Stagger
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">
            {edit.staggerCount < 2
              ? 'Add an In animation to two or more layers to stagger them'
              : 'Play every animated layer one after another'}
          </TooltipContent>
        </Tooltip>

        <AddAudioButton track={audioTrack} size="compact" testId="timeline-add-audio" />

        {selectedKeyframe && selectedLayer && (
          <div className="ml-1 flex min-w-0 items-center gap-1.5 border-l border-white/10 pl-2" data-testid="timeline-keyframe-inspector">
            <span className="truncate font-mono text-[10px] text-slate-400">
              Keyframe {formatTime(selectedKeyframe.time)}
            </span>
            <div className="flex items-center gap-1" role="group" aria-label="Keyframe easing">
              {EASINGS.map((easing) => {
                const on = (selectedKeyframe.easing ?? 'easeInOut') === easing.id;
                return (
                  <button
                    key={easing.id}
                    type="button"
                    onClick={() => edit.setEasing(easing.id)}
                    aria-pressed={on}
                    data-testid={`timeline-easing-${easing.id}`}
                    className={`h-6 whitespace-nowrap rounded-full border px-2 text-[10px] transition-colors ${
                      on
                        ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-[#00F5FF]/40 hover:text-white'
                    }`}
                  >
                    {easing.label}
                  </button>
                );
              })}
            </div>
            <IconButton label="Delete keyframe" onClick={edit.deleteKeyframe} danger testId="timeline-delete-keyframe">
              <Trash2 size={12} />
            </IconButton>
          </div>
        )}

        <div className="ml-auto">
          <IconButton label="Hide timeline" onClick={() => animation.setTimelineOpen(false)} testId="timeline-close">
            <ChevronDown size={14} />
          </IconButton>
        </div>
      </div>

      {/* Ruler + tracks */}
      <div className="max-h-[170px] overflow-y-auto overflow-x-hidden" style={{ scrollbarWidth: 'thin' }}>
        <div className="relative">
          {/* Ruler */}
          <div className="sticky top-0 z-20 flex" style={{ height: RULER_H, background: '#0d1117' }}>
            <div className="shrink-0 border-b border-r border-white/[0.06]" style={{ width: NAME_COL }} />
            <div
              ref={rulerRef}
              className="relative min-w-0 flex-1 cursor-col-resize border-b border-white/[0.06]"
              style={{ touchAction: 'none' }}
              onPointerDown={beginScrub}
              onPointerMove={moveScrub}
              onPointerUp={endScrub}
              onPointerCancel={endScrub}
              data-testid="timeline-ruler"
              role="slider"
              aria-label="Timeline playhead"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={Number(time.toFixed(2))}
            >
              {ticks.list.map((t) => (
                <div key={t} className="pointer-events-none absolute top-0 h-full" style={{ left: pct(t) }}>
                  <div className="absolute bottom-0 h-1.5 w-px bg-white/25" />
                  <span className="absolute left-1 top-0.5 font-mono text-[9px] leading-none text-slate-500">
                    {ticks.step < 1 ? t.toFixed(2).replace(/0$/, '') : t}s
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Layer tracks */}
          {layers.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-slate-500">Add a layer to start keyframing.</div>
          ) : (
            layers.map((layer) => {
              const isActive = edit.activeLayer?.uid === layer.uid;
              return (
                <div
                  key={layer.uid}
                  className="flex"
                  style={{ height: ROW_H, background: isActive ? 'rgba(0,245,255,0.05)' : undefined }}
                  data-testid="timeline-track"
                >
                  <button
                    type="button"
                    onClick={() => edit.selectLayer(layer)}
                    className="flex shrink-0 items-center gap-1.5 border-b border-r border-white/[0.06] px-2 text-left"
                    style={{ width: NAME_COL, color: isActive ? ACCENT : '#cbd5e1' }}
                    title={layer.name}
                  >
                    <LayerTypeIcon type={layer.type} size={12} />
                    <span className="min-w-0 flex-1 truncate text-[11px]">{layer.name}</span>
                    {layer.keyframes.length > 0 && (
                      <span className="font-mono text-[9px] text-slate-500">{layer.keyframes.length}</span>
                    )}
                  </button>
                  <div
                    className="relative min-w-0 flex-1 border-b border-white/[0.06]"
                    style={{ touchAction: 'none', cursor: 'col-resize' }}
                    onPointerDown={(event) => onLanePointerDown(event, layer)}
                    onPointerMove={moveScrub}
                    onPointerUp={endScrub}
                    onPointerCancel={endScrub}
                  >
                    {getClipBars(layer.anim, pageDuration).map((bar) => {
                      const palette = CLIP_STYLE[bar.section];
                      const draggable = bar.section !== 'loop';
                      const selected = isActive && selectedBar?.uid === layer.uid && selectedBar.section === bar.section;
                      return (
                        <div
                          key={bar.section}
                          role="button"
                          tabIndex={0}
                          aria-label={`${bar.label} ${bar.section} clip, ${bar.start.toFixed(2)}s to ${bar.end.toFixed(2)}s`}
                          aria-pressed={selected}
                          data-testid={`timeline-clip-${bar.section}`}
                          data-selected={selected}
                          onPointerDown={(event) => onBarDown(event, layer, bar)}
                          onPointerMove={onBarMove}
                          onPointerUp={onBarUp}
                          onPointerCancel={onBarUp}
                          onKeyDown={(event) => onBarKey(event, layer, bar)}
                          className="absolute top-1/2 flex h-[18px] -translate-y-1/2 items-center overflow-hidden rounded-[5px] outline-none backdrop-blur-[2px] focus-visible:ring-1 focus-visible:ring-white/60"
                          style={{
                            ...barBox(bar.start, bar.end),
                            background: palette.bg,
                            border: `1px solid ${selected ? palette.text : palette.border}`,
                            boxShadow: selected ? `0 0 0 1px ${palette.glow}, 0 0 10px ${palette.glow}` : 'inset 0 1px 0 rgba(255,255,255,0.08)',
                            color: palette.text,
                            cursor: draggable ? 'grab' : 'pointer',
                            touchAction: 'none',
                            zIndex: selected ? 4 : bar.section === 'loop' ? 0 : 1,
                          }}
                        >
                          {draggable && (
                            <span data-handle="start" className="absolute inset-y-0 left-0 w-[6px] cursor-ew-resize bg-white/20 transition-colors hover:bg-white/55" />
                          )}
                          <span className="pointer-events-none min-w-0 flex-1 truncate px-2 text-[10px] font-medium leading-none">
                            {bar.label}
                          </span>
                          {draggable && (
                            <span data-handle="end" className="absolute inset-y-0 right-0 w-[6px] cursor-ew-resize bg-white/20 transition-colors hover:bg-white/55" />
                          )}
                        </div>
                      );
                    })}
                    {layer.keyframes.map((frame) => {
                      const selected = selectedKeyframe?.id === frame.id && selectedLayer?.uid === layer.uid;
                      return (
                        <button
                          key={frame.id}
                          type="button"
                          onPointerDown={(event) => onKeyframeDown(event, layer, frame.id, frame.time)}
                          onPointerMove={onKeyframeMove}
                          onPointerUp={onKeyframeUp}
                          onPointerCancel={onKeyframeUp}
                          onKeyDown={(event) => {
                            if (event.key === 'Delete' || event.key === 'Backspace') {
                              event.preventDefault();
                              event.stopPropagation();
                              if (selected) edit.deleteKeyframe();
                            }
                          }}
                          aria-label={`Keyframe at ${formatTime(frame.time)}`}
                          aria-pressed={selected}
                          data-testid="timeline-keyframe"
                          data-selected={selected}
                          className="absolute top-1/2 flex h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center outline-none active:cursor-grabbing"
                          style={{ left: pct(frame.time), touchAction: 'none', zIndex: selected ? 5 : 2 }}
                        >
                          <Diamond selected={selected} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}

          {/* Audio track (Phase 4A): one optional row at the bottom */}
          {audioTrack && (
            <div className="sticky bottom-0 z-20" style={{ background: '#0d1117' }}>
              <AudioTimelineRow track={audioTrack} duration={duration} nameCol={NAME_COL} rowHeight={AUDIO_ROW_H} />
            </div>
          )}

          {/* Snap guide while a bar latches onto a neighbour's edge */}
          {snapGuide !== null && (
            <div
              className="pointer-events-none absolute bottom-0 top-0 z-[25] w-px"
              style={{
                left: `calc(${NAME_COL}px + (100% - ${NAME_COL}px) * ${Math.min(1, Math.max(0, snapGuide / duration))})`,
                background: 'rgba(255,255,255,0.55)',
              }}
              data-testid="timeline-snap-guide"
            />
          )}

          {/* Playhead */}
          <div
            className="pointer-events-none absolute bottom-0 top-0 z-30"
            style={{ left: `calc(${NAME_COL}px + (100% - ${NAME_COL}px) * ${Math.min(1, Math.max(0, time / duration))})` }}
            data-testid="timeline-playhead"
          >
            <div className="absolute -left-[5px] top-0 h-0 w-0" style={{ borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: `7px solid ${ACCENT}` }} />
            <div className="absolute -left-px top-0 h-full w-px" style={{ background: ACCENT, boxShadow: '0 0 6px rgba(0,245,255,0.6)' }} />
          </div>
        </div>
      </div>

      {readout && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 rounded-md border border-white/15 bg-[#0d1117]/90 px-2 py-1 font-mono text-[10px] text-slate-100 shadow-lg backdrop-blur"
          style={{ left: readout.x, top: Math.max(8, readout.y - 34) }}
          data-testid="timeline-clip-readout"
        >
          {readout.text}
        </div>
      )}
    </div>
  );
}
