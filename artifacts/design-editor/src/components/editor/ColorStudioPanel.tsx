import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Separator } from '@/components/ui/separator';
import { Pipette, FlipHorizontal2, Trash2, Plus, Move, RotateCw } from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import ColorPicker from './ColorPicker';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import {
  DEFAULT_GRADIENT_STOPS,
  cssStopList,
  flipStops,
  insertStop,
  moveStop,
  normalizeStops,
  removeStop,
  setStopColor,
} from '@/lib/gradientUtils';

export interface Stop { offset: number; color: string }
export type FillMode = 'solid' | 'linear' | 'radial' | 'angular';

export interface RecentColorEntry {
  kind: 'solid' | 'gradient';
  color?: string;
  mode?: Exclude<FillMode, 'solid'>;
  stops?: Stop[];
  radialRadius?: number;
  angle?: number;
  origin?: { x: number; y: number };
}

export interface ColorStudioEyedropperContext {
  mode: FillMode;
  selectedStop: number;
}

interface ColorStudioProps {
  controller: CanvasController;
  eyedropperActive: boolean;
  onEyedropper: (context: ColorStudioEyedropperContext) => void;
  sampledColor?: string | null;
  sampledColorCommitted?: string | null;
}

export function recentEntryKey(entry: RecentColorEntry): string {
  if (entry.kind === 'solid') return `solid:${(entry.color ?? '').toLowerCase()}`;
  return JSON.stringify({
    kind: entry.kind,
    mode: entry.mode,
    stops: (entry.stops ?? [])
      .slice()
      .sort((a, b) => a.offset - b.offset)
      .map((stop) => ({
        offset: Number(stop.offset.toFixed(4)),
        color: stop.color.toLowerCase(),
      })),
    radialRadius: entry.radialRadius ?? null,
    angle: entry.angle == null ? null : Number(entry.angle.toFixed(2)),
    origin: entry.origin
      ? { x: Number(entry.origin.x.toFixed(4)), y: Number(entry.origin.y.toFixed(4)) }
      : null,
  });
}

export function readColorHistory(): RecentColorEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem('cs_color_history') || '[]');
    if (!Array.isArray(stored)) return [];
    // Migrate the previous string[] format without discarding colors users
    // already saved before gradient history was introduced.
    return stored
      .map((entry): RecentColorEntry | null => {
        if (typeof entry === 'string' && entry.trim()) {
          return { kind: 'solid', color: entry };
        }
        if (!entry || typeof entry !== 'object') return null;
        const candidate = entry as Partial<RecentColorEntry>;
        if (candidate.kind === 'solid' && typeof candidate.color === 'string') {
          return { kind: 'solid', color: candidate.color };
        }
        if (
          candidate.kind === 'gradient'
          && (candidate.mode === 'linear' || candidate.mode === 'radial' || candidate.mode === 'angular')
          && Array.isArray(candidate.stops)
        ) {
          return {
            kind: 'gradient',
            mode: candidate.mode,
            stops: candidate.stops
              .filter((stop): stop is Stop => !!stop && typeof stop.offset === 'number' && typeof stop.color === 'string')
              .map((stop) => ({ offset: stop.offset, color: stop.color })),
            radialRadius: typeof candidate.radialRadius === 'number' ? candidate.radialRadius : undefined,
            angle: typeof candidate.angle === 'number' ? candidate.angle : undefined,
            origin: candidate.origin && typeof candidate.origin.x === 'number' && typeof candidate.origin.y === 'number'
              ? { x: candidate.origin.x, y: candidate.origin.y }
              : undefined,
          };
        }
        return null;
      })
      .filter((entry): entry is RecentColorEntry => entry !== null)
      .filter((entry, index, all) => {
        const key = recentEntryKey(entry);
        return all.findIndex((candidate) => recentEntryKey(candidate) === key) === index;
      })
      .slice(0, 8);
  } catch {
    return [];
  }
}
export function saveColorHistory(h: RecentColorEntry[]) {
  try { localStorage.setItem('cs_color_history', JSON.stringify(h)); } catch { /* ignore */ }
}

