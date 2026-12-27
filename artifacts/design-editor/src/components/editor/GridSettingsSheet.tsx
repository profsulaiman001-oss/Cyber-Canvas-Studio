import { useEffect, useState, type ReactNode } from 'react';
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import { ChevronDown, Grid3x3, LayoutGrid, Lock, Palette, RotateCcw, Ruler, Slash, Unlock, X } from 'lucide-react';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import ColorPicker from './ColorPicker';

interface GridSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const GRID_SWATCHES = ['#00F5FF', '#FFFFFF', '#111827', '#FF4D6D', '#FFD166', '#94A3B8'];

const chip = (on: boolean) => `inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${on
  ? 'border-primary/40 bg-primary/10 text-primary'
  : 'border-white/10 bg-white/[0.035] text-muted-foreground hover:text-foreground'}`;

function Section({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5 border-t border-border pt-3">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
          <span className="text-primary">{icon}</span>{title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function SliderRow({ label, display, value, min, max, step = 1, disabled, onChange }: {
  label: string; display: string; value: number; min: number; max: number; step?: number; disabled?: boolean; onChange: (value: number) => void;
}) {
  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex items-center justify-between">
        <Label className="text-[11px] text-muted-foreground">{label}</Label>
        <span className="font-mono text-[11px] text-primary">{display}</span>
      </div>
      <Slider aria-label={label} min={min} max={max} step={step} value={[value]} disabled={disabled} onValueChange={([next]) => onChange(next)} />
    </div>
  );
}

function NumberField({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: string) => void;
}) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="block truncate text-[11px] text-muted-foreground">{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 border-white/10 bg-white/[0.035] px-2 font-mono text-xs"
      />
    </label>
  );
}

