import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Circle,
  Droplet,
  Feather,
  Layers,
  Move,
  MoreHorizontal,
  Paintbrush,
  Repeat,
  RotateCw,
  Ruler,
  Shuffle,
  Sparkles,
  Spline,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  BRUSH_BLENDS,
  BRUSH_SYMMETRIES,
  BRUSH_TIPS,
  getBrushBlend,
  type BrushBlend,
  type BrushSymmetry,
} from '@/lib/brushTips';
import { SymmetryIcon, TipDial, TipStampThumb } from './BrushTipWidgets';
import { useEditor } from '@/store/editorStore';
import type { BrushPreset } from '@/hooks/useFabricCanvas';
import ColorPicker from './ColorPicker';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';

interface BrushPanelProps {
  open: boolean;
  onColorChange: (color: string) => void;
}

type BrushParameter =
  | 'size' | 'opacity' | 'feather' | 'flow' | 'spacing' | 'smoothing'
  | 'angle' | 'roundness' | 'sizeJitter' | 'angleJitter' | 'scatter';

interface ParameterDef {
  id: BrushParameter;
  label: string;
  icon: LucideIcon;
  min: number;
  max: number;
  unit: 'px' | '%' | '°';
  hint: string;
}

const PARAMETERS: ParameterDef[] = [
  { id: 'size', label: 'Size', icon: Ruler, min: 1, max: 100, unit: 'px', hint: 'Brush diameter' },
  { id: 'opacity', label: 'Opacity', icon: Droplet, min: 0, max: 100, unit: '%', hint: 'Whole-stroke transparency' },
  { id: 'feather', label: 'Feather', icon: Feather, min: 0, max: 100, unit: '%', hint: 'Edge softness' },
  { id: 'flow', label: 'Flow', icon: Layers, min: 1, max: 100, unit: '%', hint: 'Paint buildup per dab' },
  { id: 'spacing', label: 'Spacing', icon: MoreHorizontal, min: 1, max: 100, unit: '%', hint: 'Gap between dabs' },
  { id: 'smoothing', label: 'Smoothing', icon: Spline, min: 0, max: 100, unit: '%', hint: 'Stabilizes hand jitter' },
];

/** Shape dynamics, shown in the collapsible Dynamics section. */
const DYNAMICS: ParameterDef[] = [
  { id: 'sizeJitter', label: 'Size jitter', icon: Shuffle, min: 0, max: 100, unit: '%', hint: 'Random size per dab' },
  { id: 'angleJitter', label: 'Angle jitter', icon: Repeat, min: 0, max: 100, unit: '%', hint: 'Random rotation per dab' },
  { id: 'scatter', label: 'Scatter', icon: Move, min: 0, max: 100, unit: '%', hint: 'Random offset per dab' },
];

/** Extra parameters reachable from the compact mobile quick bar. */
const TIP_PARAMETERS: ParameterDef[] = [
  { id: 'angle', label: 'Angle', icon: RotateCw, min: 0, max: 360, unit: '°', hint: 'Tip rotation' },
  { id: 'roundness', label: 'Roundness', icon: Circle, min: 10, max: 100, unit: '%', hint: 'Tip squash' },
  ...DYNAMICS,
];

const QUICK_PARAMETERS: ParameterDef[] = [...PARAMETERS, ...TIP_PARAMETERS];

const PRESETS: { id: BrushPreset; label: string; icon: LucideIcon; description: string }[] = [
  { id: 'standard', label: 'Paint', icon: Paintbrush, description: 'A clean, solid freehand stroke.' },
  { id: 'glow', label: 'Neon', icon: Sparkles, description: 'A bright stroke with a soft neon bloom.' },
  { id: 'airbrush', label: 'Airbrush', icon: Wind, description: 'A soft, feathered spray effect.' },
];

function StudioSlider({ def, value, onChange }: {
  def: ParameterDef; value: number; onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5" data-testid={`brush-slider-row-${def.id}`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <def.icon size={12} className="text-primary" aria-hidden="true" />
          {def.label}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-primary">{value}{def.unit}</span>
      </div>
      <Slider
        min={def.min}
        max={def.max}
        step={1}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
        className="w-full"
        aria-label={`Brush ${def.label.toLowerCase()}`}
        data-testid={`brush-slider-${def.id}`}
      />
    </div>
  );
}