/* ─── Gradient bar with individually draggable stop markers ─── */
export function GradientBar({
  stops, selectedIdx, onSelectStop, onMoveStop, onAddStop,
}: {
  stops: Stop[];
  selectedIdx: number;
  onSelectStop: (i: number) => void;
  /** Must return the stop's NEW index: stops re-sort as they pass each other. */
  onMoveStop: (i: number, offset: number) => number | void;
  onAddStop: (offset: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ index: number; grab: number; pointerId: number } | null>(null);
  const onMoveRef = useRef(onMoveStop);
  const stopsRef = useRef(stops);
  onMoveRef.current = onMoveStop;
  stopsRef.current = stops;

  const gradCSS = `linear-gradient(to right, ${cssStopList(stops)})`;

  const getBarOffset = useCallback((clientX: number): number => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      const next = onMoveRef.current(drag.index, getBarOffset(event.clientX) + drag.grab);
      if (typeof next === 'number') drag.index = next;
    };
    const onUp = (event: PointerEvent) => {
      if (dragRef.current && event.pointerId === dragRef.current.pointerId) dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [getBarOffset]);

  const beginDrag = (event: React.PointerEvent, index: number) => {
    const stop = stopsRef.current[index];
    if (!stop) return;
    onSelectStop(index);
    // Keep the grab point so the marker does not jump to the pointer centre.
    dragRef.current = { index, grab: stop.offset - getBarOffset(event.clientX), pointerId: event.pointerId };
  };

  const handleBarPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const offset = getBarOffset(event.clientX);
    let nearestIdx = -1; let nearestDist = Infinity;
    stopsRef.current.forEach((s, i) => {
      const d = Math.abs(s.offset - offset);
      if (d < 0.06 && d < nearestDist) { nearestDist = d; nearestIdx = i; }
    });
    if (nearestIdx >= 0) {
      beginDrag(event, nearestIdx);
    } else {
      onAddStop(offset);
    }
  };

  const handleStopPointerDown = (event: React.PointerEvent, idx: number) => {
    event.preventDefault();
    event.stopPropagation();
    beginDrag(event, idx);
  };

  return (
    <div className="relative select-none" style={{ paddingBottom: 36 }}>
      <div
        ref={barRef}
        className="h-10 rounded-xl w-full"
        data-testid="gradient-stop-bar"
        style={{
          backgroundImage: `${gradCSS}, repeating-conic-gradient(#888 0% 25%, #bbb 0% 50%)`,
          backgroundSize: '100% 100%, 16px 16px',
          backgroundPosition: 'center, 0 0',
          border: '1px solid rgba(255,255,255,0.12)',
          cursor: 'crosshair',
          touchAction: 'none',
        }}
        onPointerDown={handleBarPointerDown}
      />
      {stops.map((stop, i) => (
        <div
          key={i}
          className="absolute flex flex-col items-center"
          style={{
            left: `${stop.offset * 100}%`,
            top: 42,
            transform: 'translateX(-50%)',
            cursor: 'ew-resize',
            touchAction: 'none',
            zIndex: selectedIdx === i ? 2 : 1,
          }}
          onPointerDown={(e) => handleStopPointerDown(e, i)}
        >
          <div style={{
            width: 0, height: 0,
            borderLeft: '5px solid transparent',
            borderRight: '5px solid transparent',
            borderBottom: `7px solid ${selectedIdx === i ? '#00F5FF' : 'rgba(255,255,255,0.4)'}`,
          }} />
          <div style={{
            width: 18, height: 18,
            backgroundImage: `linear-gradient(${stop.color}, ${stop.color}), repeating-conic-gradient(#888 0% 25%, #bbb 0% 50%)`,
            backgroundSize: '100% 100%, 8px 8px',
            border: `2.5px solid ${selectedIdx === i ? '#00F5FF' : 'rgba(255,255,255,0.3)'}`,
            borderRadius: 4,
            boxShadow: selectedIdx === i ? '0 0 0 1.5px rgba(0,245,255,0.35)' : 'none',
          }} />
        </div>
      ))}
    </div>
  );
}

