import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Contrast, Feather, Pipette, RotateCcw, Replace, SlidersHorizontal, X, type LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ColorPicker from './ColorPicker';
import { colorToHexInput, formatRgba, parseColor } from './colorUtils';
import { Slider } from '@/components/ui/slider';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import ColorEraserIcon from '@/components/icons/ColorEraserIcon';
import type { ColorEraserTool } from '@/hooks/useColorEraserTool';
import type { ColorEraserMode } from '@/lib/colorReplace';

interface ColorEraserPanelProps {
  tool: ColorEraserTool;
}

const ACCENT = '#00F5FF';
const SWATCHES = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00F5FF', '#0a84ff', '#7B2FFF', '#ff2d92', '#ffffff', '#000000'];
const FLOATING = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';

type EraserParam = 'tolerance' | 'softness' | 'shading';

const PARAMS: { id: EraserParam; label: string; icon: LucideIcon }[] = [
  { id: 'tolerance', label: 'Tolerance', icon: SlidersHorizontal },
  { id: 'softness', label: 'Softness / Feather', icon: Feather },
  { id: 'shading', label: 'Shade Preservation', icon: Contrast },
];

const MODES: { id: ColorEraserMode; label: string; icon: React.ReactNode }[] = [
  { id: 'erase', label: 'Erase Color', icon: <ColorEraserIcon size={13} /> },
  { id: 'replace', label: 'Replace Color', icon: <Replace size={13} /> },
];

