import { useState } from 'react';
import {
  Check, ChevronDown, ChevronUp, Contrast, Feather, ImageOff, Loader2, Pipette, RotateCcw,
  ScanLine, SlidersHorizontal, X, type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Slider } from '@/components/ui/slider';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import type { BackgroundRemoverTool } from '@/hooks/useBackgroundRemoverTool';
import type { BgRemoveMode } from '@/lib/backgroundRemoval';

const ACCENT = '#00F5FF';
const FLOATING = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';
const SECONDARY = 'flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium transition-colors hover:bg-white/[0.08]';

type ParamId = 'sensitivity' | 'feather' | 'refine';

const PARAMS: { id: ParamId; label: string; long: string; icon: LucideIcon }[] = [
  { id: 'sensitivity', label: 'Sensitivity', long: 'Sensitivity / Threshold', icon: SlidersHorizontal },
  { id: 'feather', label: 'Edge Feather', long: 'Edge Feather', icon: Feather },
  { id: 'refine', label: 'Edge Refine', long: 'Edge Refine / Spill Suppression', icon: Contrast },
];

const MODES: { id: BgRemoveMode; label: string; icon: LucideIcon }[] = [
  { id: 'auto', label: 'Auto Edge / Border', icon: ScanLine },
  { id: 'tap', label: 'Tap Color Sample', icon: Pipette },
];

function Controls({ tool }: { tool: BackgroundRemoverTool }) {
  return (
    <div className="min-w-0 space-y-3">
      <div role="radiogroup" aria-label="Removal mode" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.05] p-1">
        {MODES.map(({ id, label, icon: Icon }) => {
          const active = tool.params.mode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => tool.update({ mode: id })}
              data-testid={`bg-remover-mode-${id}`}
              className="flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-semibold transition-colors"
              style={{ color: active ? '#0d1117' : 'rgba(255,255,255,0.7)', background: active ? ACCENT : 'transparent' }}
            >
              <Icon size={13} className="shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
      {PARAMS.map(({ id, long }) => (
        <div key={id} className="min-w-0 space-y-1.5">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{long}</span>
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-primary">{tool.params[id]}%</span>
          </div>
          <Slider min={0} max={100} step={1} value={[tool.params[id]]} onValueChange={([v]) => tool.update({ [id]: v })} aria-label={long} />
        </div>
      ))}
    </div>
  );
}

function ResetButton({ tool }: { tool: BackgroundRemoverTool }) {
  return (
    <button type="button" onClick={tool.reset} disabled={!tool.hasImage} data-testid="bg-remover-reset" className={`${SECONDARY} text-slate-200 disabled:opacity-35`}>
      <RotateCcw size={12} />
      Reset
    </button>
  );
}

function CancelButton({ tool }: { tool: BackgroundRemoverTool }) {
  return (
    <button type="button" onClick={tool.cancel} data-testid="bg-remover-cancel" className={`${SECONDARY} text-[#ff9b9b]`}>
      <X size={12} />
      Cancel
    </button>
  );
}

function ApplyButton({ tool, iconOnly }: { tool: BackgroundRemoverTool; iconOnly?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => void tool.apply()}
      disabled={!tool.canApply}
      aria-label="Apply background removal"
      title="Apply"
      data-testid="bg-remover-apply"
      className={`flex h-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold transition-opacity disabled:opacity-35 ${iconOnly ? 'w-8' : 'px-3.5'}`}
      style={{ background: ACCENT, color: '#0d1117' }}
    >
      {tool.busy ? <Loader2 size={15} className="animate-spin" /> : iconOnly ? <Check size={16} strokeWidth={3} /> : 'Apply'}
    </button>
  );
}

export default function BackgroundRemoverPanel({ tool }: { tool: BackgroundRemoverTool }) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [expanded, setExpanded] = useState(false);
  const [param, setParam] = useState<ParamId>('sensitivity');

  if (state.activePanel !== 'backgroundRemover') return null;

  const hint = tool.message ?? (tool.hasImage ? null : 'Select an image on the canvas to remove its background.');
  const samples = tool.params.mode === 'tap' && tool.sampleCount > 0
    ? `${tool.sampleCount} colour${tool.sampleCount > 1 ? 's' : ''} sampled. Tap more to add.`
    : null;

  // Desktop dock: one full-width inspector card.
  if (docked) {
    return (
      <DockableTray floatingClassName={FLOATING} data-testid="bg-remover-panel">
        <div
          className="w-full min-w-0 max-w-full space-y-3 rounded-2xl border px-3.5 py-3"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <ImageOff size={14} className="shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-primary">Background Remover Studio</span>
          </div>
          {(hint ?? samples) && (
            <p className="text-[11px] leading-snug text-muted-foreground" data-testid="bg-remover-message">{hint ?? samples}</p>
          )}
          <Controls tool={tool} />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
            <ResetButton tool={tool} />
            <CancelButton tool={tool} />
            <ApplyButton tool={tool} />
          </div>
        </div>
      </DockableTray>
    );
  }

  const active = PARAMS.find((p) => p.id === param) ?? PARAMS[0];
  const ActiveIcon = active.icon;

  // Mobile: collapsible drawer above an always-visible mini bar.
  return (
    <DockableTray floatingClassName={FLOATING} data-testid="bg-remover-panel">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'visible mb-2 max-h-[min(40vh,340px)] opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0'
        }`}
        style={{ background: '#11141A', border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent' }}
      >
        <div className="max-h-[min(40vh,340px)] space-y-3 overflow-y-auto overscroll-contain px-3.5 pb-3.5 pt-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-primary">Background Remover Studio</span>
            <ResetButton tool={tool} />
            <CancelButton tool={tool} />
          </div>
          <Controls tool={tool} />
        </div>
      </div>
      {(hint ?? samples) && (
        <p
          className="mb-1.5 rounded-full px-3 py-1 text-center text-[10px] leading-snug"
          style={{ background: 'rgba(17,20,26,0.92)', color: ACCENT, border: '1px solid rgba(0,245,255,0.2)' }}
          data-testid="bg-remover-hint"
        >
          {hint ?? samples}
        </p>
      )}
      <div
        className="flex items-center gap-1.5 rounded-2xl px-2 py-2.5"
        style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
        data-testid="bg-remover-mini-bar"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-11 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] text-primary hover:bg-primary/10"
              aria-label={`Background remover parameter: ${active.label}`}
              title={active.label}
              data-testid="bg-remover-param"
            >
              <ActiveIcon size={14} />
              <ChevronDown size={11} className="shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="z-[10000] w-48 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Parameter</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={active.id} onValueChange={(v) => setParam(v as ParamId)}>
              {PARAMS.map(({ id, label, icon: Icon }) => (
                <DropdownMenuRadioItem key={id} value={id} className="gap-2 text-xs data-[state=checked]:text-primary">
                  <Icon size={14} className="text-primary" />
                  <span>{label}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1 px-1">
          <Slider min={0} max={100} step={1} value={[tool.params[active.id]]} onValueChange={([v]) => tool.update({ [active.id]: v })} aria-label={active.label} />
        </div>
        <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">{tool.params[active.id]}%</span>
        <ApplyButton tool={tool} iconOnly />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Collapse background remover controls' : 'Expand background remover controls'}
          data-dock-toggle="true"
          data-testid="bg-remover-expand"
          className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ color: ACCENT, background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