function Swatches({ label, colors, active, onPick }: { label: string; colors: string[]; active: string; onPick: (color: string) => void }) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-12 shrink-0 pt-1 text-[11px] text-muted-foreground">{label}</span>
      {/* Padding keeps the selected ring from being clipped. */}
      <div className="flex min-w-0 flex-1 flex-wrap gap-2 p-0.5">
        {colors.map((color) => {
          const selected = color.toLowerCase() === active.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              aria-label={`Use ${label.toLowerCase()} color ${color}`}
              aria-pressed={selected}
              onClick={() => onPick(color)}
              className={`h-5 w-5 shrink-0 rounded-md border border-white/25 ${selected ? 'ring-2 ring-primary ring-offset-1 ring-offset-[#11141A]' : ''}`}
              style={{ background: color }}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function GridSettingsSheet({ open, onOpenChange }: GridSettingsSheetProps) {
  const { state, dispatch } = useEditor();
  const { docked } = useDock();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recentGridColors, setRecentGridColors] = useState<string[]>(() => [state.gridColor]);

  // Record a color once it settles, so dragging in the picker doesn't flood the list.
  useEffect(() => {
    const color = state.gridColor;
    const timer = window.setTimeout(() => {
      setRecentGridColors((previous) => [
        color,
        ...previous.filter((item) => item.toLowerCase() !== color.toLowerCase()),
      ].slice(0, 6));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.gridColor]);

  const setGridColor = (color: string) => {
    dispatch({ type: 'SET_GRID_COLOR', payload: color });
  };

  const setGridNumber = (type: 'SET_GRID_COLUMNS' | 'SET_GRID_ROWS', value: string) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) dispatch({ type, payload: parsed });
  };

  const gapMax = state.gridGapUnit === 'percent' ? 40 : 500;
  const gapStep = state.gridGapUnit === 'percent' ? 0.5 : 1;
  const setGap = (axis: 'x' | 'y', value: string) =>
    dispatch({ type: 'SET_GRID_GAP', payload: { axis, value: Number(value) || 0 } });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <ResponsiveDrawerWrapper
        className="flex flex-col gap-0 rounded-t-2xl p-0"
        showCloseButton={false}
        style={{
          maxHeight: 'min(82vh, 720px)',
          background: '#11141A',
          backdropFilter: 'blur(18px)',
          border: docked ? 'none' : '1px solid rgba(0,245,255,0.25)',
          boxShadow: docked ? 'none' : '0 -8px 30px rgba(0,0,0,0.45)',
        }}
        data-testid="grid-settings-sheet"
      >
        <SheetHeader className="shrink-0 space-y-0 px-4 pb-2.5 pt-3 text-left">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="flex items-center gap-2 text-xs font-semibold text-primary">
              <Grid3x3 size={14} />Grid Studio
            </SheetTitle>
            <button type="button" onClick={() => onOpenChange(false)} aria-label="Close Grid Studio" className="rounded-md p-1 text-muted-foreground hover:bg-white/5 hover:text-foreground">
              <X size={15} />
            </button>
          </div>
          <SheetDescription className="text-[10px] text-muted-foreground">
            {state.gridColumns} × {state.gridRows} alignment mesh
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <label className="flex items-center gap-2 text-[11px] text-foreground">
              <Switch checked={state.gridEnabled} onCheckedChange={() => dispatch({ type: 'TOGGLE_GRID' })} />
              Show grid
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={state.gridLocked ? 'Unlock grid dividers' : 'Lock grid dividers'}
                onClick={() => dispatch({ type: 'TOGGLE_GRID_LOCKED' })}
                className={chip(!state.gridLocked)}
              >
                {state.gridLocked ? <Lock size={11} /> : <Unlock size={11} />}
                {state.gridLocked ? 'Locked' : 'Unlocked'}
              </button>
              <button
                type="button"
                onClick={() => dispatch({ type: 'RESET_GRID_POSITIONS' })}
                className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-white/5 hover:text-foreground"
              >
                <RotateCcw size={11} />Reset dividers
              </button>
            </div>
          </div>

          <Section
            icon={<LayoutGrid size={13} />}
            title="Layout"
            action={(
              <div className="flex gap-1" role="group" aria-label="Spacing unit">
                {(['px', 'percent'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={state.gridGapUnit === unit}
                    onClick={() => dispatch({ type: 'SET_GRID_GAP_UNIT', payload: unit })}
                    className={`${chip(state.gridGapUnit === unit)} min-w-9 justify-center`}
                  >
                    {unit === 'percent' ? '%' : 'PX'}
                  </button>
                ))}
              </div>
            )}
          >
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Columns" value={state.gridColumns} min={1} max={200} onChange={(v) => setGridNumber('SET_GRID_COLUMNS', v)} />
              <NumberField label="Rows" value={state.gridRows} min={1} max={200} onChange={(v) => setGridNumber('SET_GRID_ROWS', v)} />
              <NumberField label={`Column spacing (${state.gridGapUnit === 'percent' ? '%' : 'px'})`} value={state.gridColumnGap} min={0} max={gapMax} step={gapStep} onChange={(v) => setGap('x', v)} />
              <NumberField label={`Row spacing (${state.gridGapUnit === 'percent' ? '%' : 'px'})`} value={state.gridRowGap} min={0} max={gapMax} step={gapStep} onChange={(v) => setGap('y', v)} />
            </div>
          </Section>

          <Section icon={<Palette size={13} />} title="Appearance">
            <button
              type="button"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((current) => !current)}
              className="flex w-full items-center justify-between rounded-lg px-1 py-1 hover:bg-white/5"
            >
              <span className="text-[11px] text-muted-foreground">Line color</span>
              <span className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-md border border-white/20" style={{ background: state.gridColor }} />
                <span className="font-mono text-[10px] text-muted-foreground">{state.gridColor.toUpperCase()}</span>
                <ChevronDown size={12} className={`text-primary ${pickerOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>
            {pickerOpen && <ColorPicker value={state.gridColor} onChange={setGridColor} />}
            <Swatches label="Palette" colors={GRID_SWATCHES} active={state.gridColor} onPick={setGridColor} />
            <Swatches label="Recent" colors={recentGridColors} active={state.gridColor} onPick={setGridColor} />
            <SliderRow label="Opacity" display={`${Math.round(state.gridOpacity * 100)}%`} value={Math.round(state.gridOpacity * 100)} min={5} max={100} onChange={(v) => dispatch({ type: 'SET_GRID_OPACITY', payload: v / 100 })} />
            <SliderRow label="Line weight" display={`${state.gridLineWeight}px`} value={state.gridLineWeight} min={0.5} max={6} step={0.5} onChange={(v) => dispatch({ type: 'SET_GRID_LINE_WEIGHT', payload: v })} />
          </Section>

          <Section
            icon={<Slash size={13} />}
            title="Perspective"
            action={<Switch aria-label="Slant the grid" checked={state.gridSlanted} onCheckedChange={() => dispatch({ type: 'TOGGLE_GRID_SLANT' })} />}
          >
            <SliderRow label="Slant angle" display={`${state.gridSlantAngle}°`} value={state.gridSlantAngle} min={-60} max={60} disabled={!state.gridSlanted} onChange={(v) => dispatch({ type: 'SET_GRID_SLANT_ANGLE', payload: v })} />
          </Section>

          <Section icon={<Ruler size={13} />} title="Guides">
            <div className="grid grid-cols-2 gap-3">
              {(['h', 'v'] as const).map((axis) => {
                const label = axis === 'h' ? 'H Guides' : 'V Guides';
                const guidePositions = state.guides[axis];
                const max = axis === 'h' ? state.canvasSize.height : state.canvasSize.width;
                return (
                  <div key={axis} className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] text-muted-foreground">{label}</span>
                      <button type="button" aria-label={`Add ${label} guide`} onClick={() => dispatch({ type: 'ADD_GUIDE', payload: { axis, pos: Math.round(max / 2) } })} className={chip(true)}>
                        + {axis.toUpperCase()}
                      </button>
                    </div>
                    {guidePositions.length === 0 ? (
                      <p className="text-[10px] text-muted-foreground/60">None</p>
                    ) : (
                      guidePositions.map((pos, index) => (
                        <div key={`${axis}-${index}`} className="flex items-center justify-between border-b border-white/5 text-[10px]">
                          <span className="font-mono text-muted-foreground">{pos}px</span>
                          <button type="button" onClick={() => dispatch({ type: 'REMOVE_GUIDE', payload: { axis, idx: index } })} className="px-2 py-0.5 text-red-400 hover:text-red-300" aria-label={`Remove ${label} guide at ${pos}px`}>
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
