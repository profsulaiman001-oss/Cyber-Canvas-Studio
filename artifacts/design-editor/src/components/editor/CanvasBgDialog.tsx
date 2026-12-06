import { useCallback, useEffect, useRef, useState } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import { Pipette, FlipHorizontal2, Trash2, Plus } from 'lucide-react';
import { useEditor, CanvasBgConfig } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { TRANSPARENT_CHECKERBOARD_BACKGROUND } from '@/lib/canvasBackground';
import ColorPicker from './ColorPicker';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import {
  ColorHistory,
  GradientBar,
  GradientPreview,
  readColorHistory,
  recentEntryKey,
  saveColorHistory,
  type FillMode,
  type RecentColorEntry,
  type Stop,
} from './ColorStudioPanel';
import {
  DEFAULT_GRADIENT_STOPS,
  flipStops,
  insertStop,
  moveStop,
  normalizeStops,
  removeStop,
  setStopColor,
} from '@/lib/gradientUtils';

export interface BackgroundEyedropperContext {
  mode: FillMode;
  selectedStop: number;
}

interface CanvasBgDialogProps {
  controller: CanvasController;
  eyedropperActive: boolean;
  onEyedropper: (context: BackgroundEyedropperContext) => void;
  sampledColor?: string | null;
  sampledColorCommitted?: string | null;
}

const DEFAULT_STOPS: Stop[] = DEFAULT_GRADIENT_STOPS;

function normalizeConfig(config: CanvasBgConfig): CanvasBgConfig {
  return {
    type: config.type ?? 'solid',
    color: config.color ?? '#ffffff',
    gradientType: config.gradientType ?? 'linear',
    // Always sorted + clamped: the store never holds out-of-order stops.
    gradientStops: normalizeStops(config.gradientStops),
    gradientAngle: config.gradientAngle ?? 0,
    gradientOrigin: {
      x: config.gradientOrigin?.x ?? 0.5,
      y: config.gradientOrigin?.y ?? 0.5,
    },
    radialRadius: config.radialRadius ?? 540,
  };
}

function Tab({ active, onClick, children }: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-1 py-2 rounded-xl text-xs capitalize font-medium transition-all"
      style={{
        background: active ? 'rgba(0,245,255,0.15)' : 'rgba(255,255,255,0.04)',
        color: active ? '#00F5FF' : '#9ca3af',
        border: `1px solid ${active ? '#00F5FF' : 'rgba(255,255,255,0.08)'}`,
      }}
    >
      {children}
    </button>
  );
}

function backgroundEntry(config: CanvasBgConfig): RecentColorEntry | null {
  if (config.type === 'solid') {
    return { kind: 'solid', color: config.color };
  }
  if (config.type !== 'gradient') return null;
  return {
    kind: 'gradient',
    mode: config.gradientType,
    stops: config.gradientStops.map((stop) => ({ ...stop })),
    angle: config.gradientAngle,
    origin: { ...config.gradientOrigin },
    radialRadius: config.radialRadius,
  };
}