function ModeSelector({ tool, iconOnly }: { tool: ColorEraserTool; iconOnly?: boolean }) {
  return (
    <div
      role="radiogroup"
      aria-label="Color eraser mode"
      className={`grid grid-cols-2 gap-0.5 rounded-xl ${iconOnly ? 'shrink-0 p-0.5' : 'min-w-0 flex-1 p-1'}`}
      style={{ background: 'rgba(255,255,255,0.05)' }}
      data-testid="color-eraser-mode-selector"
    >
      {MODES.map((m) => {
        const active = tool.settings.mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => tool.update({ mode: m.id })}
            aria-label={m.label}
            title={m.label}
            data-testid={`color-eraser-mode-${m.id}`}
            className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[10px] font-semibold transition-colors ${iconOnly ? 'w-7' : 'min-w-0 truncate px-1'}`}
            style={{ color: active ? '#0d1117' : 'rgba(255,255,255,0.7)', background: active ? ACCENT : 'transparent' }}
          >
            {m.icon}
            {!iconOnly && <span className="truncate">{m.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

function SliderRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-primary">{Math.round(value)}%</span>
      </div>
      <Slider min={0} max={100} step={1} value={[value]} onValueChange={([v]) => onChange(v)} aria-label={label} />
    </div>
  );
}

function ScopeToggle({ tool }: { tool: ColorEraserTool }) {
  const { contiguous } = tool.settings;
  return (
    <div className="min-w-0 space-y-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Match area</span>
      <div role="radiogroup" aria-label="Match area" className="grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: 'rgba(255,255,255,0.05)' }}>
        {[{ v: true, l: 'Contiguous' }, { v: false, l: 'Global' }].map((o) => (
          <button
            key={o.l}
            type="button"
            role="radio"
            aria-checked={contiguous === o.v}
            onClick={() => tool.update({ contiguous: o.v })}
            data-testid={`color-eraser-scope-${o.l.toLowerCase()}`}
            className="h-8 min-w-0 truncate rounded-lg px-1 text-[10px] font-semibold transition-colors"
            style={{ color: contiguous === o.v ? '#0d1117' : 'rgba(255,255,255,0.7)', background: contiguous === o.v ? ACCENT : 'transparent' }}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

const revealPicker = (node: HTMLDivElement | null) => node?.scrollIntoView({ block: 'nearest' });

function ReplacementPicker({ tool, studio }: { tool: ColorEraserTool; studio?: boolean }) {
  const color = tool.settings.replacement;
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0 space-y-2">
      {studio ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          data-testid="color-eraser-replacement-input"
          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5"
        >
          <span className="truncate text-[11px] text-muted-foreground">Replacement color</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="h-5 w-5 rounded-md border border-white/20" style={{ background: color }} />
            <span className="font-mono text-[10px] text-muted-foreground">{color.toUpperCase()}</span>
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          data-testid="color-eraser-replacement-input"
          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border bg-[#0d1117] px-2 py-1.5"
          style={{ borderColor: open ? ACCENT : 'rgba(255,255,255,0.1)' }}
        >
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Replacement color</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="h-5 w-5 rounded-md border border-white/20" style={{ background: color }} />
            <span className="font-mono text-[10px] uppercase text-foreground">{color}</span>
            <Pipette size={12} style={{ color: ACCENT }} />
          </span>
        </button>
      )}
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {SWATCHES.map((c) => {
          const active = color.toLowerCase() === c.toLowerCase();
          return (
            <button
              key={c}
              type="button"
              aria-label={`Use ${c}`}
              aria-pressed={active}
              onClick={() => tool.update({ replacement: c })}
              className="h-6 w-6 rounded-full border"
              style={{ background: c, borderColor: active ? ACCENT : 'rgba(255,255,255,0.2)', boxShadow: active ? `0 0 0 2px ${ACCENT}55` : undefined }}
            />
          );
        })}
      </div>
      {open && (
        <div
          ref={revealPicker}
          className="rounded-xl border border-white/10 bg-[#0d1117] p-2"
          data-testid="color-eraser-color-picker"
        >
          {/* The picker speaks rgba(); passing the same form back keeps its hue steady on greys. */}
          <ColorPicker
            value={formatRgba(parseColor(color))}
            onChange={(next) => tool.update({ replacement: colorToHexInput(parseColor(next)) })}
          />
        </div>
      )}
    </div>
  );
}

function TargetChip({ tool }: { tool: ColorEraserTool }) {
  const t = tool.ui.target;
  return (
    <div className="flex min-w-0 items-center gap-2" data-testid="color-eraser-target">
      <span
        className="h-7 w-7 shrink-0 rounded-lg border border-white/20"
        style={{ background: t?.hex ?? 'transparent', backgroundImage: t ? undefined : 'repeating-conic-gradient(#2a2f3a 0% 25%, #1a1d25 0% 50%)', backgroundSize: '8px 8px' }}
      />
      <div className="min-w-0 text-[11px] leading-snug">
        {t ? (
          <>
            <span className="font-mono uppercase text-foreground">{t.hex}</span>
            <span className="text-muted-foreground"> · tap to re-pick</span>
          </>
        ) : (
          <span className="text-muted-foreground">Tap a color on an image to target it.</span>
        )}
      </div>
    </div>
  );
}

function ResetButton({ tool }: { tool: ColorEraserTool }) {
  return (
    <button
      type="button"
      onClick={tool.reset}
      disabled={!tool.ui.dirty}
      aria-label="Reset to original"
      title="Reset to original"
      data-testid="color-eraser-reset"
      className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-35"
    >
      <RotateCcw size={12} />
      Reset
    </button>
  );
}

function CloseButton({ tool }: { tool: ColorEraserTool }) {
  return (
    <button
      type="button"
      onClick={tool.close}
      data-testid="color-eraser-close"
      className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#ff9b9b] transition-colors hover:bg-white/[0.08]"
    >
      <X size={12} />
      Close
    </button>
  );
}

function ApplyButton({ tool, iconOnly }: { tool: ColorEraserTool; iconOnly?: boolean }) {
  return (
    <button
      type="button"
      onClick={tool.apply}
      disabled={!tool.ui.dirty}
      aria-label="Apply color change"
      title="Apply"
      data-testid="color-eraser-apply"
      className={`flex h-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold transition-opacity disabled:opacity-35 ${iconOnly ? 'w-8' : 'px-3.5'}`}
      style={{ background: ACCENT, color: '#0d1117' }}
    >
      {iconOnly ? <Check size={16} strokeWidth={3} /> : 'Apply'}
    </button>
  );
}

const studioChip = (on = false) => `shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${on
  ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-[#00F5FF]/40 hover:text-[#00F5FF]'} disabled:cursor-not-allowed disabled:opacity-40`;

function StudioSlider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <span className="font-mono text-[11px] text-primary">{Math.round(value)}%</span>
      </div>
      <Slider min={0} max={100} step={1} value={[value]} onValueChange={([v]) => onChange(v)} aria-label={label} />
    </div>
  );
}

function StudioMode({ tool }: { tool: ColorEraserTool }) {
  return (
    <div className="space-y-2">
      <span className="text-[11px] text-muted-foreground">Mode</span>
      <div role="radiogroup" aria-label="Color eraser mode" className="flex flex-wrap gap-2" data-testid="color-eraser-mode-selector">
        {MODES.map((m) => {
          const active = tool.settings.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => tool.update({ mode: m.id })}
              data-testid={`color-eraser-mode-${m.id}`}
              className={studioChip(active)}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StudioScope({ tool }: { tool: ColorEraserTool }) {
  const { contiguous } = tool.settings;
  return (
    <div className="space-y-2">
      <span className="text-[11px] text-muted-foreground">Match area</span>
      <div role="radiogroup" aria-label="Match area" className="flex flex-wrap gap-2">
        {[{ v: true, l: 'Contiguous' }, { v: false, l: 'Global' }].map((o) => (
          <button
            key={o.l}
            type="button"
            role="radio"
            aria-checked={contiguous === o.v}
            onClick={() => tool.update({ contiguous: o.v })}
            data-testid={`color-eraser-scope-${o.l.toLowerCase()}`}
            className={studioChip(contiguous === o.v)}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

function StudioTarget({ tool }: { tool: ColorEraserTool }) {
  const t = tool.ui.target;
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5" data-testid="color-eraser-target">
      <span className="text-[11px] text-muted-foreground">Target color</span>
      <div className="flex items-center gap-2">
        <div
          className="h-5 w-5 rounded-md border border-white/20"
          style={{ background: t?.hex ?? 'transparent', backgroundImage: t ? undefined : 'repeating-conic-gradient(#2a2f3a 0% 25%, #1a1d25 0% 50%)', backgroundSize: '6px 6px' }}
        />
        <span className="font-mono text-[10px] text-muted-foreground">{t ? t.hex.toUpperCase() : 'No color selected'}</span>
      </div>
    </div>
  );
}

function Controls({ tool }: { tool: ColorEraserTool }) {
  const { settings } = tool;
  return (
    <div className="min-w-0 space-y-3">
      <SliderRow label="Tolerance" value={settings.tolerance} onChange={(v) => tool.update({ tolerance: v })} />
      <SliderRow label="Softness / Feather" value={settings.softness} onChange={(v) => tool.update({ softness: v })} />
      <ScopeToggle tool={tool} />
      {settings.mode === 'replace' && (
        <>
          <ReplacementPicker tool={tool} />
          <SliderRow label="Shade Preservation" value={settings.shading} onChange={(v) => tool.update({ shading: v })} />
        </>
      )}
    </div>
  );
}

export default function ColorEraserPanel({ tool }: ColorEraserPanelProps) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [expandedLocal, setExpanded] = useState(false);
  const expanded = expandedLocal || docked;
  const [param, setParam] = useState<EraserParam>('tolerance');

  if (state.activePanel !== 'colorEraser') return null;

  const message = tool.ui.message && (
    <p className="min-w-0 text-[10px] leading-snug text-muted-foreground" data-testid="color-eraser-message">{tool.ui.message}</p>
  );

  // Desktop dock: same studio drawer card as Eraser Studio / 3D Extrusion Studio.
  if (docked) {
    const { settings: ds } = tool;
    return (
      <DockableTray floatingClassName={FLOATING} data-testid="color-eraser-panel">
        <div
          className="overflow-hidden rounded-2xl"
          style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.25)', boxShadow: '0 -8px 30px rgba(0,0,0,0.45)' }}
        >
          <div className="space-y-4 px-4 pb-4 pt-3">
            <div className="flex items-center gap-2">
              <ColorEraserIcon size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Color Eraser &amp; Replacer</span>
            </div>
            <StudioMode tool={tool} />
            <div className="space-y-3 border-t border-border pt-3">
              <StudioTarget tool={tool} />
              {ds.mode === 'replace' && <ReplacementPicker tool={tool} studio />}
              {message}
            </div>
            <div className="space-y-3 border-t border-border pt-3">
              <StudioSlider label="Tolerance" value={ds.tolerance} onChange={(v) => tool.update({ tolerance: v })} />
              <StudioSlider label="Softness / Feather" value={ds.softness} onChange={(v) => tool.update({ softness: v })} />
              {ds.mode === 'replace' && (
                <StudioSlider label="Shade Preservation" value={ds.shading} onChange={(v) => tool.update({ shading: v })} />
              )}
            </div>
            <div className="border-t border-border pt-3">
              <StudioScope tool={tool} />
            </div>
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <button type="button" className={`${studioChip()} inline-flex items-center gap-1`} onClick={tool.reset} disabled={!tool.ui.dirty} data-testid="color-eraser-reset">
                <RotateCcw size={12} />Reset
              </button>
              <button type="button" className={studioChip()} onClick={tool.close} data-testid="color-eraser-close">Close</button>
              <button type="button" className={studioChip(true)} onClick={tool.apply} disabled={!tool.ui.dirty} data-testid="color-eraser-apply" aria-label="Apply color change">Apply</button>
            </div>
          </div>
        </div>
      </DockableTray>
    );
  }

  const { settings } = tool;
  const params = PARAMS.filter((p) => p.id !== 'shading' || settings.mode === 'replace');
  // Shade preservation does not exist in erase mode, so fall back to Tolerance.
  const active = params.find((p) => p.id === param) ?? params[0];
  const ActiveIcon = active.icon;
  const value = settings[active.id];

  // Mobile: collapsible drawer above an always-visible mini bar.
  return (
    <DockableTray floatingClassName={FLOATING} data-testid="color-eraser-panel">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'visible mb-2 max-h-[min(38vh,340px)] opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
      >
        <div className="max-h-[min(38vh,340px)] space-y-3 overflow-y-auto overscroll-contain px-3.5 pb-3.5 pt-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <TargetChip tool={tool} />
            </div>
            <ResetButton tool={tool} />
            <CloseButton tool={tool} />
          </div>
          <Controls tool={tool} />
        </div>
      </div>
      {(!tool.ui.target || tool.ui.message) && (
        <p
          className="mb-1.5 rounded-full px-3 py-1 text-center text-[10px] leading-snug"
          style={{ background: 'rgba(17,20,26,0.92)', color: ACCENT, border: '1px solid rgba(0,245,255,0.2)' }}
          data-testid="color-eraser-hint"
        >
          {tool.ui.message ?? 'Tap a color on the image to target it'}
        </p>
      )}
      <div
        className="flex items-center gap-1 rounded-2xl px-2 py-2.5"
        style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
        data-testid="color-eraser-mini-bar"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="relative flex h-8 w-11 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] text-primary hover:bg-primary/10"
              aria-label={`Color eraser parameter: ${active.label}`}
              title={active.label}
              data-testid="color-eraser-param"
            >
              <ActiveIcon size={14} />
              <ChevronDown size={11} className="shrink-0" />
              {tool.ui.target && (
                <span
                  className="absolute -right-1 -top-1 h-3 w-3 rounded-full border border-white/60"
                  style={{ background: tool.ui.target.hex }}
                  title={`Target ${tool.ui.target.hex}`}
                />
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="z-[10000] w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Parameter</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={active.id} onValueChange={(v) => setParam(v as EraserParam)}>
              {params.map(({ id, label, icon: Icon }) => (
                <DropdownMenuRadioItem key={id} value={id} className="gap-2 text-xs data-[state=checked]:text-primary">
                  <Icon size={14} className="text-primary" />
                  <span>{label}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Match area</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={settings.contiguous ? 'contiguous' : 'global'} onValueChange={(v) => tool.update({ contiguous: v === 'contiguous' })}>
              <DropdownMenuRadioItem value="contiguous" className="text-xs data-[state=checked]:text-primary">Contiguous</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="global" className="text-xs data-[state=checked]:text-primary">Global</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1 px-1">
          <Slider min={0} max={100} step={1} value={[value]} onValueChange={([v]) => tool.update({ [active.id]: v })} aria-label={active.label} />
        </div>
        <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">{Math.round(value)}%</span>
        <ModeSelector tool={tool} iconOnly />
        <ApplyButton tool={tool} iconOnly />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Collapse color eraser controls' : 'Expand color eraser controls'}
          data-dock-toggle="true"
          data-testid="color-eraser-expand"
          className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ color: ACCENT, background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