/* ─── CSS that mirrors what Fabric draws for the same gradient ─── */
export function gradientCss(
  mode: 'linear' | 'radial' | 'angular',
  stops: Stop[],
  angle: number,
  origin: { x: number; y: number },
  radialRadius: number | null | undefined,
  refSize: { width: number; height: number },
): string {
  const stopCss = cssStopList(stops);
  const ox = (origin.x * 100).toFixed(2);
  const oy = (origin.y * 100).toFixed(2);
  // Fabric 0° = left→right, clockwise; CSS 0° = up, clockwise.
  const cssAngle = (angle + 90) % 360;
  if (mode === 'angular') return `conic-gradient(from ${cssAngle}deg at ${ox}% ${oy}%, ${stopCss})`;
  if (mode === 'radial') {
    const r = radialRadius && radialRadius > 0 ? radialRadius : Math.max(refSize.width, refSize.height) / 2;
    // Percent radii are relative to the preview box, whose aspect ratio equals
    // the target's, so this is the same circle Fabric draws (r2 in pixels).
    const rx = (r / Math.max(1, refSize.width)) * 100;
    const ry = (r / Math.max(1, refSize.height)) * 100;
    return `radial-gradient(ellipse ${rx.toFixed(3)}% ${ry.toFixed(3)}% at ${ox}% ${oy}%, ${stopCss})`;
  }
  return `linear-gradient(${cssAngle}deg, ${stopCss})`;
}

/* ─── Large live gradient preview with draggable origin + direction handles ─── */
export function GradientPreview({
  mode,
  stops,
  angle,
  origin,
  radialRadius,
  refSize,
  onAngleChange,
  onOriginChange,
}: {
  mode: 'linear' | 'radial' | 'angular';
  stops: Stop[];
  angle: number;
  origin: { x: number; y: number };
  /** Radial radius in target pixels (same unit Fabric uses). */
  radialRadius?: number | null;
  /** Pixel size of the object / canvas the gradient is applied to. */
  refSize?: { width: number; height: number };
  onAngleChange: (angle: number) => void;
  onOriginChange: (origin: { x: number; y: number }) => void;
}) {
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<'angle' | 'origin' | null>(null);
  const latest = useRef({ origin, onAngleChange, onOriginChange });
  latest.current = { origin, onAngleChange, onOriginChange };

  const size = refSize && refSize.width > 0 && refSize.height > 0 ? refSize : { width: 1, height: 1 };
  // Full-width rectangular preview: the box always fills the available width, with
  // its proportions loosely following the target (clamped so it stays a wide rectangle).
  const aspect = Math.max(1.6, Math.min(2.6, size.width / size.height));
  const previewSize = { width: aspect * 100, height: 100 };
  const previewScale = previewSize.width / size.width;
  const previewRadius = radialRadius && radialRadius > 0 ? radialRadius * previewScale : null;
  const background = gradientCss(mode, stops, angle, origin, previewRadius, previewSize);
  const radians = (angle * Math.PI) / 180;
  const handleLength = 42;
  const angleHandleStyle = {
    left: `calc(${origin.x * 100}% + ${Math.cos(radians) * handleLength}px)`,
    top: `calc(${origin.y * 100}% + ${Math.sin(radians) * handleLength}px)`,
  };

  const updateFromPointer = useCallback((clientX: number, clientY: number) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const current = latest.current;
    if (dragRef.current === 'origin') {
      current.onOriginChange({
        x: Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width)),
        y: Math.max(0.08, Math.min(0.92, (clientY - rect.top) / rect.height)),
      });
      return;
    }
    if (dragRef.current === 'angle') {
      const ox = rect.left + current.origin.x * rect.width;
      const oy = rect.top + current.origin.y * rect.height;
      // Convert to the target's own aspect so the angle matches what is drawn.
      const nextAngle = (Math.atan2((clientY - oy) / rect.height, (clientX - ox) / rect.width) * 180) / Math.PI;
      current.onAngleChange((nextAngle + 360) % 360);
    }
  }, []);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (dragRef.current) updateFromPointer(event.clientX, event.clientY);
    };
    const onPointerUp = () => { dragRef.current = null; };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [updateFromPointer]);

  const startDrag = (kind: 'angle' | 'origin') => (event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = kind;
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-primary uppercase tracking-wider font-semibold">Live Preview</p>
        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
          {mode === 'angular' ? <RotateCw size={11} /> : <Move size={11} />}
          {mode === 'angular' ? 'Sweep' : 'Direction'}
        </span>
      </div>
      <div
        ref={previewRef}
        data-testid="gradient-live-preview"
        className="relative w-full overflow-hidden rounded-xl"
        style={{
          aspectRatio: `${aspect}`,
          backgroundImage: `${background}, repeating-conic-gradient(#888 0% 25%, #bbb 0% 50%)`,
          backgroundSize: '100% 100%, 20px 20px',
          border: '1px solid rgba(255,255,255,0.16)',
          boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.15), 0 12px 30px rgba(0,0,0,0.18)',
          touchAction: 'none',
        }}
        onPointerDown={(event) => updateFromPointer(event.clientX, event.clientY)}
      >
        <div
          aria-hidden="true"
          className="absolute pointer-events-none"
          style={{
            left: `${origin.x * 100}%`,
            top: `${origin.y * 100}%`,
            width: handleLength,
            height: 2,
            background: 'rgba(255,255,255,0.82)',
            transformOrigin: '0 50%',
            transform: `rotate(${angle}deg)`,
            boxShadow: '0 0 8px rgba(0,0,0,0.45)',
          }}
        />
        <button
          type="button"
          aria-label="Drag to change gradient direction"
          className="absolute z-10 rounded-full"
          style={{
            ...angleHandleStyle,
            width: 18,
            height: 18,
            transform: 'translate(-50%, -50%)',
            background: '#11141A',
            border: '2px solid #fff',
            boxShadow: '0 0 0 3px rgba(0,245,255,0.5), 0 2px 8px rgba(0,0,0,0.4)',
            cursor: 'crosshair',
            touchAction: 'none',
          }}
          onPointerDown={startDrag('angle')}
        />
        <button
          type="button"
          aria-label="Drag to change gradient origin"
          className="absolute z-10 rounded-full flex items-center justify-center"
          style={{
            left: `${origin.x * 100}%`,
            top: `${origin.y * 100}%`,
            width: 24,
            height: 24,
            transform: 'translate(-50%, -50%)',
            background: 'rgba(17,20,26,0.88)',
            border: '2px solid #00F5FF',
            boxShadow: '0 0 12px rgba(0,245,255,0.55)',
            cursor: 'move',
            touchAction: 'none',
          }}
          onPointerDown={startDrag('origin')}
        >
          <span className="block w-1.5 h-1.5 rounded-full bg-white" />
        </button>
        <span className="absolute bottom-2 left-2 rounded-md px-2 py-1 text-[10px] font-medium text-white/80 bg-black/25 backdrop-blur-sm">
          {Math.round(angle)}°
        </span>
      </div>
    </div>
  );
}