export default function CanvasBgDialog({
  controller,
  eyedropperActive,
  onEyedropper,
  sampledColor,
  sampledColorCommitted,
}: CanvasBgDialogProps) {
  const { state, dispatch } = useEditor();
  const isOpen = state.activePanel === 'canvasBg';
  // The editor store is the single source of truth. `cfgRef` mirrors it and is
  // advanced synchronously on every edit so rapid drag events never build on a
  // stale render; there is no separate local copy to drift out of sync.
  const cfg = normalizeConfig(state.canvasBg);
  const cfgRef = useRef<CanvasBgConfig>(cfg);
  const lastStoreRef = useRef(state.canvasBg);
  if (lastStoreRef.current !== state.canvasBg) {
    lastStoreRef.current = state.canvasBg;
    cfgRef.current = cfg;
  }
  const [colorHistory, setColorHistory] = useState<RecentColorEntry[]>(readColorHistory);
  const [selectedStopRaw, setSelectedStopRaw] = useState(0);
  const selectedStopRef = useRef(0);
  const selectedStop = Math.max(0, Math.min(selectedStopRaw, cfg.gradientStops.length - 1));
  const eyedropperReturnContextRef = useRef<BackgroundEyedropperContext | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setSelectedStop = useCallback((index: number) => {
    selectedStopRef.current = index;
    setSelectedStopRaw(index);
  }, []);

  useEffect(() => () => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
  }, []);

  // DesignEditor already writes the sampled colour into the store + canvas.
  // The dialog only restores which stop was focused when sampling started.
  useEffect(() => {
    if (!sampledColor) return;
    const context = eyedropperReturnContextRef.current;
    if (!context) return;
    setSelectedStop(context.selectedStop);
    eyedropperReturnContextRef.current = null;
  }, [sampledColor, setSelectedStop]);

  useEffect(() => {
    if (!sampledColorCommitted) return;
    setColorHistory((previous) => {
      const entry: RecentColorEntry = { kind: 'solid', color: sampledColorCommitted };
      const next = [entry, ...previous.filter((candidate) => recentEntryKey(candidate) !== recentEntryKey(entry))].slice(0, 8);
      saveColorHistory(next);
      return next;
    });
  }, [sampledColorCommitted]);

  /** Store + canvas background updated together, synchronously. */
  const preview = useCallback((next: CanvasBgConfig, live = false) => {
    const safeNext = normalizeConfig(next);
    cfgRef.current = safeNext;
    dispatch({ type: 'SET_CANVAS_BG', payload: safeNext });
    controller.setCanvasBackground(safeNext);
    if (live) {
      // Continuous gestures collapse into one undo step once they settle.
      if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null;
        controller.commitChange();
      }, 350);
    } else {
      controller.commitChange();
    }
  }, [controller, dispatch]);

  const pushHistory = useCallback((entry: RecentColorEntry) => {
    setColorHistory((previous) => {
      const next = [entry, ...previous.filter((candidate) => recentEntryKey(candidate) !== recentEntryKey(entry))].slice(0, 8);
      saveColorHistory(next);
      return next;
    });
  }, []);

  const applyCurrent = useCallback(() => {
    const safeNext = normalizeConfig(cfgRef.current);
    const entry = backgroundEntry(safeNext);
    if (entry?.kind === 'gradient') {
      const stop = safeNext.gradientStops[selectedStopRef.current] ?? safeNext.gradientStops[0];
      if (stop) pushHistory({ kind: 'solid', color: stop.color });
    }
    if (entry) pushHistory(entry);
    if (commitTimerRef.current) { clearTimeout(commitTimerRef.current); commitTimerRef.current = null; }
    controller.commitChange();
  }, [controller, pushHistory]);

  const handleHistoryPick = useCallback((entry: RecentColorEntry) => {
    const current = cfgRef.current;
    if (entry.kind === 'solid') {
      const color = entry.color ?? '#00F5FF';
      const next = current.type === 'gradient'
        ? { ...current, gradientStops: setStopColor(current.gradientStops, selectedStopRef.current, color) }
        : { ...current, type: 'solid' as const, color };
      preview(next);
    } else if (entry.mode && entry.stops?.length) {
      preview({
        ...current,
        type: 'gradient',
        gradientType: entry.mode,
        gradientStops: normalizeStops(entry.stops),
        gradientAngle: entry.angle ?? current.gradientAngle,
        gradientOrigin: entry.origin ? { ...entry.origin } : current.gradientOrigin,
        radialRadius: entry.radialRadius ?? current.radialRadius,
      });
      setSelectedStop(0);
    }
    pushHistory(entry);
  }, [preview, pushHistory, setSelectedStop]);

  const setType = (type: CanvasBgConfig['type']) => {
    const current = cfgRef.current;
    if (type === 'gradient') {
      preview({ ...current, type, gradientStops: current.gradientStops.length >= 2 ? current.gradientStops : DEFAULT_STOPS });
    } else {
      preview({ ...current, type });
    }
  };

  const setGradientType = (gradientType: CanvasBgConfig['gradientType']) => {
    preview({ ...cfgRef.current, type: 'gradient', gradientType });
  };

  const handleMoveStop = useCallback((index: number, offset: number): number => {
    const current = cfgRef.current;
    const moved = moveStop(current.gradientStops, index, offset);
    setSelectedStop(moved.index);
    preview({ ...current, gradientStops: moved.stops }, true);
    return moved.index;
  }, [preview, setSelectedStop]);

  const handleAddStop = useCallback((offset: number) => {
    const current = cfgRef.current;
    const added = insertStop(current.gradientStops, offset);
    setSelectedStop(added.index);
    preview({ ...current, gradientStops: added.stops });
  }, [preview, setSelectedStop]);

  const handleDeleteStop = useCallback(() => {
    const current = cfgRef.current;
    if (current.gradientStops.length <= 2) return;
    const removed = removeStop(current.gradientStops, selectedStopRef.current);
    setSelectedStop(removed.index);
    preview({ ...current, gradientStops: removed.stops });
  }, [preview, setSelectedStop]);

  const handleStopColorChange = useCallback((color: string) => {
    const current = cfgRef.current;
    preview({
      ...current,
      gradientStops: setStopColor(current.gradientStops, selectedStopRef.current, color),
    }, true);
  }, [preview]);

  const handleFlip = useCallback(() => {
    const current = cfgRef.current;
    const flipped = flipStops(current.gradientStops, selectedStopRef.current);
    setSelectedStop(flipped.index);
    preview({ ...current, gradientStops: flipped.stops });
  }, [preview, setSelectedStop]);

  const currentStopColor = cfg.gradientStops[selectedStop]?.color ?? '#00F5FF';
  const isGradient = cfg.type === 'gradient';

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={{ maxHeight: '90vh', background: '#11141A', border: 'none', overflowY: 'auto' }}
        data-testid="canvas-background-panel"
      >
        <SheetHeader className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between" style={{ paddingRight: '2.75rem' }}>
            <SheetTitle className="text-sm font-semibold">Canvas Background</SheetTitle>
            <button
              type="button"
              onClick={() => {
                const context = {
                  mode: isGradient ? cfg.gradientType : 'solid',
                  selectedStop,
                } satisfies BackgroundEyedropperContext;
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
          <div className="flex gap-1.5">
            <Tab active={cfg.type === 'transparent'} onClick={() => setType('transparent')}>Transparent</Tab>
            <Tab active={cfg.type === 'solid'} onClick={() => setType('solid')}>Solid</Tab>
            <Tab active={cfg.type === 'gradient'} onClick={() => setType('gradient')}>Gradient</Tab>
          </div>

          {cfg.type === 'transparent' && (
            <div
              className="rounded-2xl overflow-hidden border border-border"
              style={{ height: 178, background: TRANSPARENT_CHECKERBOARD_BACKGROUND }}
            />
          )}

          {cfg.type === 'solid' && (
            <>
              <ColorPicker value={cfg.color} onChange={(color) => preview({ ...cfgRef.current, color }, true)} showAlpha />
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

          {isGradient && (
            <>
              <div className="flex gap-1.5">
                {(['linear', 'radial', 'angular'] as const).map((mode) => (
                  <Tab
                    key={mode}
                    active={cfg.gradientType === mode}
                    onClick={() => setGradientType(mode)}
                  >
                    {mode}
                  </Tab>
                ))}
              </div>

              <GradientBar
                stops={cfg.gradientStops}
                selectedIdx={selectedStop}
                onSelectStop={setSelectedStop}
                onMoveStop={handleMoveStop}
                onAddStop={handleAddStop}
              />

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground flex-1">
                  Stop {selectedStop + 1} / {cfg.gradientStops.length}
                </span>
                <button
                  type="button"
                  onClick={handleFlip}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs"
                  style={{ background: 'rgba(255,255,255,0.05)', color: '#9ca3af', border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  <FlipHorizontal2 size={13} />
                  Flip
                </button>
                <button
                  type="button"
                  onClick={() => handleAddStop(0.5)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs"
                  style={{ background: 'rgba(0,245,255,0.08)', color: '#00F5FF', border: '1px solid rgba(0,245,255,0.25)' }}
                >
                  <Plus size={13} />
                  Add Stop
                </button>
                <button
                  type="button"
                  onClick={handleDeleteStop}
                  disabled={cfg.gradientStops.length <= 2}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs disabled:opacity-30"
                  style={{ background: 'rgba(239,68,68,0.08)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}
                >
                  <Trash2 size={13} />
                </button>
              </div>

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
                mode={cfg.gradientType}
                stops={cfg.gradientStops}
                angle={cfg.gradientAngle}
                origin={cfg.gradientOrigin}
                radialRadius={cfg.radialRadius}
                refSize={state.canvasSize}
                onAngleChange={(angle) => preview({ ...cfgRef.current, gradientAngle: angle }, true)}
                onOriginChange={(origin) => preview({ ...cfgRef.current, gradientOrigin: origin }, true)}
              />

              {cfg.gradientType === 'angular' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Sweep start</span>
                    <span className="text-xs text-primary font-medium">{Math.round(cfg.gradientAngle)}°</span>
                  </div>
                  <Slider
                    min={0}
                    max={360}
                    step={1}
                    value={[cfg.gradientAngle]}
                    onValueChange={([value]) => preview({ ...cfgRef.current, gradientAngle: value }, true)}
                    className="w-full"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>0°</span>
                    <span>360°</span>
                  </div>
                </div>
              )}

              {cfg.gradientType === 'radial' && (
                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span className="text-xs text-muted-foreground">Radial Radius</span>
                    <span className="text-xs text-muted-foreground">{Math.round(cfg.radialRadius)}px</span>
                  </div>
                  <Slider
                    min={20}
                    max={1200}
                    step={5}
                    value={[cfg.radialRadius]}
                    onValueChange={([value]) => preview({ ...cfgRef.current, radialRadius: value }, true)}
                    className="w-full"
                  />
                </div>
              )}
            </>
          )}

          <Button
            type="button"
            onClick={applyCurrent}
            className="w-full rounded-xl py-3 text-sm font-semibold"
            style={{
              background: 'linear-gradient(135deg, rgba(0,245,255,0.95), rgba(123,47,255,0.95))',
              color: '#061016',
              border: '1px solid rgba(0,245,255,0.75)',
              boxShadow: '0 0 18px rgba(0,245,255,0.2)',
            }}
            data-testid="apply-background-button"
          >
            Apply Background
          </Button>
          <p className="text-center text-[10px] text-muted-foreground -mt-2">
            Live preview updates immediately; Apply saves this background to Recent.
          </p>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}