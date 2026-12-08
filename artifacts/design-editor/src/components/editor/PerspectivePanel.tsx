import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronUp, FlipHorizontal2, FlipVertical2, Grid3x3, MoveHorizontal, MoveVertical, Loader2, MoveDiagonal, RotateCcw, Shuffle, X } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import PerspectiveIcon from '@/components/icons/PerspectiveIcon';
import type { PerspectiveTool } from '@/hooks/usePerspectiveTool';
import { MAX_SKEW_DEG, type PerspectiveAdjust, type PerspectiveMode } from '@/lib/perspectiveMath';

interface PerspectivePanelProps {
  tool: PerspectiveTool;
}

const ACCENT = '#00F5FF';

const MODES: { id: PerspectiveMode; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'free', label: 'Free Distort', hint: 'Drag each corner independently.', icon: <MoveDiagonal size={13} /> },
  { id: 'perspective', label: 'Perspective', hint: 'Opposite corners taper together, like a tilting plane.', icon: <PerspectiveIcon size={13} /> },
  { id: 'skew', label: 'Skew', hint: 'Shear horizontally and vertically.', icon: <Shuffle size={13} /> },
];

const SLIDERS: { key: keyof PerspectiveAdjust; label: string; min: number; max: number; unit: string }[] = [
  { key: 'skewX', label: 'Horizontal Skew', min: -MAX_SKEW_DEG, max: MAX_SKEW_DEG, unit: '°' },
  { key: 'skewY', label: 'Vertical Skew', min: -MAX_SKEW_DEG, max: MAX_SKEW_DEG, unit: '°' },
  { key: 'tiltX', label: 'Perspective X Tilt', min: -100, max: 100, unit: '%' },
  { key: 'tiltY', label: 'Perspective Y Tilt', min: -100, max: 100, unit: '%' },
];

const PARAM_ICONS = { skewX: MoveHorizontal, skewY: MoveVertical, tiltX: FlipHorizontal2, tiltY: FlipVertical2 };

