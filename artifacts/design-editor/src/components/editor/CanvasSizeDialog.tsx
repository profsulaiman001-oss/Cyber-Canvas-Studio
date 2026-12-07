import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeftRight, Link2, Link2Off } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useIsDesktop } from '@/hooks/useIsDesktop';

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

type Unit = 'px' | 'in' | 'mm' | 'cm';
const UNITS: Unit[] = ['px', 'in', 'mm', 'cm'];
const DPI_OPTIONS = [72, 150, 300] as const;
const MIN_PX = 1;
const MAX_PX = 16384;
const ACCENT = '#00F5FF';

const PRESET_GROUPS: { title: string; labels: string[] }[] = [
  { title: 'Social & Web', labels: ['Instagram Post', 'Instagram Story', 'Twitter/X Banner', 'Facebook Cover', 'YouTube Thumbnail'] },
  { title: 'Print', labels: ['A4 Portrait', 'A4 Landscape'] },
  { title: 'Free', labels: ['Custom'] },
];

const INCHES_PER_UNIT: Record<Exclude<Unit, 'px'>, number> = { in: 1, mm: 1 / 25.4, cm: 1 / 2.54 };
const DECIMALS: Record<Unit, number> = { px: 0, in: 3, mm: 2, cm: 3 };

const pxToUnit = (px: number, unit: Unit, dpi: number) =>
  unit === 'px' ? px : (px / dpi) / INCHES_PER_UNIT[unit];
const unitToPx = (value: number, unit: Unit, dpi: number) =>
  unit === 'px' ? value : value * INCHES_PER_UNIT[unit] * dpi;
const clampPx = (px: number) => Math.min(MAX_PX, Math.max(MIN_PX, Math.round(px)));
const fmt = (px: number, unit: Unit, dpi: number) => {
  const v = pxToUnit(px, unit, dpi);
  return String(parseFloat(v.toFixed(DECIMALS[unit])));
};
const parseField = (str: string): number | null => {
  const v = parseFloat(str.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};
const matchPreset = (w: number, h: number) =>
  PRESETS.find((p) => p.w > 0 && p.w === w && p.h === h)?.label ?? 'Custom';

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'rgba(156,163,175,0.8)' }}>
      {children}
    </div>
  );
}