function BlendSelect({ value, onChange }: { value: BrushBlend; onChange: (value: BrushBlend) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
          aria-label="Brush blend mode"
          data-testid="brush-blend-select"
        >
          <span>{getBrushBlend(value).label}</span>
          <ChevronDown size={12} className="text-primary" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="z-[10000] w-[var(--radix-dropdown-menu-trigger-width)] min-w-[9rem] border-cyan-400/20 bg-[#11141A] text-foreground"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as BrushBlend)}>
          {BRUSH_BLENDS.map((blend) => (
            <DropdownMenuRadioItem
              key={blend.id}
              value={blend.id}
              className="text-xs data-[state=checked]:text-primary"
              data-testid={`brush-blend-${blend.id}`}
            >
              {blend.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SymmetryPicker({ value, onChange }: { value: BrushSymmetry; onChange: (value: BrushSymmetry) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Brush symmetry" data-testid="brush-symmetry">
      {BRUSH_SYMMETRIES.map(({ id, label }) => {
        const active = id === value;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-pressed={active}
            title={label}
            className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-[10px] font-medium transition-colors ${
              active
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-white/10 bg-white/[0.035] text-muted-foreground hover:border-primary/40 hover:bg-primary/10'
            }`}
            data-testid={`brush-symmetry-${id}`}
          >
            <SymmetryIcon mode={id} />
            <span className="max-w-full truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function BrushPanel({ open, onColorChange }: BrushPanelProps) {
  const { state, dispatch } = useEditor();
  const [activeParameter, setActiveParameter] = useState<BrushParameter>('size');
  const [expandedLocal, setExpanded] = useState(false);
  const [dynamicsOpen, setDynamicsOpen] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  const activePreset = PRESETS.find((preset) => preset.id === state.brushPreset) ?? PRESETS[0];

  const values: Record<BrushParameter, number> = {
    size: state.brushSize,
    opacity: state.brushOpacity,
    feather: state.brushFeather,
    flow: state.brushFlow,
    spacing: state.brushSpacing,
    smoothing: state.brushSmoothing,
    angle: state.brushAngle,
    roundness: state.brushRoundness,
    sizeJitter: state.brushSizeJitter,
    angleJitter: state.brushAngleJitter,
    scatter: state.brushScatter,
  };

  const setValue = (parameter: BrushParameter, payload: number) => {
    switch (parameter) {
      case 'size': dispatch({ type: 'SET_BRUSH_SIZE', payload }); break;
      case 'opacity': dispatch({ type: 'SET_BRUSH_OPACITY', payload }); break;
      case 'feather': dispatch({ type: 'SET_BRUSH_FEATHER', payload }); break;
      case 'flow': dispatch({ type: 'SET_BRUSH_FLOW', payload }); break;
      case 'spacing': dispatch({ type: 'SET_BRUSH_SPACING', payload }); break;
      case 'smoothing': dispatch({ type: 'SET_BRUSH_SMOOTHING', payload }); break;
      case 'angle': dispatch({ type: 'SET_BRUSH_ANGLE', payload }); break;
      case 'roundness': dispatch({ type: 'SET_BRUSH_ROUNDNESS', payload }); break;
      case 'sizeJitter': dispatch({ type: 'SET_BRUSH_SIZE_JITTER', payload }); break;
      case 'angleJitter': dispatch({ type: 'SET_BRUSH_ANGLE_JITTER', payload }); break;
      case 'scatter': dispatch({ type: 'SET_BRUSH_SCATTER', payload }); break;
    }
  };

  const activeDef = QUICK_PARAMETERS.find((p) => p.id === activeParameter) ?? PARAMETERS[0];
  const ActiveIcon = activeDef.icon;
  const activeValue = values[activeDef.id];

  if (!open) return null;

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(420px,calc(100vw-16px))] -translate-x-1/2"
      data-testid="brush-panel"
    >
      {/* Brush Studio: expanded mobile drawer and the permanent desktop dock view. */}
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded
            ? `${docked ? '' : 'mb-2 '}max-h-[min(62vh,640px)] overflow-y-auto opacity-100`
            : 'pointer-events-none max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
        aria-hidden={!expanded}
        data-testid="brush-studio-drawer"
      >
        <div className="space-y-3 px-4 pb-4 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-2">
              <Paintbrush size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Brush Studio</span>
              <span className="rounded-full border border-primary/20 bg-primary/[0.08] px-2 py-0.5 text-[10px] text-primary">
                {activePreset.label}
              </span>
            </div>
            <span className="text-[10px] text-muted-foreground">{activePreset.description}</span>
          </div>

          <div className="space-y-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Brush type</span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Brush type">
              {PRESETS.map(({ id, label, icon: Icon }) => {
                const active = id === state.brushPreset;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => dispatch({ type: 'SET_BRUSH_PRESET', payload: id })}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-medium transition-colors ${
                      active
                        ? 'border-primary/50 bg-primary/10 text-primary'
                        : 'border-white/10 bg-white/[0.035] text-muted-foreground hover:border-primary/40 hover:bg-primary/10'
                    }`}
                    data-testid={`brush-preset-${id}`}
                  >
                    <Icon size={15} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-muted-foreground">Tip</span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Brush tip" data-testid="brush-tip-grid">
              {BRUSH_TIPS.map(({ id, label }) => {
                const active = id === state.brushTip;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => dispatch({ type: 'SET_BRUSH_TIP', payload: id })}
                    aria-pressed={active}
                    title={label}
                    className={`flex flex-col items-center gap-0.5 rounded-lg border px-1.5 pb-1.5 pt-1 text-[10px] font-medium transition-colors ${
                      active
                        ? 'border-primary/50 bg-primary/10 text-primary'
                        : 'border-white/10 bg-white/[0.035] text-muted-foreground hover:border-primary/40 hover:bg-primary/10'
                    }`}
                    data-testid={`brush-tip-${id}`}
                  >
                    <TipStampThumb tip={id} active={active} />
                    <span className="max-w-full truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#161B22] p-3" data-testid="brush-tip-shape">
            <TipDial
              angle={state.brushAngle}
              roundness={state.brushRoundness}
              onAngleChange={(payload) => dispatch({ type: 'SET_BRUSH_ANGLE', payload })}
              onRoundnessChange={(payload) => dispatch({ type: 'SET_BRUSH_ROUNDNESS', payload })}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5"><RotateCw size={12} className="text-primary" aria-hidden="true" />Angle</span>
                <span className="font-mono tabular-nums text-primary" data-testid="brush-angle-value">{state.brushAngle}°</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5"><Circle size={12} className="text-primary" aria-hidden="true" />Roundness</span>
                <span className="font-mono tabular-nums text-primary" data-testid="brush-roundness-value">{state.brushRoundness}%</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Brush color</span>
              <span className="font-mono text-[10px] text-muted-foreground">{state.brushColor.toUpperCase()}</span>
            </div>
            <ColorPicker value={state.brushColor} onChange={onColorChange} />
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-[#161B22] p-3" data-testid="brush-parameter-list">
            {PARAMETERS.map((def) => (
              <StudioSlider
                key={def.id}
                def={def}
                value={values[def.id]}
                onChange={(next) => setValue(def.id, next)}
              />
            ))}
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-muted-foreground">Blend mode</span>
            <BlendSelect value={state.brushBlend} onChange={(payload) => dispatch({ type: 'SET_BRUSH_BLEND', payload })} />
          </div>

          <div className="rounded-xl border border-white/10 bg-[#161B22]" data-testid="brush-dynamics">
            <button
              type="button"
              onClick={() => setDynamicsOpen((value) => !value)}
              aria-expanded={dynamicsOpen}
              className="flex w-full items-center justify-between px-3 py-2.5 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
              data-testid="brush-dynamics-toggle"
            >
              <span>Dynamics</span>
              {dynamicsOpen ? <ChevronUp size={13} className="text-primary" aria-hidden="true" /> : <ChevronDown size={13} className="text-primary" aria-hidden="true" />}
            </button>
            {dynamicsOpen && (
              <div className="space-y-3 border-t border-white/10 px-3 pb-3 pt-3">
                {DYNAMICS.map((def) => (
                  <StudioSlider key={def.id} def={def} value={values[def.id]} onChange={(next) => setValue(def.id, next)} />
                ))}
                <div className="flex items-center justify-between">
                  <label htmlFor="brush-follow-stroke" className="text-[11px] text-muted-foreground">Follow stroke angle</label>
                  <Switch
                    id="brush-follow-stroke"
                    checked={state.brushFollowStroke}
                    onCheckedChange={(payload) => dispatch({ type: 'SET_BRUSH_FOLLOW_STROKE', payload })}
                    aria-label="Follow stroke angle"
                    data-testid="brush-follow-stroke"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-muted-foreground">Symmetry</span>
            <SymmetryPicker value={state.brushSymmetry} onChange={(payload) => dispatch({ type: 'SET_BRUSH_SYMMETRY', payload })} />
          </div>
        </div>
      </div>

      {/* Small panel: one parameter dropdown, wide slider, value, chevron (matches 3D).
          The dock already shows every control, so the capsule is mobile-only. */}
      {!docked && (
        <div
          className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
          data-testid="brush-compact-pill"
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10"
                aria-label={`Brush parameter: ${activeDef.label}`}
                title={activeDef.label}
                data-testid="brush-parameter-selector"
              >
                <ActiveIcon size={14} aria-hidden="true" />
                <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} className="z-[10000] w-56 border-cyan-400/20 bg-[#11141A] text-foreground">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Brush parameter</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup
                value={activeParameter}
                onValueChange={(value) => setActiveParameter(value as BrushParameter)}
              >
                {QUICK_PARAMETERS.map((def) => {
                  const Icon = def.icon;
                  return (
                    <DropdownMenuRadioItem key={def.id} value={def.id} className="gap-2 text-xs data-[state=checked]:text-primary">
                      <Icon size={14} className="text-primary" />
                      <span>{def.label}</span>
                      <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                        {values[def.id]}{def.unit}
                      </span>
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2 text-xs" data-testid="brush-quick-blend">
                  <span>Blend mode</span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">{getBrushBlend(state.brushBlend).label}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="z-[10000] border-cyan-400/20 bg-[#11141A] text-foreground">
                  <DropdownMenuRadioGroup
                    value={state.brushBlend}
                    onValueChange={(payload) => dispatch({ type: 'SET_BRUSH_BLEND', payload: payload as BrushBlend })}
                  >
                    {BRUSH_BLENDS.map((blend) => (
                      <DropdownMenuRadioItem key={blend.id} value={blend.id} className="text-xs data-[state=checked]:text-primary">
                        {blend.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2 text-xs" data-testid="brush-quick-symmetry">
                  <span>Symmetry</span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                    {BRUSH_SYMMETRIES.find((m) => m.id === state.brushSymmetry)?.label}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="z-[10000] border-cyan-400/20 bg-[#11141A] text-foreground">
                  <DropdownMenuRadioGroup
                    value={state.brushSymmetry}
                    onValueChange={(payload) => dispatch({ type: 'SET_BRUSH_SYMMETRY', payload: payload as BrushSymmetry })}
                  >
                    {BRUSH_SYMMETRIES.map((mode) => (
                      <DropdownMenuRadioItem key={mode.id} value={mode.id} className="gap-2 text-xs data-[state=checked]:text-primary">
                        <SymmetryIcon mode={mode.id} size={13} />
                        {mode.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="min-w-0 w-full flex-1">
            <Slider
              min={activeDef.min}
              max={activeDef.max}
              step={1}
              value={[activeValue]}
              onValueChange={([value]) => setValue(activeDef.id, value)}
              aria-label={`Brush ${activeDef.label.toLowerCase()}`}
              className="w-full"
              data-testid="brush-parameter-slider"
            />
          </div>
          <span
            className="min-w-[42px] shrink-0 text-right font-mono text-[10px] tabular-nums text-primary"
            data-testid="brush-parameter-value"
          >
            {activeValue}{activeDef.unit}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10"
            data-dock-toggle="true"
            aria-label={expanded ? 'Collapse Brush Studio drawer' : 'Expand Brush Studio drawer'}
            aria-expanded={expanded}
            data-testid="brush-studio-toggle"
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      )}
    </DockableTray>
  );
}