/* ─── Recent-color history swatches ─── */
export function ColorHistory({ history, label, onPick }: {
  history: RecentColorEntry[];
  label: string;
  onPick: (entry: RecentColorEntry) => void;
}) {
  if (!history.length) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {history.map((entry) => {
          const isGradient = entry.kind === 'gradient';
          const stops = entry.stops ?? [];
          const stopCss = stops.length >= 2 ? cssStopList(stops) : '';
          const background = !isGradient || !stopCss
            ? `linear-gradient(${entry.color ?? '#888'}, ${entry.color ?? '#888'})`
            : entry.mode === 'radial'
              ? `radial-gradient(circle, ${stopCss})`
              : entry.mode === 'angular'
                ? `conic-gradient(${stopCss})`
                : `linear-gradient(135deg, ${stopCss})`;
          const title = isGradient
            ? `${entry.mode} gradient`
            : (entry.color ?? '').toUpperCase();
          return (
          <button
            key={recentEntryKey(entry)}
            type="button"
            title={title}
            aria-label={`Apply recent ${title}`}
            onClick={() => onPick(entry)}
            className="rounded-md border border-border hover:scale-110 transition-transform"
            style={{
              width: 24,
              height: 24,
              backgroundImage: `${background}, repeating-conic-gradient(#888 0% 25%, #bbb 0% 50%)`,
              backgroundSize: '100% 100%, 8px 8px',
              flexShrink: 0,
            }}
          />
          );
        })}
      </div>
    </div>
  );
}

