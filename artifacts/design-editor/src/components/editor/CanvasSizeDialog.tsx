import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeftRight, Link2, Link2Off } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  CANVAS_UNITS,
  DPI_OPTIONS,
  formatLength,
  formatSize,
  pxToUnit,
  unitToPx,
  type CanvasUnit,
} from '@/lib/units';

interface CanvasSizeDialogProps {
  controller: CanvasController;
}

const PRESETS = [
  { label: 'Instagram Post', w: 1080, h: 1080 },
  { label: 'Instagram Story', w: 1080, h: 1920 },
  { label: 'Twitter/X Banner', w: 1500, h: 500 },
  { label: 'Facebook Cover', w: 820, h: 312 },
  { label: 'YouTube Thumbnail', w: 1280, h: 720 },
  { label: 'A4 Portrait', w: 2480, h: 3508 },
  { label: 'A4 Landscape', w: 3508, h: 2480 },
  { label: 'Custom', w: 0, h: 0 },
];

function MobileCanvasSizeDialog({ controller }: CanvasSizeDialogProps) {
  const { state, dispatch } = useEditor();
  const isOpen = state.activePanel === 'canvasSize';

  const [width, setWidth] = useState(String(state.canvasSize.width));
  const [height, setHeight] = useState(String(state.canvasSize.height));
  const [selectedPreset, setSelectedPreset] = useState('Custom');

  // Re-sync the fields each time the dialog opens so they always show the real
  // artboard size (it can change via project load, undo or the other layout).
  useEffect(() => {
    if (!isOpen) return;
    const { width: w, height: h } = state.canvasSize;
    setWidth(String(w));
    setHeight(String(h));
    setSelectedPreset(PRESETS.find((p) => p.w === w && p.h === h)?.label ?? 'Custom');
  }, [isOpen, state.canvasSize]);

  const applyPreset = (preset: typeof PRESETS[0]) => {
    if (preset.w > 0) {
      setWidth(String(preset.w));
      setHeight(String(preset.h));
    }
    setSelectedPreset(preset.label);
  };

  const handleApply = () => {
    const w = parseInt(width) || 1080;
    const h = parseInt(height) || 1080;
    controller.setCanvasSize(w, h);
    dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: w, height: h } });
    dispatch({ type: 'CLOSE_PANEL' });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <DialogContent
        className="max-w-xs mx-auto rounded-2xl"
        style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.15)' }}
        data-testid="canvas-size-dialog"
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Canvas Size</DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => applyPreset(p)}
                data-testid={`preset-${p.label.replace(/\s+/g, '-').toLowerCase()}`}
                className="text-left px-2 py-1.5 rounded-lg text-xs transition-all"
                style={{
                  background: selectedPreset === p.label ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                  border: selectedPreset === p.label ? '1px solid rgba(0,245,255,0.4)' : '1px solid transparent',
                  color: selectedPreset === p.label ? '#00F5FF' : '#9ca3af',
                }}
              >
                <div className="font-medium">{p.label}</div>
                {p.w > 0 && <div className="text-[10px] opacity-70">{p.w}×{p.h}</div>}
              </button>
            ))}
          </div>

          <div className="flex gap-2 items-end">
            <div className="flex-1 space-y-1">
              <Label className="text-xs text-muted-foreground">Width (px)</Label>
              <Input
                type="number"
                value={width}
                onChange={(e) => { setWidth(e.target.value); setSelectedPreset('Custom'); }}
                className="h-8 text-xs"
                data-testid="input-canvas-width"
              />
            </div>
            <span className="text-muted-foreground mb-2">×</span>
            <div className="flex-1 space-y-1">
              <Label className="text-xs text-muted-foreground">Height (px)</Label>
              <Input
                type="number"
                value={height}
                onChange={(e) => { setHeight(e.target.value); setSelectedPreset('Custom'); }}
                className="h-8 text-xs"
                data-testid="input-canvas-height"
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleApply} className="w-full" data-testid="button-apply-size">
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


/* ─────────────────────────── Desktop studio dialog ─────────────────────────── */

type Unit = CanvasUnit;
type ResizeMode = 'canvas' | 'scale';
type Category = 'Social' | 'Print' | 'Custom';