function Segmented<T extends string | number>({
  value, options, onChange, label, testId, format,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label: string;
  testId: string;
  format?: (v: T) => string;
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
        return (
          <button
            key={String(o)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o)}
            data-testid={`${testId}-${o}`}
            className="h-7 flex-1 rounded-md px-3 text-xs font-medium transition-colors"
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
  const isOpen = state.activePanel === 'canvasSize';

  // Canvas pixels are the source of truth; the text fields are just a view in
  // the chosen unit, so toggling units never accumulates rounding drift.
  const [pxW, setPxW] = useState(state.canvasSize.width);
  const [pxH, setPxH] = useState(state.canvasSize.height);
  const [unit, setUnit] = useState<Unit>('px');
  const [dpi, setDpi] = useState<number>(300);
  const [wStr, setWStr] = useState(String(state.canvasSize.width));
  const [hStr, setHStr] = useState(String(state.canvasSize.height));
  const [locked, setLocked] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState('Custom');
  const ratioRef = useRef(state.canvasSize.width / state.canvasSize.height);
  const widthInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const { width: w, height: h } = state.canvasSize;
    setPxW(w);
    setPxH(h);
    setWStr(fmt(w, unit, dpi));
    setHStr(fmt(h, unit, dpi));
    ratioRef.current = w / h;
    setSelectedPreset(matchPreset(w, h));
    // Unit / DPI are intentionally not dependencies: they only re-format fields
    // through their own handlers and must not reset in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, state.canvasSize]);

  const setDims = (w: number, h: number, nextUnit = unit, nextDpi = dpi) => {
    setPxW(w);
    setPxH(h);
    setWStr(fmt(w, nextUnit, nextDpi));
    setHStr(fmt(h, nextUnit, nextDpi));
  };

  const applyPreset = (label: string) => {
    const preset = PRESETS.find((p) => p.label === label);
    setSelectedPreset(label);
    if (!preset || preset.w <= 0) {
      widthInputRef.current?.focus();
      widthInputRef.current?.select();
      return;
    }
    setDims(preset.w, preset.h);
    ratioRef.current = preset.w / preset.h;
  };

  const changeUnit = (next: Unit) => {
    setUnit(next);
    setWStr(fmt(pxW, next, dpi));
    setHStr(fmt(pxH, next, dpi));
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
    setWStr(fmt(w, unit, next));
    setHStr(fmt(h, unit, next));
    ratioRef.current = w / h;
    setSelectedPreset(matchPreset(w, h));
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
      setHStr(fmt(h, unit, dpi));
      setSelectedPreset(matchPreset(w, h));
    } else {
      setSelectedPreset(matchPreset(w, pxH));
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
      setWStr(fmt(w, unit, dpi));
      setSelectedPreset(matchPreset(w, h));
    } else {
      setSelectedPreset(matchPreset(pxW, h));
      ratioRef.current = pxW / h;
    }
  };

  const swap = () => {
    setDims(pxH, pxW);
    ratioRef.current = pxH / pxW;
    setSelectedPreset(matchPreset(pxH, pxW));
  };

  const toggleLock = () => {
    if (!locked) ratioRef.current = pxW / pxH;
    setLocked(!locked);
  };

  const wValid = parseField(wStr) !== null;
  const hValid = parseField(hStr) !== null;
  const canApply = wValid && hValid && pxW >= MIN_PX && pxH >= MIN_PX;
  const clamped =
    (wValid && unitToPx(parseField(wStr)!, unit, dpi) > MAX_PX) ||
    (hValid && unitToPx(parseField(hStr)!, unit, dpi) > MAX_PX);

  const handleApply = () => {
    if (!canApply) return;
    controller.setCanvasSize(pxW, pxH);
    dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: pxW, height: pxH } });
    dispatch({ type: 'CLOSE_PANEL' });
  };

  const handleClose = () => dispatch({ type: 'CLOSE_PANEL' });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); handleApply(); }
  };

  const normalizeFields = () => {
    setWStr(fmt(pxW, unit, dpi));
    setHStr(fmt(pxH, unit, dpi));
  };

  const preview = useMemo(() => {
    const box = 56;
    const r = pxW / pxH;
    return r >= 1 ? { w: box, h: Math.max(6, box / r) } : { w: Math.max(6, box * r), h: box };
  }, [pxW, pxH]);

  const physical = (px: number, u: 'in' | 'mm' | 'cm') => parseFloat(pxToUnit(px, u, dpi).toFixed(u === 'in' ? 2 : 1));
  const unitSuffix = unit;

  const inputStyle = (valid: boolean) => ({
    background: '#0d1117',
    border: `1px solid ${valid ? 'rgba(255,255,255,0.1)' : 'rgba(248,113,113,0.7)'}`,
    color: '#e5e7eb',
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        className="max-w-[560px] gap-0 overflow-hidden rounded-2xl p-0"
        style={{
          background: '#0d1117',
          border: '1px solid rgba(0,242,254,0.22)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,242,254,0.06)',
        }}
        data-testid="canvas-size-dialog"
      >
        <DialogHeader className="space-y-1 px-6 pb-4 pt-5" style={{ background: '#11141A', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <DialogTitle className="text-sm font-semibold tracking-wide">Canvas Size</DialogTitle>
          <DialogDescription className="text-xs" style={{ color: '#9ca3af' }}>
            Current artboard: {state.canvasSize.width} × {state.canvasSize.height} px
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 px-6 py-5">
          {/* Presets */}
          <div className="space-y-3">
            {PRESET_GROUPS.map((group) => (
              <div key={group.title}>
                <SectionLabel>{group.title}</SectionLabel>
                <div className="grid grid-cols-3 gap-2">
                  {group.labels.map((label) => {
                    const p = PRESETS.find((x) => x.label === label)!;
                    const on = selectedPreset === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => applyPreset(label)}
                        data-testid={`preset-${label.replace(/\s+/g, '-').toLowerCase()}`}
                        className="rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-white/[0.07]"
                        style={{
                          background: on ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                          border: on ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.05)',
                          color: on ? ACCENT : '#9ca3af',
                        }}
                      >
                        <div className="truncate font-medium">{label}</div>
                        <div className="text-[10px] opacity-70">{p.w > 0 ? `${p.w} × ${p.h} px` : 'Any size'}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="h-px w-full" style={{ background: 'rgba(255,255,255,0.06)' }} />

          {/* Units + resolution */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <SectionLabel>Units</SectionLabel>
              <Segmented value={unit} options={UNITS} onChange={changeUnit} label="Units" testId="unit" />
            </div>
            <div>
              <SectionLabel>Resolution</SectionLabel>
              <Segmented
                value={dpi}
                options={DPI_OPTIONS}
                onChange={changeDpi}
                label="Resolution in DPI"
                testId="dpi"
                format={(v) => `${v} DPI`}
              />
            </div>
          </div>

          {/* Dimensions */}
          <div>
            <SectionLabel>Dimensions</SectionLabel>
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="canvas-width" className="text-xs text-muted-foreground">Width ({unitSuffix})</Label>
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
                  className="h-9 text-sm"
                  style={inputStyle(wValid)}
                  data-testid="input-canvas-width"
                />
              </div>

              <div className="flex flex-col items-center gap-1 pb-0.5">
                <button
                  type="button"
                  onClick={swap}
                  aria-label="Swap width and height"
                  title="Swap width and height"
                  data-testid="button-swap-size"
                  className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08]"
                  style={{ color: ACCENT, background: 'rgba(0,245,255,0.08)', border: '1px solid rgba(0,245,255,0.25)' }}
                >
                  <ArrowLeftRight size={16} />
                </button>
              </div>

              <div className="flex-1 space-y-1">
                <Label htmlFor="canvas-height" className="text-xs text-muted-foreground">Height ({unitSuffix})</Label>
                <Input
                  id="canvas-height"
                  type="text"
                  inputMode="decimal"
                  value={hStr}
                  onChange={(e) => editHeight(e.target.value)}
                  onBlur={normalizeFields}
                  onKeyDown={onKeyDown}
                  aria-invalid={!hValid}
                  className="h-9 text-sm"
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
                className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.08]"
                style={{
                  color: locked ? ACCENT : '#9ca3af',
                  background: locked ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                  border: locked ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.08)',
                }}
              >
                {locked ? <Link2 size={16} /> : <Link2Off size={16} />}
              </button>
            </div>

            {/* Readout */}
            <div
              className="mt-3 flex items-center gap-3 rounded-lg px-3 py-2.5"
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
                <div className="font-medium" style={{ color: ACCENT }}>{pxW} × {pxH} px</div>
                <div className="text-[11px]" style={{ color: '#9ca3af' }}>
                  {physical(pxW, 'in')} × {physical(pxH, 'in')} in · {physical(pxW, 'mm')} × {physical(pxH, 'mm')} mm @ {dpi} DPI
                </div>
                {!canApply && <div className="text-[11px]" style={{ color: '#f87171' }}>Enter a width and height greater than 0.</div>}
                {canApply && clamped && <div className="text-[11px]" style={{ color: '#fbbf24' }}>Limited to {MAX_PX} px per side.</div>}
              </div>
            </div>
          </div>
        </div>

        <DialogFooter
          className="gap-2 px-6 py-4 sm:space-x-0"
          style={{ background: '#11141A', borderTop: '1px solid rgba(255,255,255,0.06)' }}
        >
          <Button variant="ghost" onClick={handleClose} data-testid="button-cancel-size" className="text-xs text-muted-foreground">
            Cancel
          </Button>
          <Button
            onClick={handleApply}
            disabled={!canApply}
            data-testid="button-apply-size"
            className="min-w-[110px] text-xs font-semibold"
            style={{ background: '#00f2fe', color: '#0d1117' }}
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
