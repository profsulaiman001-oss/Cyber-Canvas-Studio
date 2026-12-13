import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import { Pipette, FlipHorizontal2, Trash2, Plus, ImagePlus, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useEditor, CanvasBgConfig } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import {
  BACKGROUND_IMAGE_ACCEPT,
  TRANSPARENT_CHECKERBOARD_BACKGROUND,
  UPLOADED_BG_ID,
  prepareBackgroundImage,
} from '@/lib/canvasBackground';
import {
  CANVAS_BG_PRESETS,
  CANVAS_BG_PRESET_GROUPS,
  getCanvasBgPresetThumb,
  presetRenderSize,
  renderCanvasBgPreset,
  type CanvasBgPreset,
} from '@/data/canvasBackgroundPresets';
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
    imageId: config.imageId,
    imageName: config.imageName,
    imageFit: config.imageFit === 'contain' ? 'contain' : 'cover',
  };
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Preset thumbnail card. The thumbnail is painted lazily, only once the card nears the viewport. */
const PresetCard = memo(function PresetCard({
  preset,
  active,
  busy,
  disabled,
  onPick,
}: {
  preset: CanvasBgPreset;
  active: boolean;
  busy: boolean;
  disabled: boolean;
  onPick: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || thumb) return;
    let timer = 0;
    const paint = () => {
      // A tick later so opening the panel is never blocked by thumbnail painting.
      timer = window.setTimeout(() => setThumb(getCanvasBgPresetThumb(preset.id)), 0);
    };
    if (typeof IntersectionObserver === 'undefined') {
      paint();
      return () => window.clearTimeout(timer);
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); paint(); }
    }, { rootMargin: '120px' });
    io.observe(el);
    return () => { io.disconnect(); window.clearTimeout(timer); };
  }, [preset.id, thumb]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onPick(preset.id)}
      disabled={disabled}
      aria-label={`Use ${preset.name} as canvas background`}
      aria-pressed={active}
      data-testid={`canvas-bg-preset-${preset.id}`}
      className="flex min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-left transition-transform active:scale-95 disabled:opacity-60"
      style={{
        background: active ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${active || busy ? '#00F5FF' : 'rgba(255,255,255,0.08)'}`,
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span className="relative block w-full overflow-hidden rounded-lg" style={{ aspectRatio: '4 / 3', background: '#161B22' }}>
        {thumb && (
          <img src={thumb} alt="" draggable={false} decoding="async" className="h-full w-full select-none object-cover" aria-hidden="true" />
        )}
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(13,17,23,0.6)' }}>
            <Loader2 size={18} className="animate-spin" style={{ color: '#00F5FF' }} />
          </span>
        )}
      </span>
      <span
        className="block w-full break-words text-[10px] font-medium leading-tight"
        style={{ color: active ? '#00F5FF' : '#c9d1d9', minHeight: '2.5em' }}
      >
        {preset.name}
      </span>
    </button>
  );
});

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
  const { toast } = useToast();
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
  // The Image tab can be open before any image has been applied.
  const [imageTabOpen, setImageTabOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasSizeRef = useRef(state.canvasSize);
  canvasSizeRef.current = state.canvasSize;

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

  useEffect(() => {
    if (!isOpen) setImageTabOpen(false);
  }, [isOpen]);

  /** Bake a preset at the artboard's aspect ratio (<= 2048px) and place it as the background. */
  const applyPreset = useCallback(async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await nextFrame();
      const { width, height } = presetRenderSize(canvasSizeRef.current.width, canvasSizeRef.current.height);
      const bitmap = renderCanvasBgPreset(id, width, height);
      if (!bitmap) throw new Error('This background could not be rendered.');
      const ok = await controller.setCanvasBackgroundImage(bitmap.toDataURL('image/jpeg', 0.92), {
        id,
        fit: 'cover',
        color: cfgRef.current.color,
      });
      if (!ok) throw new Error('This background could not be applied.');
      preview({ ...cfgRef.current, type: 'image', imageId: id, imageName: undefined, imageFit: 'cover' });
    } catch (error) {
      toast({ title: 'Background failed', description: error instanceof Error ? error.message : 'Something went wrong.', variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  }, [busyId, controller, preview, toast]);

  const handleFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setBusyId(UPLOADED_BG_ID);
    try {
      const prepared = await prepareBackgroundImage(file);
      const ok = await controller.setCanvasBackgroundImage(prepared.dataUrl, {
        id: UPLOADED_BG_ID,
        fit: 'cover',
        color: cfgRef.current.color,
      });
      if (!ok) throw new Error('That image could not be applied.');
      preview({ ...cfgRef.current, type: 'image', imageId: UPLOADED_BG_ID, imageName: prepared.name, imageFit: 'cover' });
    } catch (error) {
      toast({ title: 'Image not applied', description: error instanceof Error ? error.message : 'Something went wrong.', variant: 'destructive' });
    } finally {
      setBusyId(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [controller, preview, toast]);

  const setType = (type: CanvasBgConfig['type']) => {
    setImageTabOpen(false);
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
  const showImageTab = imageTabOpen || cfg.type === 'image';
  const hasImage = cfg.type === 'image';
  const isUpload = hasImage && cfg.imageId === UPLOADED_BG_ID;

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
            {!showImageTab && <button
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
            </button>}
          </div>
        </SheetHeader>

        <div className="px-4 space-y-4 pb-10">
          <div className="flex gap-1.5">
            <Tab active={!showImageTab && cfg.type === 'transparent'} onClick={() => setType('transparent')}>Transparent</Tab>
            <Tab active={!showImageTab && cfg.type === 'solid'} onClick={() => setType('solid')}>Solid</Tab>
            <Tab active={!showImageTab && cfg.type === 'gradient'} onClick={() => setType('gradient')}>Gradient</Tab>
            <Tab active={showImageTab} onClick={() => setImageTabOpen(true)}>Image</Tab>
          </div>

          {showImageTab && (
            <div className="space-y-4" data-testid="canvas-bg-image-section">
              <input
                ref={fileInputRef}
                type="file"
                accept={BACKGROUND_IMAGE_ACCEPT}
                className="hidden"
                data-testid="canvas-bg-file-input"
                onChange={(event) => { void handleFile(event.target.files?.[0]); }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busyId !== null}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-xs font-semibold disabled:opacity-60"
                style={{ background: 'rgba(0,245,255,0.08)', color: '#00F5FF', border: '1px solid rgba(0,245,255,0.35)', touchAction: 'manipulation' }}
                data-testid="canvas-bg-upload-button"
              >
                {busyId === UPLOADED_BG_ID ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
                <span>{busyId === UPLOADED_BG_ID ? 'Applying…' : 'Upload / Pick Image From Device'}</span>
              </button>
              <p className="text-[10px] leading-snug text-muted-foreground">JPG, PNG or WebP from your gallery or files. Large photos are optimised to 2048px.</p>

              {hasImage && (
                <div className="space-y-3 rounded-xl p-3" style={{ background: '#161B22', border: '1px solid rgba(255,255,255,0.08)' }}>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 break-words text-xs font-medium" style={{ color: '#c9d1d9' }}>
                      {isUpload
                        ? `Photo: ${cfg.imageName ?? 'Uploaded image'}`
                        : (CANVAS_BG_PRESETS.find((p) => p.id === cfg.imageId)?.name ?? 'Image background')}
                    </span>
                    <button
                      type="button"
                      onClick={() => preview({ ...cfgRef.current, type: 'solid' })}
                      className="flex flex-shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs"
                      style={{ background: 'rgba(239,68,68,0.08)', color: '#f87171', border: '1px solid rgba(239,68,68,0.25)' }}
                      data-testid="canvas-bg-clear-image"
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
                  </div>
                  {isUpload && (
                    <>
                      <div className="flex gap-1.5">
                        <Tab active={cfg.imageFit === 'cover'} onClick={() => preview({ ...cfgRef.current, imageFit: 'cover' })}>Fill</Tab>
                        <Tab active={cfg.imageFit === 'contain'} onClick={() => preview({ ...cfgRef.current, imageFit: 'contain' })}>Fit</Tab>
                      </div>
                      {cfg.imageFit === 'contain' && (
                        <>
                          <p className="text-[10px] text-muted-foreground">Colour behind the image</p>
                          <ColorPicker value={cfg.color} onChange={(color) => preview({ ...cfgRef.current, color }, true)} />
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {CANVAS_BG_PRESET_GROUPS.map((group) => (
                <section key={group.id}>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{group.label}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {CANVAS_BG_PRESETS.filter((p) => p.group === group.id).map((preset) => (
                      <PresetCard
                        key={preset.id}
                        preset={preset}
                        active={hasImage && cfg.imageId === preset.id}
                        busy={busyId === preset.id}
                        disabled={busyId !== null}
                        onPick={applyPreset}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {!showImageTab && cfg.type === 'transparent' && (
            <div
              className="rounded-2xl overflow-hidden border border-border"
              style={{ height: 178, background: TRANSPARENT_CHECKERBOARD_BACKGROUND }}
            />
          )}

          {!showImageTab && cfg.type === 'solid' && (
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

          {!showImageTab && isGradient && (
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
              background: 'linear-gradient(135deg, #00F5FF 0%, #0066FF 100%)',
              color: '#061018',
              border: '1px solid rgba(0,245,255,0.75)',
              boxShadow: '0 0 18px rgba(0,245,255,0.2)',
            }}
            data-testid="apply-background-button"
          >
            Apply Background
          </Button>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}