const MIN_PX = 1;
const MAX_PX = 16384;
const ACCENT = '#00F5FF';
/** Quick bleed toggle: 3 mm on every side. */
const BLEED_MM = 3;

const CATEGORIES: readonly Category[] = ['Social', 'Print', 'Custom'];
const PRESET_CATEGORIES: Record<Category, string[]> = {
  Social: ['Instagram Post', 'Instagram Story', 'Twitter/X Banner', 'Facebook Cover', 'YouTube Thumbnail'],
  Print: ['A4 Portrait', 'A4 Landscape'],
  Custom: ['Custom'],
};

const categoryOf = (label: string): Category =>
  CATEGORIES.find((c) => PRESET_CATEGORIES[c].includes(label)) ?? 'Custom';

const clampPx = (px: number) => Math.min(MAX_PX, Math.max(MIN_PX, Math.round(px)));
const parseField = (str: string): number | null => {
  const v = parseFloat(str.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};
const matchPreset = (w: number, h: number) =>
  PRESETS.find((p) => p.w > 0 && p.w === w && p.h === h)?.label ?? 'Custom';

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'rgba(156,163,175,0.8)' }}>
      {children}
    </div>
  );
}

function Segmented<T extends string | number>({
  value, options, onChange, label, testId, format, isDisabled,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label: string;
  testId: string;
  format?: (v: T) => string;
  isDisabled?: (v: T) => boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-lg p-0.5"
      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
    >
      {options.map((o) => {
        const on = o === value;
        const disabled = isDisabled?.(o) ?? false;
        return (
          <button
            key={String(o)}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o)}
            data-testid={`${testId}-${o}`}
            className="h-7 flex-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              background: on ? 'rgba(0,245,255,0.14)' : 'transparent',
              color: on ? ACCENT : '#9ca3af',
              boxShadow: on ? 'inset 0 0 0 1px rgba(0,245,255,0.4)' : undefined,
            }}
          >
            {format ? format(o) : String(o)}
          </button>
        );
      })}
    </div>
  );
}