/* ─── Main Color Studio Panel ─── */
export default function ColorStudioPanel({
  controller,
  eyedropperActive,
  onEyedropper,
  sampledColor,
  sampledColorCommitted,
}: ColorStudioProps) {
  const { state, dispatch } = useEditor();
  const isOpen = state.activePanel === 'colorStudio';
  const obj = controller.selectedObject;

  /*
   * Single source of truth for everything this panel edits. It lives in ONE
   * object mirrored by a ref, so rapid pointer / touch events always build on
   * the latest stops instead of a stale render closure. The same object feeds
   * the stop bar, the live preview, the stop picker and Fabric.
   */
  interface GradState {
    mode: FillMode;
    solid: string;
    stops: Stop[];
    selected: number;
    radius: number;
    angle: number;
    origin: { x: number; y: number };
  }
  const [grad, setGradState] = useState<GradState>(() => ({
    mode: 'solid',
    solid: '#00F5FF',
    stops: DEFAULT_GRADIENT_STOPS.map((stop) => ({ ...stop })),
    selected: 0,
    radius: 200,
    angle: 0,
    origin: { x: 0.5, y: 0.5 },
  }));
  const gradRef = useRef(grad);
  const { mode: fillMode, solid: solidColor, stops, selected: selectedStop, radius: radialRadius, angle: gradientAngle, origin: gradientOrigin } = grad;

  /** Updates state + ref together, without touching the canvas. */
  const patchGrad = useCallback((patch: Partial<GradState>): GradState => {
    const next = { ...gradRef.current, ...patch };
    next.selected = Math.max(0, Math.min(next.selected, next.stops.length - 1));
    gradRef.current = next;
    setGradState(next);
    return next;
  }, []);

  const [colorHistory, setColorHistory] = useState<RecentColorEntry[]>(readColorHistory);
  const eyedropperReturnContextRef = useRef<ColorStudioEyedropperContext | null>(null);
  const appliedSampledColorRef = useRef<string | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushHistory = useCallback((entry: RecentColorEntry) => {
    setColorHistory((prev) => {
      const key = recentEntryKey(entry);
      const deduped = [entry, ...prev.filter((candidate) => recentEntryKey(candidate) !== key)].slice(0, 8);
      saveColorHistory(deduped);
      return deduped;
    });
  }, []);

  useEffect(() => () => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
  }, []);

  useEffect(() => {
    if (!sampledColor) {
      appliedSampledColorRef.current = null;
      return;
    }

    const returnContext = eyedropperReturnContextRef.current;
    // ColorStudio and Canvas Background share the sampled-color prop. Only
    // consume a sample when this panel captured the Color Studio context that
    // initiated the eyedropper session.
    if (!returnContext || appliedSampledColorRef.current === sampledColor) return;
    appliedSampledColorRef.current = sampledColor;

    // DesignEditor already wrote the sampled colour onto the canvas object;
    // mirror it into the panel state without re-applying it.
    const current = gradRef.current;
    if (returnContext.mode === 'solid') {
      patchGrad({ mode: 'solid', solid: sampledColor });
    } else {
      patchGrad({
        mode: returnContext.mode,
        selected: returnContext.selectedStop,
        stops: setStopColor(current.stops, returnContext.selectedStop, sampledColor),
      });
    }
  }, [sampledColor, patchGrad]);

  useEffect(() => {
    if (!sampledColorCommitted) return;
    pushHistory({ kind: 'solid', color: sampledColorCommitted });
  }, [sampledColorCommitted, pushHistory]);

  useEffect(() => {
    if (!isOpen || !obj) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fill = obj.fill as any;
    const storedGradient = obj as typeof obj & {
      _gradientConfig?: {
        type?: 'linear' | 'radial' | 'angular';
        stops?: Stop[];
        radialRadius?: number | null;
        angleDeg?: number;
        origin?: { x: number; y: number };
      };
    };
    const config = storedGradient._gradientConfig;
    const returnContext = eyedropperReturnContextRef.current;
    if (config?.type) {
      const gradientType = returnContext && returnContext.mode !== 'solid' ? returnContext.mode : config.type;
      const nextStops = config.stops?.length ? normalizeStops(config.stops) : gradRef.current.stops;
      patchGrad({
        mode: gradientType,
        stops: nextStops,
        radius: typeof config.radialRadius === 'number' ? config.radialRadius : gradRef.current.radius,
        angle: typeof config.angleDeg === 'number' ? config.angleDeg : gradRef.current.angle,
        origin: config.origin ? { ...config.origin } : gradRef.current.origin,
        selected: returnContext ? returnContext.selectedStop : gradRef.current.selected,
      });
      if (returnContext) eyedropperReturnContextRef.current = null;
      return;
    }
    if (typeof fill === 'string') {
      patchGrad({ mode: 'solid', solid: fill });
    } else if (fill && typeof fill === 'object') {
      const gt: string = fill.type ?? '';
      if (gt === 'linear' || gt === 'radial') {
        const patch: Partial<GradState> = { mode: gt as 'linear' | 'radial' };
        const cs: Stop[] = (fill.colorStops ?? []).map((s: Stop) => ({ offset: s.offset, color: s.color }));
        if (cs.length >= 2) patch.stops = normalizeStops(cs);
        if (gt === 'radial' && fill.coords?.r2 > 0) patch.radius = fill.coords.r2;
        patchGrad(patch);
      }
    }
    if (returnContext) {
      patchGrad({ mode: returnContext.mode, selected: returnContext.selectedStop });
      eyedropperReturnContextRef.current = null;
    }
  }, [isOpen, obj, patchGrad]);

  const pushFill = useCallback((next: GradState, commit: boolean) => {
    if (!obj) return;
    try {
      if (next.mode === 'solid') {
        obj.set('fill', next.solid);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        delete (obj as any)._gradientConfig;
        controller.getCanvas()?.renderAll();
        controller.syncObjects();
      } else {
        controller.applyGradientFill(
          obj, next.mode, next.stops, next.radius, next.angle, next.origin, commit,
        );
      }
    } catch {
      // Keep a malformed color or a Fabric renderer edge case from locking the
      // modal. The last valid fill remains on the object.
    }
  }, [obj, controller]);

  /**
   * Applies a change everywhere at once (state, ref, canvas object).
   * `live` edits come from continuous gestures (dragging, sliders, picker):
   * they render immediately and collapse into ONE undo step shortly after the
   * gesture stops. Discrete edits (add/remove/flip/mode) commit immediately.
   */
  const update = useCallback((patch: Partial<GradState>, live = false): GradState => {
    const next = patchGrad(patch);
    pushFill(next, !live);
    if (live) {
      if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null;
        controller.commitChange();
      }, 350);
    }
    return next;
  }, [patchGrad, pushFill, controller]);

  const handleSolidChange = useCallback((color: string) => {
    update({ solid: color, mode: 'solid' }, true);
  }, [update]);

  const handleHistoryPick = useCallback((entry: RecentColorEntry) => {
    const current = gradRef.current;
    if (entry.kind === 'solid') {
      const color = entry.color ?? '#00F5FF';
      if (current.mode === 'solid') {
        update({ solid: color });
      } else {
        update({ stops: setStopColor(current.stops, current.selected, color) });
      }
    } else if (entry.mode && entry.stops?.length) {
      update({
        mode: entry.mode,
        stops: normalizeStops(entry.stops),
        selected: 0,
        radius: typeof entry.radialRadius === 'number' ? entry.radialRadius : current.radius,
        angle: typeof entry.angle === 'number' ? entry.angle : current.angle,
        origin: entry.origin ? { ...entry.origin } : current.origin,
      });
    }
    // Selecting a recent swatch is itself an explicit preset action.
    pushHistory(entry);
    controller.commitChange();
  }, [update, pushHistory, controller]);

  const handleStopColorChange = useCallback((color: string) => {
    const current = gradRef.current;
    update({ stops: setStopColor(current.stops, current.selected, color) }, true);
  }, [update]);

  const handleSelectStop = useCallback((index: number) => {
    if (!gradRef.current.stops[index]) return;
    // The picker value is derived from stops[selected].color below. Do not
    // copy the previous stop or global solid color into the newly focused stop.
    patchGrad({ selected: index });
  }, [patchGrad]);

  const handleMoveStop = useCallback((idx: number, offset: number): number => {
    const moved = moveStop(gradRef.current.stops, idx, offset);
    update({ stops: moved.stops, selected: moved.index }, true);
    return moved.index;
  }, [update]);

  const handleAddStop = useCallback((offset: number) => {
    const added = insertStop(gradRef.current.stops, offset);
    update({ stops: added.stops, selected: added.index });
  }, [update]);

  const handleDeleteStop = useCallback(() => {
    const current = gradRef.current;
    if (current.stops.length <= 2) return;
    const removed = removeStop(current.stops, current.selected);
    update({ stops: removed.stops, selected: removed.index });
  }, [update]);

  const handleFlip = useCallback(() => {
    const current = gradRef.current;
    const flipped = flipStops(current.stops, current.selected);
    update({ stops: flipped.stops, selected: flipped.index });
  }, [update]);

  const handleModeChange = useCallback((mode: FillMode) => {
    update({ mode });
  }, [update]);

  const handleRadiusChange = useCallback((r: number) => {
    update({ radius: r }, true);
  }, [update]);

  const handleAngleChange = useCallback((angle: number) => {
    update({ angle }, true);
  }, [update]);

  const handleOriginChange = useCallback((origin: { x: number; y: number }) => {
    update({ origin }, true);
  }, [update]);

  const currentRecentEntry = useCallback((): RecentColorEntry => (
    fillMode === 'solid'
      ? { kind: 'solid', color: solidColor }
      : {
          kind: 'gradient',
          mode: fillMode,
          stops: stops.map((stop) => ({ ...stop })),
          radialRadius,
          angle: gradientAngle,
          origin: { ...gradientOrigin },
        }
  ), [fillMode, solidColor, stops, radialRadius, gradientAngle, gradientOrigin]);

  const currentStopColor = stops[selectedStop]?.color ?? '#00F5FF';

  const handleApplyColor = useCallback(() => {
    const entry = currentRecentEntry();
    if (entry.kind === 'gradient') {
      // Applying a stop is also a deliberate solid-color action, while the
      // complete gradient is retained as a reusable Recent Gradient preset.
      pushHistory({ kind: 'solid', color: currentStopColor });
    }
    pushHistory(entry);
    // Live edits are previewed immediately; Apply creates the undo/history
    // boundary and marks the current canvas state as an intentional change.
    if (commitTimerRef.current) { clearTimeout(commitTimerRef.current); commitTimerRef.current = null; }
    controller.commitChange();
  }, [controller, currentRecentEntry, currentStopColor, pushHistory]);

  const previewRefSize = useMemo(() => ({
    width: Math.max(1, Number(obj?.width) || 100),
    height: Math.max(1, Number(obj?.height) || 100),
  }), [obj, obj?.width, obj?.height]);

  const isGradient = fillMode !== 'solid';

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={{ maxHeight: '90vh', background: '#11141A', border: 'none', overflowY: 'auto' }}
        data-testid="color-studio-panel"
      >
        {/* ── Header: title left, eyedropper right with explicit gap from Sheet's close button ── */}
        <SheetHeader className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between" style={{ paddingRight: '2.75rem' }}>
            <SheetTitle className="text-sm font-semibold">Color Studio</SheetTitle>
            <button
              onClick={() => {
                const context = { mode: fillMode, selectedStop: gradRef.current.selected };
                eyedropperReturnContextRef.current = context;
                onEyedropper(context);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex-shrink-0"
              style={{
                background: eyedropperActive ? 'rgba(255,215,0,0.15)' : 'rgba(255,255,255,0.06)',
                color: eyedropperActive ? '#FFD700' : '#9ca3af',
                border: `1px solid ${eyedropperActive ? 'rgba(255,215,0,0.4)' : 'rgba(255,255,255,0.1)'}`,
              }}
            >
              <Pipette size={13} />
              <span>Eyedropper</span>
            </button>
          </div>
        </SheetHeader>

        <div className="px-4 space-y-4 pb-10">

          {/* Fill mode tabs */}
          <div className="flex gap-1.5">
            {(['solid', 'linear', 'radial', 'angular'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => handleModeChange(mode)}
                className="flex-1 py-2 rounded-xl text-xs capitalize font-medium transition-all"
                style={{
                  background: fillMode === mode ? 'rgba(0,245,255,0.15)' : 'rgba(255,255,255,0.04)',
                  color: fillMode === mode ? '#00F5FF' : '#9ca3af',
                  border: `1px solid ${fillMode === mode ? '#00F5FF' : 'rgba(255,255,255,0.08)'}`,
                }}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* ── Solid mode ── */}
          {fillMode === 'solid' && (
            <>
              <ColorPicker value={solidColor} onChange={handleSolidChange} showAlpha />
              <ColorHistory
                history={colorHistory.filter((entry) => entry.kind === 'solid')}
                label="Recent Colors"
                onPick={handleHistoryPick}
              />
              <ColorHistory
                history={colorHistory.filter((entry) => entry.kind === 'gradient')}
                label="Recent Gradients"
                onPick={handleHistoryPick}
              />
            </>
          )}

          {/* ── Gradient mode ── */}
          {isGradient && (
            <>
              <GradientBar
                stops={stops}
                selectedIdx={selectedStop}
                onSelectStop={handleSelectStop}
                onMoveStop={handleMoveStop}
                onAddStop={handleAddStop}
              />

              {/* Stop toolbar */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground flex-1">
                  Stop {selectedStop + 1} / {stops.length}
                </span>
                <button
                  onClick={handleFlip}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all"
                  style={{ background: 'rgba(255,255,255,0.05)', color: '#9ca3af', border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  <FlipHorizontal2 size={13} />
                  Flip
                </button>
                <button
                  onClick={() => handleAddStop(0.5)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all"
                  style={{ background: 'rgba(0,245,255,0.08)', color: '#00F5FF', border: '1px solid rgba(0,245,255,0.25)' }}
                >
                  <Plus size={13} />
                  Add Stop
                </button>
                <button
                  onClick={handleDeleteStop}
                  disabled={stops.length <= 2}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all disabled:opacity-30"
                  style={{ background: 'rgba(239,68,68,0.08)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <Separator />

              <p className="text-xs font-semibold text-primary uppercase tracking-wider">
                Stop {selectedStop + 1} — Color
              </p>
              <ColorPicker value={currentStopColor} onChange={handleStopColorChange} showAlpha />
              <ColorHistory
                history={colorHistory.filter((entry) => entry.kind === 'solid')}
                label="Recent Colors"
                onPick={handleHistoryPick}
              />
              <ColorHistory
                history={colorHistory.filter((entry) => entry.kind === 'gradient')}
                label="Recent Gradients"
                onPick={handleHistoryPick}
              />

              <GradientPreview
                mode={fillMode}
                stops={stops}
                angle={gradientAngle}
                origin={gradientOrigin}
                radialRadius={radialRadius}
                refSize={previewRefSize}
                onAngleChange={handleAngleChange}
                onOriginChange={handleOriginChange}
              />

              {fillMode === 'angular' && (
                <>
                  <Separator />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Sweep start</span>
                      <span className="text-xs text-primary font-medium">{Math.round(gradientAngle)}°</span>
                    </div>
                    <Slider
                      min={0}
                      max={360}
                      step={1}
                      value={[gradientAngle]}
                      onValueChange={([value]) => handleAngleChange(value)}
                      className="w-full"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>0°</span>
                      <span>360°</span>
                    </div>
                  </div>
                </>
              )}

              {fillMode === 'radial' && (
                <>
                  <Separator />
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className="text-xs text-muted-foreground">Radial Radius</span>
                      <span className="text-xs text-muted-foreground">{radialRadius}px</span>
                    </div>
                    <Slider
                      min={20} max={800} step={5}
                      value={[radialRadius]}
                      onValueChange={([v]) => handleRadiusChange(v)}
                      className="w-full"
                    />
                  </div>
                </>
              )}
            </>
          )}

          {!obj && (
            <p className="text-xs text-muted-foreground text-center py-4">
              Select a shape or text on the canvas to apply colors.
            </p>
          )}

          <div className="pt-2 pb-1">
            <button
              type="button"
              onClick={handleApplyColor}
              disabled={!obj}
              className="w-full rounded-xl py-3 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background: obj
                  ? 'linear-gradient(135deg, rgba(0,245,255,0.95), rgba(123,47,255,0.95))'
                  : 'rgba(255,255,255,0.08)',
                color: obj ? '#061016' : '#9ca3af',
                border: `1px solid ${obj ? 'rgba(0,245,255,0.75)' : 'rgba(255,255,255,0.1)'}`,
                boxShadow: obj ? '0 0 18px rgba(0,245,255,0.2)' : 'none',
              }}
              data-testid="apply-color-button"
            >
              Apply Color
            </button>
          </div>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
