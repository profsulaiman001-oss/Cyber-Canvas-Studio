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
import DockableTray, { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import PerspectiveIcon from '@/components/icons/PerspectiveIcon';
import type { PerspectiveTool } from '@/hooks/usePerspectiveTool';
import { MAX_SKEW_DEG, type PerspectiveAdjust, type PerspectiveMode } from '@/lib/perspectiveMath';

interface PerspectivePanelProps {
  tool: PerspectiveTool;
}

const ACCENT = '#00F5FF';

const MODES: { id: PerspectiveMode; label: string; icon: ReactNode }[] = [
  { id: 'free', label: 'Free Distort', icon: <MoveDiagonal size={13} /> },
  { id: 'perspective', label: 'Perspective', icon: <PerspectiveIcon size={13} /> },
  { id: 'skew', label: 'Skew', icon: <Shuffle size={13} /> },
];

const SLIDERS: { key: keyof PerspectiveAdjust; label: string; min: number; max: number; unit: string }[] = [
  { key: 'skewX', label: 'Horizontal skew', min: -MAX_SKEW_DEG, max: MAX_SKEW_DEG, unit: '°' },
  { key: 'skewY', label: 'Vertical skew', min: -MAX_SKEW_DEG, max: MAX_SKEW_DEG, unit: '°' },
  { key: 'tiltX', label: 'Perspective X tilt', min: -100, max: 100, unit: '%' },
  { key: 'tiltY', label: 'Perspective Y tilt', min: -100, max: 100, unit: '%' },
];

const PARAM_ICONS = { skewX: MoveHorizontal, skewY: MoveVertical, tiltX: FlipHorizontal2, tiltY: FlipVertical2 };

function ModeSelector({ tool }: { tool: PerspectiveTool }) {
  const mode = tool.ui?.mode ?? 'free';
  return (
    <div
      role="radiogroup"
      aria-label="Distortion mode"
      className="grid min-w-0 grid-cols-3 gap-1 rounded-xl p-1"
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
            title={m.label}
            aria-label={m.label}
            onClick={() => tool.setMode(m.id)}
            data-testid={`perspective-mode-${m.id}`}
            className="flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold transition-colors"
            style={{
              color: active ? '#0d1117' : 'rgba(255,255,255,0.7)',
              background: active ? ACCENT : 'transparent',
            }}
          >
            {m.icon}
            <span className="truncate">{m.label}</span>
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
  const dirty = !!tool.ui?.canReset;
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

function ApplyButton({ tool }: { tool: PerspectiveTool }) {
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
        className="flex h-8 min-w-[72px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-bold transition-opacity disabled:opacity-35"
        style={{ background: ACCENT, color: '#0d1117' }}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
        Apply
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

function ExpandedBody({ tool }: { tool: PerspectiveTool }) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex min-w-0 items-center gap-2">
        <PerspectiveIcon size={14} className="shrink-0 text-primary" />
        <span className="truncate text-xs font-semibold text-primary">Perspective &amp; Distort</span>
      </div>
      <ModeSelector tool={tool} />
      <div className="min-w-0 space-y-3">
        {SLIDERS.map((def) => <SliderRow key={def.key} tool={tool} def={def} />)}
      </div>
      <GridControls tool={tool} />
      {tool.ui?.error && (
        <p className="text-[11px] font-medium text-[#ff9b9b]" role="alert" data-testid="perspective-error">{tool.ui.error}</p>
      )}
      <div className="flex min-w-0 items-center justify-end gap-2 border-t border-white/10 pt-3">
        <ResetButton tool={tool} />
        <CancelButton tool={tool} />
        <ApplyButton tool={tool} />
      </div>
    </div>
  );
}

const studioChip = (on = false) => `shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${on
  ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-[#00F5FF]/40 hover:text-[#00F5FF]'} disabled:cursor-not-allowed disabled:opacity-40`;

/** Mobile sheet, laid out like Color Eraser / Shadow / 3D Extrusion Studio. */
function MobileStudio({ tool }: { tool: PerspectiveTool }) {
  const mode = tool.ui?.mode ?? 'free';
  const gridOn = tool.ui?.gridOn ?? false;
  const divisions = tool.ui?.gridDivisions ?? 4;
  const busy = !!tool.ui?.busy;
  return (
    <>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 pb-3 pt-3">
        <div className="flex items-center gap-2">
          <PerspectiveIcon size={14} className="text-primary" />
          <span className="text-xs font-semibold text-primary">Perspective Studio</span>
        </div>
        <div className="space-y-2">
          <span className="text-[11px] text-muted-foreground">Distortion mode</span>
          <div role="radiogroup" aria-label="Distortion mode" className="flex flex-wrap gap-2" data-testid="perspective-mode-selector">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                onClick={() => tool.setMode(m.id)}
                data-testid={`perspective-mode-${m.id}`}
                className={`${studioChip(mode === m.id)} inline-flex items-center gap-1`}
              >
                {m.icon}
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3 border-t border-border pt-3">
          {SLIDERS.map((def) => {
            const value = tool.ui?.adjust[def.key] ?? 0;
            return (
              <div key={def.key} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">{def.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-primary">{Math.round(value)}{def.unit}</span>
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
          })}
        </div>
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">Perspective grid</span>
            <Switch checked={gridOn} onCheckedChange={tool.setGrid} aria-label="Toggle perspective grid overlay" data-testid="perspective-grid-toggle" />
          </div>
          {gridOn && (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Grid density">
              {[3, 4, 6, 8].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={divisions === n} onClick={() => tool.setGridDivisions(n)} className={studioChip(divisions === n)}>
                  {n}×{n}
                </button>
              ))}
            </div>
          )}
        </div>
        {tool.ui?.error && (
          <p className="text-[11px] font-medium text-[#ff9b9b]" role="alert" data-testid="perspective-error">{tool.ui.error}</p>
        )}
      </div>
      {/* Pinned below the scroll area so Apply is always reachable. */}
      <div className="mx-4 flex shrink-0 justify-end gap-2 border-t border-border py-3">
        <button type="button" className={`${studioChip()} inline-flex items-center gap-1`} onClick={tool.reset} disabled={!tool.ui?.canReset || busy} data-testid="perspective-reset">
          <RotateCcw size={12} />Reset
        </button>
        <button type="button" className={studioChip()} onClick={tool.cancel} disabled={busy} data-testid="perspective-cancel">Cancel</button>
        <button type="button" className={`${studioChip(true)} inline-flex items-center gap-1`} onClick={() => { void tool.apply(); }} disabled={!tool.ui?.dirty || busy} data-testid="perspective-apply" aria-label="Apply perspective">
          {busy && <Loader2 size={12} className="animate-spin" />}Apply
        </button>
      </div>
    </>
  );
}

export default function PerspectivePanel({ tool }: PerspectivePanelProps) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [expandedLocal, setExpanded] = useState(false);
  const expanded = expandedLocal || docked;
  const [param, setParam] = useState<keyof PerspectiveAdjust>('skewX');

  if (state.activePanel !== 'perspective') return null;

  const floating = MINI_TRAY_FLOATING;

  // Only real dead ends get a message; an eligible selection shows controls at once.
  if (tool.availability !== 'ready') {
    return (
      <DockableTray floatingClassName={floating} data-testid="perspective-panel">
        <Message>
          {tool.availability === 'unsupported'
            ? 'This selection cannot be distorted. Select a single image, shape, text or group.'
            : tool.availability === 'no-selection'
              ? 'Select an image, shape, text or group on the canvas to place the 4-corner cage.'
              : 'This object could not be captured for Perspective. Select a different layer, or close this panel and try again.'}
        </Message>
      </DockableTray>
    );
  }

  // Desktop dock: one full-width inspector card.
  if (docked) {
    return (
      <DockableTray floatingClassName={floating} data-testid="perspective-panel">
        <div
          className="w-full min-w-0 max-w-full rounded-2xl border px-3.5 py-3"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
        >
          <ExpandedBody tool={tool} />
        </div>
      </DockableTray>
    );
  }

  // Mobile: quick strip (always visible) + short studio drawer, so the object stays in view.
  const active = SLIDERS.find((d) => d.key === param) ?? SLIDERS[0];
  const ActiveIcon = PARAM_ICONS[active.key];
  const value = tool.ui?.adjust[active.key] ?? 0;

  return (
    <DockableTray floatingClassName={floating} data-testid="perspective-panel">
      <div
        className={`flex flex-col overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'visible mb-2 max-h-[min(44vh,420px)] opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
        data-testid="perspective-studio"
      >
        <MobileStudio tool={tool} />
      </div>
      {tool.ui?.error && !expanded && (
        <p className="mb-1.5 rounded-xl bg-[#11141A] px-3 py-1.5 text-center text-[11px] font-medium text-[#ff9b9b]" role="alert" data-testid="perspective-error">
          {tool.ui.error}
        </p>
      )}
      <div
        className="flex w-full items-center gap-2 rounded-2xl px-2.5 py-2.5"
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
        <div className="min-w-0 w-full flex-1">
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
        <span className="min-w-[42px] shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">
          {Math.round(value)}{active.unit}
        </span>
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