function DesktopCanvasSizeDialog({ controller }: CanvasSizeDialogProps) {
  const { state, dispatch } = useEditor();
  // The desktop modal has its own open flag, so opening / closing it never
  // changes `activePanel` and the right dock keeps showing whatever it had.
  const isOpen = state.canvasSizeOpen;
  const multiPage = state.pages.length > 1;

  // Canvas pixels are the source of truth; the text fields are just a view in
  // the chosen unit, so toggling units never accumulates rounding drift.
  const [pxW, setPxW] = useState(state.canvasSize.width);
  const [pxH, setPxH] = useState(state.canvasSize.height);
  const [unit, setUnit] = useState<Unit>(state.canvasUnit);
  const [dpi, setDpi] = useState<number>(state.canvasDpi);
  const [wStr, setWStr] = useState(formatLength(state.canvasSize.width, state.canvasUnit, state.canvasDpi));
  const [hStr, setHStr] = useState(formatLength(state.canvasSize.height, state.canvasUnit, state.canvasDpi));
  const [locked, setLocked] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState('Custom');
  const [category, setCategory] = useState<Category>('Social');
  const [resizeMode, setResizeMode] = useState<ResizeMode>('canvas');
  const [bleed, setBleed] = useState(false);
  const ratioRef = useRef(state.canvasSize.width / state.canvasSize.height);
  const widthInputRef = useRef<HTMLInputElement>(null);

  // Bleed in whole pixels at the chosen DPI, per side.
  const bleedPx = Math.max(1, Math.round(unitToPx(BLEED_MM, 'mm', dpi)));
  const bleedTotal = bleed ? bleedPx * 2 : 0;

  const loadFromDocument = () => {
    const { width: w, height: h } = state.canvasSize;
    const label = matchPreset(w, h);
    setUnit(state.canvasUnit);
    setDpi(state.canvasDpi);
    setPxW(w);
    setPxH(h);
    setWStr(formatLength(w, state.canvasUnit, state.canvasDpi));
    setHStr(formatLength(h, state.canvasUnit, state.canvasDpi));
    ratioRef.current = w / h;
    setSelectedPreset(label);
    setCategory(label === 'Custom' ? 'Social' : categoryOf(label));
    setBleed(false);
    setResizeMode('canvas');
    setLocked(false);
  };

  // Re-sync every time the modal opens so it always reflects the real document
  // (it can change via project load, tab switch, undo or the other layout).
  useEffect(() => {
    if (!isOpen) return;
    loadFromDocument();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, state.canvasSize, state.canvasUnit, state.canvasDpi]);

  const setDims = (w: number, h: number, nextUnit = unit, nextDpi = dpi) => {
    setPxW(w);
    setPxH(h);
    setWStr(formatLength(w, nextUnit, nextDpi));
    setHStr(formatLength(h, nextUnit, nextDpi));
  };

  const trimMatch = (w: number, h: number) => matchPreset(w - bleedTotal, h - bleedTotal);

  const applyPreset = (label: string) => {
    const preset = PRESETS.find((p) => p.label === label);
    setSelectedPreset(label);
    if (!preset || preset.w <= 0) {
      widthInputRef.current?.focus();
      widthInputRef.current?.select();
      return;
    }
    const w = clampPx(preset.w + bleedTotal);
    const h = clampPx(preset.h + bleedTotal);
    setDims(w, h);
    ratioRef.current = w / h;
  };

  const changeCategory = (next: Category) => {
    setCategory(next);
    if (next === 'Custom') applyPreset('Custom');
  };

  const changeUnit = (next: Unit) => {
    setUnit(next);
    setWStr(formatLength(pxW, next, dpi));
    setHStr(formatLength(pxH, next, dpi));
  };

  const changeDpi = (next: number) => {
    setDpi(next);
    if (unit === 'px') return; // pixels are unaffected; DPI only changes the print readout
    // Physical units: keep the physical size and resample the pixel dimensions.
    const wv = parseField(wStr);
    const hv = parseField(hStr);
    const w = wv ? clampPx(unitToPx(wv, unit, next)) : pxW;
    const h = hv ? clampPx(unitToPx(hv, unit, next)) : pxH;
    setPxW(w);
    setPxH(h);
    setWStr(formatLength(w, unit, next));
    setHStr(formatLength(h, unit, next));
    ratioRef.current = w / h;
    setSelectedPreset(trimMatch(w, h));
  };

  const editWidth = (str: string) => {
    setWStr(str);
    const v = parseField(str);
    if (v === null) return;
    const w = clampPx(unitToPx(v, unit, dpi));
    setPxW(w);
    if (locked) {
      const h = clampPx(w / ratioRef.current);
      setPxH(h);
      setHStr(formatLength(h, unit, dpi));
      setSelectedPreset(trimMatch(w, h));
    } else {
      setSelectedPreset(trimMatch(w, pxH));
      ratioRef.current = w / pxH;
    }
  };

  const editHeight = (str: string) => {
    setHStr(str);
    const v = parseField(str);
    if (v === null) return;
    const h = clampPx(unitToPx(v, unit, dpi));
    setPxH(h);
    if (locked) {
      const w = clampPx(h * ratioRef.current);
      setPxW(w);
      setWStr(formatLength(w, unit, dpi));
      setSelectedPreset(trimMatch(w, h));
    } else {
      setSelectedPreset(trimMatch(pxW, h));
      ratioRef.current = pxW / h;
    }
  };

  const swap = () => {
    setDims(pxH, pxW);
    ratioRef.current = pxH / pxW;
    setSelectedPreset(trimMatch(pxH, pxW));
  };

  const toggleLock = () => {
    if (!locked) ratioRef.current = pxW / pxH;
    setLocked(!locked);
  };

  const toggleBleed = (on: boolean) => {
    if (on === bleed) return;
    const delta = bleedPx * 2;
    const w = clampPx(on ? pxW + delta : pxW - delta);
    const h = clampPx(on ? pxH + delta : pxH - delta);
    setBleed(on);
    setDims(w, h);
    ratioRef.current = w / h;
  };

  const wValid = parseField(wStr) !== null;
  const hValid = parseField(hStr) !== null;
  const canApply = wValid && hValid && pxW >= MIN_PX && pxH >= MIN_PX;
  const clamped =
    (wValid && unitToPx(parseField(wStr)!, unit, dpi) > MAX_PX) ||
    (hValid && unitToPx(parseField(hStr)!, unit, dpi) > MAX_PX);

  /**
   * "Scale Layers": positions follow each axis, sizes follow the smaller axis
   * factor so layers keep their proportions. Uses the live canvas and the
   * controller's own undo / change hooks (no separate state).
   */
  const scaleLayers = (fromW: number, fromH: number, toW: number, toH: number) => {
    const canvas = controller.getCanvas();
    if (!canvas || fromW <= 0 || fromH <= 0) return;
    canvas.discardActiveObject();
    const sx = toW / fromW;
    const sy = toH / fromH;
    const f = Math.min(sx, sy);
    canvas.getObjects().forEach((obj) => {
      obj.set({
        left: (obj.left ?? 0) * sx,
        top: (obj.top ?? 0) * sy,
        scaleX: (obj.scaleX ?? 1) * f,
        scaleY: (obj.scaleY ?? 1) * f,
      });
      obj.setCoords();
    });
    canvas.requestRenderAll();
    controller.pushUndoNow();
  };

  const handleApply = () => {
    if (!canApply) return;
    const prev = state.canvasSize;
    const sizeChanged = pxW !== prev.width || pxH !== prev.height;
    const unitsChanged = unit !== state.canvasUnit || dpi !== state.canvasDpi;
    const scaling = sizeChanged && resizeMode === 'scale' && !multiPage;
    if (scaling) scaleLayers(prev.width, prev.height, pxW, pxH);
    controller.setCanvasSize(pxW, pxH);
    dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: pxW, height: pxH } });
    dispatch({ type: 'SET_CANVAS_UNITS', payload: { unit, dpi } });
    if ((sizeChanged || unitsChanged) && !scaling) dispatch({ type: 'SET_DIRTY', payload: true });
    dispatch({ type: 'CLOSE_CANVAS_SIZE' });
  };

  const handleClose = () => dispatch({ type: 'CLOSE_CANVAS_SIZE' });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); handleApply(); }
  };

  const normalizeFields = () => {
    setWStr(formatLength(pxW, unit, dpi));
    setHStr(formatLength(pxH, unit, dpi));
  };

  const preview = useMemo(() => {
    const box = 56;
    const r = pxW / pxH;
    return r >= 1 ? { w: box, h: Math.max(6, box / r) } : { w: Math.max(6, box * r), h: box };
  }, [pxW, pxH]);

  const physical = (px: number, u: 'in' | 'mm' | 'cm') => parseFloat(pxToUnit(px, u, dpi).toFixed(u === 'in' ? 2 : 1));

  const inputStyle = (valid: boolean) => ({
    background: '#0d1117',
    border: `1px solid ${valid ? 'rgba(255,255,255,0.1)' : 'rgba(248,113,113,0.7)'}`,
    color: '#e5e7eb',
  });

  const visiblePresets = PRESET_CATEGORIES[category]
    .map((label) => PRESETS.find((x) => x.label === label))
    .filter((p): p is (typeof PRESETS)[number] => !!p);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        className="flex w-[92vw] max-w-4xl max-h-[84dvh] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-4xl sm:rounded-2xl"
        style={{
          background: '#0d1117',
          border: '1px solid rgba(0,242,254,0.22)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,242,254,0.06)',
        }}
        data-testid="canvas-size-dialog"
      >
        {/* Pinned header (the built-in × sits at its right edge) */}
        <DialogHeader
          className="shrink-0 space-y-0.5 py-3.5 pl-5 pr-12 text-left"
          style={{ background: '#11141A', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
          data-testid="canvas-size-header"
        >
          <DialogTitle className="text-sm font-semibold tracking-wide">Canvas Size</DialogTitle>
          <DialogDescription className="text-xs" style={{ color: '#9ca3af' }}>
            Current artboard: {formatSize(state.canvasSize.width, state.canvasSize.height, state.canvasUnit, state.canvasDpi)}
            {state.canvasUnit !== 'px' ? ` (${state.canvasSize.width} × ${state.canvasSize.height} px)` : ''}
          </DialogDescription>
        </DialogHeader>

        {/* Body: 2-column split on desktop; scrolls inside the modal on very short windows */}
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="canvas-size-body">
          <div className="grid grid-cols-1 md:grid-cols-2">
            {/* Left: category pills + compact preset grid */}
            <div className="space-y-3 p-4 md:border-r" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
              <div role="tablist" aria-label="Preset categories" className="flex gap-1.5">
                {CATEGORIES.map((c) => {
                  const on = category === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => changeCategory(c)}
                      data-testid={`category-${c.toLowerCase()}`}
                      className="h-7 rounded-full px-3.5 text-xs font-medium transition-colors"
                      style={{
                        background: on ? 'rgba(0,245,255,0.14)' : 'rgba(255,255,255,0.04)',
                        border: on ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.08)',
                        color: on ? ACCENT : '#9ca3af',
                      }}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2" data-testid="preset-grid">
                {visiblePresets.map((p) => {
                  const on = selectedPreset === p.label;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applyPreset(p.label)}
                      data-testid={`preset-${p.label.replace(/\s+/g, '-').toLowerCase()}`}
                      className="rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.07]"
                      style={{
                        background: on ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                        border: on ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.05)',
                        color: on ? ACCENT : '#9ca3af',
                      }}
                    >
                      <div className="truncate font-medium">{p.label}</div>
                      <div className="text-[10px] opacity-70">{p.w > 0 ? `${p.w} × ${p.h} px` : 'Any size'}</div>
                    </button>
                  );
                })}
              </div>
              {category === 'Custom' && (
                <p className="text-[11px] leading-snug" style={{ color: '#9ca3af' }}>
                  Type any width and height on the right, in px, in, mm or cm.
                </p>
              )}
            </div>

            {/* Right: units, resolution, dimensions, resize mode, bleed, summary */}
            <div className="space-y-3 p-4">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div>
                  <SectionLabel>Units</SectionLabel>
                  <Segmented value={unit} options={CANVAS_UNITS} onChange={changeUnit} label="Units" testId="unit" />
                </div>
                <div>
                  <SectionLabel>Resolution</SectionLabel>
                  <Segmented
                    value={dpi}
                    options={DPI_OPTIONS}
                    onChange={changeDpi}
                    label="Resolution in DPI"
                    testId="dpi"
                    format={(v) => (v === 300 ? '300 DPI' : String(v))}
                  />
                </div>
              </div>

              <div>
                <SectionLabel>Dimensions</SectionLabel>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Label htmlFor="canvas-width" className="text-xs text-muted-foreground">Width ({unit})</Label>
                    <Input
                      id="canvas-width"
                      ref={widthInputRef}
                      type="text"
                      inputMode="decimal"
                      value={wStr}
                      onChange={(e) => editWidth(e.target.value)}
                      onBlur={normalizeFields}
                      onKeyDown={onKeyDown}
                      aria-invalid={!wValid}
                      className="h-8 text-sm"
                      style={inputStyle(wValid)}
                      data-testid="input-canvas-width"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={swap}
                    aria-label="Swap width and height"
                    title="Swap width and height"
                    data-testid="button-swap-size"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08]"
                    style={{ color: ACCENT, background: 'rgba(0,245,255,0.08)', border: '1px solid rgba(0,245,255,0.25)' }}
                  >
                    <ArrowLeftRight size={15} />
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <Label htmlFor="canvas-height" className="text-xs text-muted-foreground">Height ({unit})</Label>
                    <Input
                      id="canvas-height"
                      type="text"
                      inputMode="decimal"
                      value={hStr}
                      onChange={(e) => editHeight(e.target.value)}
                      onBlur={normalizeFields}
                      onKeyDown={onKeyDown}
                      aria-invalid={!hValid}
                      className="h-8 text-sm"
                      style={inputStyle(hValid)}
                      data-testid="input-canvas-height"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={toggleLock}
                    aria-pressed={locked}
                    aria-label="Lock aspect ratio"
                    title={locked ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    data-testid="button-lock-aspect"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08]"
                    style={{
                      color: locked ? ACCENT : '#9ca3af',
                      background: locked ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                      border: locked ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    {locked ? <Link2 size={15} /> : <Link2Off size={15} />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div>
                  <SectionLabel>Resize Mode</SectionLabel>
                  <Segmented
                    value={resizeMode}
                    options={['canvas', 'scale'] as const}
                    onChange={setResizeMode}
                    label="Resize mode"
                    testId="resize-mode"
                    format={(v) => (v === 'canvas' ? 'Canvas Only' : 'Scale Layers')}
                    isDisabled={(v) => v === 'scale' && multiPage}
                  />
                  {multiPage && (
                    <p className="mt-1 text-[10px] leading-snug" style={{ color: '#9ca3af' }}>
                      Scale Layers is for single-page designs.
                    </p>
                  )}
                </div>
                <div>
                  <SectionLabel>Bleed</SectionLabel>
                  <label
                    className="flex h-8 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-xs"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)', color: '#9ca3af' }}
                  >
                    <span className="truncate">Add {BLEED_MM} mm bleed</span>
                    <Switch
                      checked={bleed}
                      onCheckedChange={toggleBleed}
                      aria-label={`Add ${BLEED_MM} mm bleed`}
                      data-testid="toggle-bleed"
                    />
                  </label>
                </div>
              </div>

              {/* Live artboard preview + summary */}
              <div
                className="flex items-center gap-3 rounded-lg px-3 py-2"
                style={{ background: '#11141A', border: '1px solid rgba(255,255,255,0.06)' }}
                data-testid="canvas-size-readout"
              >
                <div className="flex h-[60px] w-[60px] flex-shrink-0 items-center justify-center">
                  <div
                    style={{
                      width: preview.w,
                      height: preview.h,
                      border: '1px solid rgba(0,245,255,0.6)',
                      background: 'rgba(0,245,255,0.08)',
                      borderRadius: 2,
                    }}
                  />
                </div>
                <div className="min-w-0 text-xs">
                  <div className="font-medium" style={{ color: ACCENT }}>{formatSize(pxW, pxH, unit, dpi)}</div>
                  <div className="text-[11px]" style={{ color: '#9ca3af' }}>
                    {pxW} × {pxH} px @ {dpi} DPI
                  </div>
                  <div className="text-[11px]" style={{ color: '#9ca3af' }}>
                    {physical(pxW, 'in')} × {physical(pxH, 'in')} in · {physical(pxW, 'mm')} × {physical(pxH, 'mm')} mm
                  </div>
                  {bleed && (
                    <div className="text-[11px]" style={{ color: '#9ca3af' }}>
                      Includes {BLEED_MM} mm bleed per side
                    </div>
                  )}
                  {!canApply && <div className="text-[11px]" style={{ color: '#f87171' }}>Enter a width and height greater than 0.</div>}
                  {canApply && clamped && <div className="text-[11px]" style={{ color: '#fbbf24' }}>Limited to {MAX_PX} px per side.</div>}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pinned footer */}
        <DialogFooter
          className="shrink-0 flex-row items-center justify-end gap-2 px-5 py-3 sm:space-x-0"
          style={{ background: '#11141A', borderTop: '1px solid rgba(255,255,255,0.06)' }}
          data-testid="canvas-size-footer"
        >
          <Button variant="ghost" onClick={handleClose} data-testid="button-cancel-size" className="h-8 text-xs text-muted-foreground">
            Cancel
          </Button>
          <Button variant="ghost" onClick={loadFromDocument} data-testid="button-reset-size" className="h-8 text-xs text-muted-foreground">
            Reset
          </Button>
          <Button
            onClick={handleApply}
            disabled={!canApply}
            data-testid="button-apply-size"
            className="h-8 min-w-[110px] text-xs font-semibold"
            style={{ background: '#00F5FF', color: '#0d1117' }}
          >
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function CanvasSizeDialog({ controller }: CanvasSizeDialogProps) {
  const isDesktop = useIsDesktop();
  return isDesktop
    ? <DesktopCanvasSizeDialog controller={controller} />
    : <MobileCanvasSizeDialog controller={controller} />;
}