function ModeSelector({ tool, iconOnly }: { tool: PerspectiveTool; iconOnly?: boolean }) {
  const mode = tool.ui?.mode ?? 'free';
  return (
    <div
      role="radiogroup"
      aria-label="Distortion mode"
      className={`grid grid-cols-3 gap-1 rounded-xl p-1 ${iconOnly ? 'shrink-0' : 'min-w-0 flex-1'}`}
      style={{ background: 'rgba(255,255,255,0.05)' }}
      data-testid="perspective-mode-selector"
    >
      {MODES.map((m) => {
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={iconOnly ? `${m.label}: ${m.hint}` : m.hint}
            aria-label={m.label}
            onClick={() => tool.setMode(m.id)}
            data-testid={`perspective-mode-${m.id}`}
            className={`flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold transition-colors ${iconOnly ? 'w-10' : ''}`}
            style={{
              color: active ? '#0d1117' : 'rgba(255,255,255,0.7)',
              background: active ? ACCENT : 'transparent',
            }}
          >
            {m.icon}
            {!iconOnly && <span className="truncate">{m.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

function SliderRow({ tool, def }: { tool: PerspectiveTool; def: (typeof SLIDERS)[number] }) {
  const value = tool.ui?.adjust[def.key] ?? 0;
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{def.label}</span>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-primary">
          {Math.round(value)}{def.unit}
        </span>
      </div>
      <Slider
        min={def.min}
        max={def.max}
        step={1}
        value={[value]}
        onValueChange={([v]) => tool.setAdjust({ [def.key]: v })}
        onValueCommit={() => tool.settle()}
        aria-label={def.label}
        data-testid={`perspective-slider-${def.key}`}
      />
    </div>
  );
}

function GridControls({ tool }: { tool: PerspectiveTool }) {
  const on = tool.ui?.gridOn ?? false;
  const divisions = tool.ui?.gridDivisions ?? 4;
  return (
    <div className="min-w-0 space-y-2 border-t border-white/10 pt-2.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-foreground">
          <Grid3x3 size={13} className="shrink-0 text-primary" />
          <span className="truncate">Perspective grid</span>
        </span>
        <Switch checked={on} onCheckedChange={tool.setGrid} aria-label="Toggle perspective grid overlay" data-testid="perspective-grid-toggle" />
      </div>
      {on && (
        <div className="flex min-w-0 items-center gap-1.5" role="radiogroup" aria-label="Grid density">
          {[3, 4, 6, 8].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={divisions === n}
              onClick={() => tool.setGridDivisions(n)}
              className="h-7 min-w-0 flex-1 rounded-lg border text-[10px] font-semibold transition-colors"
              style={{
                borderColor: divisions === n ? 'rgba(0,245,255,0.5)' : 'rgba(255,255,255,0.1)',
                background: divisions === n ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                color: divisions === n ? ACCENT : 'rgba(255,255,255,0.65)',
              }}
            >
              {n}×{n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ResetButton({ tool }: { tool: PerspectiveTool }) {
  const dirty = !!tool.ui?.dirty;
  const busy = !!tool.ui?.busy;
  return (
      <button
        type="button"
        onClick={tool.reset}
        disabled={!dirty || busy}
        aria-label="Reset corners"
        title="Reset corners"
        data-testid="perspective-reset"
        className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-35"
      >
        <RotateCcw size={12} />
        Reset
      </button>
  );
}

function CancelButton({ tool }: { tool: PerspectiveTool }) {
  return (
        <button
          type="button"
          onClick={tool.cancel}
          disabled={!!tool.ui?.busy}
          data-testid="perspective-cancel"
          className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#ff9b9b] transition-colors hover:bg-white/[0.08] disabled:opacity-35"
        >
          <X size={12} />
          Cancel
        </button>
  );
}

function ApplyButton({ tool, iconOnly }: { tool: PerspectiveTool; iconOnly?: boolean }) {
  const dirty = !!tool.ui?.dirty;
  const busy = !!tool.ui?.busy;
  return (
      <button
        type="button"
        onClick={() => { void tool.apply(); }}
        disabled={!dirty || busy}
        data-testid="perspective-apply"
        aria-label="Apply perspective"
        title="Apply perspective"
        className="flex h-8 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-bold transition-opacity disabled:opacity-35"
        style={{ background: ACCENT, color: '#0d1117' }}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : iconOnly && <Check size={16} />}
        {!iconOnly && 'Apply'}
      </button>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <div
      className="w-full min-w-0 max-w-full rounded-2xl border px-3.5 py-3 text-[11px] leading-snug text-muted-foreground"
      style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.25)' }}
      data-testid="perspective-message"
    >
      <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-primary">
        <PerspectiveIcon size={14} />
        Perspective
      </div>
      {children}
    </div>
  );
}

export default function PerspectivePanel({ tool }: PerspectivePanelProps) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [expandedLocal, setExpanded] = useState(false);
  const expanded = expandedLocal || docked;
  const [param, setParam] = useState<keyof PerspectiveAdjust>('skewX');

  if (state.activePanel !== 'perspective') return null;

  const floating = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';

  if (tool.availability !== 'ready' || !tool.ui) {
    return (
      <DockableTray floatingClassName={floating} data-testid="perspective-panel">
        <Message>
          {tool.availability === 'unsupported'
            ? 'This selection cannot be distorted. Select a single image, shape, text or group.'
            : tool.availability === 'no-selection'
              ? 'Select an image, shape, text or group on the canvas to place the 4-corner cage.'
              : tool.availability === 'failed'
                ? 'This object could not be captured for Perspective. Select a different layer, or close this panel and try again.'
                : 'Preparing the high-resolution snapshot…'}
        </Message>
      </DockableTray>
    );
  }

  const modeHint = MODES.find((m) => m.id === tool.ui?.mode)?.hint;

  // Desktop dock: one full-width inspector card.
  if (docked) {
    return (
      <DockableTray floatingClassName={floating} data-testid="perspective-panel">
        <div
          className="w-full min-w-0 max-w-full space-y-3 rounded-2xl border px-3.5 py-3"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <PerspectiveIcon size={14} className="shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-primary">Perspective &amp; Distort</span>
          </div>
          <ModeSelector tool={tool} />
          <p className="min-w-0 text-[10px] leading-snug text-muted-foreground">{modeHint} Sliders adjust from the current shape.</p>
          <div className="min-w-0 space-y-3">
            {SLIDERS.map((def) => <SliderRow key={def.key} tool={tool} def={def} />)}
          </div>
          <GridControls tool={tool} />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
            <ResetButton tool={tool} />
            <CancelButton tool={tool} />
            <ApplyButton tool={tool} />
          </div>
          {tool.ui.error && (
            <p className="text-[11px] font-medium text-[#ff9b9b]" role="alert" data-testid="perspective-error">{tool.ui.error}</p>
          )}
          <p className="text-[10px] text-muted-foreground">
            Snapshot {tool.ui.sourceSize.width}×{tool.ui.sourceSize.height}px · Apply renders at full resolution.
          </p>
        </div>
      </DockableTray>
    );
  }

  // Mobile: quick strip (always visible) + short studio drawer, so the object stays in view.
  const active = SLIDERS.find((d) => d.key === param) ?? SLIDERS[0];
  const ActiveIcon = PARAM_ICONS[active.key];
  const value = tool.ui.adjust[active.key] ?? 0;

  return (
    <DockableTray floatingClassName={floating} data-testid="perspective-panel">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'mb-2 max-h-[min(34vh,300px)] opacity-100' : 'pointer-events-none max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
      >
        <div className="max-h-[min(34vh,300px)] space-y-2.5 overflow-y-auto overscroll-contain px-3.5 pb-3 pt-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 text-[10px] leading-snug text-muted-foreground">{modeHint}</span>
            <ResetButton tool={tool} />
            <CancelButton tool={tool} />
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2.5">
            {SLIDERS.map((def) => <SliderRow key={def.key} tool={tool} def={def} />)}
          </div>
          <GridControls tool={tool} />
        </div>
      </div>
      {tool.ui.error && (
        <p className="mb-1.5 rounded-xl bg-[#11141A] px-3 py-1.5 text-center text-[11px] font-medium text-[#ff9b9b]" role="alert" data-testid="perspective-error">
          {tool.ui.error}
        </p>
      )}
      {/* Narrow phones wrap modes + Apply onto a second row so the slider keeps its width. */}
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-2xl px-2.5 py-2.5"
        style={{
          background: '#11141A',
          border: '1px solid rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
        data-testid="perspective-mini-bar"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-12 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] text-primary hover:bg-primary/10"
              aria-label={`Perspective parameter: ${active.label}`}
              title={active.label}
              data-testid="perspective-param"
            >
              <ActiveIcon size={14} />
              <ChevronDown size={11} className="shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="z-[10000] w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Perspective parameter</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={active.key} onValueChange={(v) => setParam(v as keyof PerspectiveAdjust)}>
              {SLIDERS.map((def) => {
                const Icon = PARAM_ICONS[def.key];
                return (
                  <DropdownMenuRadioItem key={def.key} value={def.key} className="gap-2 text-xs data-[state=checked]:text-primary">
                    <Icon size={14} className="text-primary" />
                    <span>{def.label}</span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1 px-1">
          <Slider
            min={active.min}
            max={active.max}
            step={1}
            value={[value]}
            onValueChange={([v]) => tool.setAdjust({ [active.key]: v })}
            onValueCommit={() => tool.settle()}
            aria-label={active.label}
            data-testid="perspective-quick-slider"
          />
        </div>
        <span className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">
          {Math.round(value)}{active.unit}
        </span>
        <div className="order-last flex w-full items-center justify-between gap-2 sm:order-none sm:w-auto">
          <ModeSelector tool={tool} iconOnly />
          <ApplyButton tool={tool} iconOnly />
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Collapse perspective controls' : 'Expand perspective controls'}
          aria-expanded={expanded}
          data-dock-toggle="true"
          data-testid="perspective-expand"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{ color: ACCENT, background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
