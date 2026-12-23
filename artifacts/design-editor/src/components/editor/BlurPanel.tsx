import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Focus, Loader2, RotateCcw, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import BlurIcon from '@/components/icons/BlurIcon';
import { BLUR_LIMITS, type BlurSettings, type BlurTool } from '@/hooks/useBlurTool';

const ACCENT = '#00F5FF';
const FLOATING = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';

type NumKey = 'size' | 'strength' | 'hardness' | 'radius' | 'feather';

const META: Record<NumKey, { label: string; unit: string }> = {
  size: { label: 'Size', unit: 'px' },
  strength: { label: 'Strength', unit: '%' },
  hardness: { label: 'Hardness / Feather', unit: '%' },
  radius: { label: 'Blur radius', unit: 'px' },
  feather: { label: 'Feather / Transition', unit: '%' },
};

/** Mobile mode switcher: brush + both focus shapes in one dropdown. */
type ModeKey = 'brush' | 'radial' | 'linear';
const MODE_ITEMS: { id: ModeKey; label: string }[] = [
  { id: 'brush', label: 'Blur Brush' },
  { id: 'radial', label: 'Focus Blur · Radial' },
  { id: 'linear', label: 'Focus Blur · Tilt-Shift' },
];
const modeKey = (s: BlurSettings): ModeKey => (s.mode === 'brush' ? 'brush' : s.shape);
const applyModeKey = (tool: BlurTool, k: ModeKey) =>
  tool.update(k === 'brush' ? { mode: 'brush' } : { mode: 'focus', shape: k });

// `studio` = the mobile expanded card, styled like Eraser Studio. The desktop dock keeps its own styling.
const STUDIO_LABEL = 'truncate text-[11px] text-muted-foreground';
const DOCK_LABEL = 'truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const chip = (on: boolean) => `shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${on
  ? 'border-[#00F5FF] bg-[#00F5FF]/15 text-[#00F5FF]' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-[#00F5FF]/40 hover:text-[#00F5FF]'}`;

function SliderRow({ tool, k, studio }: { tool: BlurTool; k: NumKey; studio?: boolean }) {
  const m = META[k];
  const lim = BLUR_LIMITS[k];
  const value = tool.settings[k];
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className={studio ? STUDIO_LABEL : DOCK_LABEL}>{m.label}</span>
        <span className={`shrink-0 font-mono tabular-nums text-primary ${studio ? 'text-[11px]' : 'text-[10px]'}`}>{Math.round(value)}{m.unit}</span>
      </div>
      <Slider
        min={lim.min}
        max={lim.max}
        step={1}
        value={[value]}
        onValueChange={([v]) => tool.update({ [k]: v })}
        aria-label={m.label}
        data-testid={`blur-slider-${k}`}
      />
    </div>
  );
}

function Segmented<T extends string>({
  label, value, items, onChange, testId, studio,
}: { label: string; value: T; items: { id: T; label: string }[]; onChange: (v: T) => void; testId: string; studio?: boolean }) {
  if (studio) {
    return (
      <div className="min-w-0 space-y-2">
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2" data-testid={testId}>
          {items.map((it) => (
            <button key={it.id} type="button" role="radio" aria-checked={it.id === value} onClick={() => onChange(it.id)}
              data-testid={`${testId}-${it.id}`} className={chip(it.id === value)}>
              {it.label}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid gap-1 rounded-xl p-1"
        style={{ background: 'rgba(255,255,255,0.05)', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
        data-testid={testId}
      >
        {items.map((it) => {
          const on = it.id === value;
          return (
            <button
              key={it.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(it.id)}
              data-testid={`${testId}-${it.id}`}
              className="h-8 min-w-0 truncate rounded-lg px-1 text-[10px] font-semibold transition-colors"
              style={{ color: on ? '#0d1117' : 'rgba(255,255,255,0.7)', background: on ? ACCENT : 'transparent' }}
            >
              {it.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Controls({ tool, studio }: { tool: BlurTool; studio?: boolean }) {
  const { settings } = tool;
  const group = studio ? 'space-y-3 border-t border-border pt-3' : 'space-y-3';
  return (
    <div className={`min-w-0 ${studio ? 'space-y-4' : 'space-y-3'}`}>
      <Segmented
        studio={studio}
        label={studio ? 'Blur mode' : 'Mode'}
        value={settings.mode}
        items={[{ id: 'brush', label: 'Blur Brush' }, { id: 'focus', label: 'Focus / Lens Blur' }]}
        onChange={(mode) => tool.update({ mode })}
        testId="blur-mode"
      />
      {settings.mode === 'brush' ? (
        <div className={group}>
          <SliderRow tool={tool} k="size" studio={studio} />
          <SliderRow tool={tool} k="strength" studio={studio} />
          <SliderRow tool={tool} k="hardness" studio={studio} />
        </div>
      ) : (
        <div className={group}>
          <Segmented
            studio={studio}
            label={studio ? 'Focus shape' : 'Focus Shape'}
            value={settings.shape}
            items={[{ id: 'radial', label: 'Radial' }, { id: 'linear', label: 'Linear (Tilt-Shift)' }]}
            onChange={(shape) => tool.update({ shape })}
            testId="blur-shape"
          />
          <SliderRow tool={tool} k="radius" studio={studio} />
          <SliderRow tool={tool} k="feather" studio={studio} />
          <label className="flex min-w-0 items-center justify-between gap-3">
            <span className={studio ? STUDIO_LABEL : DOCK_LABEL}>
              {studio ? 'Invert focus' : 'Invert Focus'} <span className="normal-case tracking-normal">(blur inside)</span>
            </span>
            <Switch
              checked={settings.invert}
              onCheckedChange={(invert) => tool.update({ invert })}
              aria-label="Invert focus"
              data-testid="blur-invert"
            />
          </label>
        </div>
      )}
    </div>
  );
}

function ResetButton({ tool, subtle }: { tool: BlurTool; subtle?: boolean }) {
  return (
    <button
      type="button"
      onClick={tool.reset}
      disabled={tool.settings.mode !== 'focus' || tool.ui.busy}
      aria-label="Reset focus blur"
      title="Reset"
      data-testid="blur-reset"
      className={`flex shrink-0 items-center justify-center gap-1 text-[11px] font-medium transition-colors disabled:opacity-35 ${subtle
        ? 'h-6 rounded-md px-1.5 text-muted-foreground hover:text-primary'
        : 'h-8 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-slate-200 hover:bg-white/[0.08]'}`}
    >
      <RotateCcw size={12} />
      Reset
    </button>
  );
}

function CloseButton({ tool }: { tool: BlurTool }) {
  return (
    <button
      type="button"
      onClick={tool.close}
      data-testid="blur-close"
      className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#ff9b9b] transition-colors hover:bg-white/[0.08]"
    >
      <X size={12} />
      Close
    </button>
  );
}

function ApplyButton({ tool, iconOnly }: { tool: BlurTool; iconOnly?: boolean }) {
  const enabled = tool.settings.mode === 'focus' && tool.ui.ready && !tool.ui.busy;
  return (
    <button
      type="button"
      onClick={tool.apply}
      disabled={!enabled}
      aria-label="Apply blur"
      title="Apply"
      data-testid="blur-apply"
      className={`flex h-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold transition-opacity disabled:opacity-35 ${iconOnly ? 'w-8' : 'px-3.5'}`}
      style={{ background: ACCENT, color: '#0d1117' }}
    >
      {tool.ui.busy ? <Loader2 size={15} className="animate-spin" /> : iconOnly ? <Check size={16} strokeWidth={3} /> : 'Apply'}
    </button>
  );
}

const helpText = (s: BlurSettings) =>
  s.mode === 'brush'
    ? 'Paint over the selected image layer to soften it. Each stroke is one Undo step.'
    : 'Drag the handles on the image to shape the focus area. Nothing changes permanently until Apply (one Undo step).';

export default function BlurPanel({ tool }: { tool: BlurTool }) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [expandedLocal, setExpanded] = useState(false);
  const expanded = expandedLocal || docked;

  if (state.activePanel !== 'blur') return null;

  const { settings } = tool;
  const message = tool.ui.message;

  if (docked) {
    return (
      <DockableTray floatingClassName={FLOATING} data-testid="blur-panel">
        <div
          className="w-full min-w-0 max-w-full space-y-3 rounded-2xl border px-3.5 py-3"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <BlurIcon size={14} className="shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-primary">Blur</span>
          </div>
          {message && (
            <p className="min-w-0 text-[10px] leading-snug" style={{ color: ACCENT }} data-testid="blur-message">{message}</p>
          )}
          <Controls tool={tool} />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
            <ResetButton tool={tool} />
            <CloseButton tool={tool} />
            {settings.mode === 'focus' && <ApplyButton tool={tool} />}
          </div>
          <p className="text-[10px] text-muted-foreground">{helpText(settings)}</p>
        </div>
      </DockableTray>
    );
  }

  // Mobile: single-row quick strip (mode pill + primary slider + chevron) and an expandable sheet.
  const primary: NumKey = settings.mode === 'brush' ? 'size' : 'radius';
  const pm = META[primary];
  const lim = BLUR_LIMITS[primary];
  const current = modeKey(settings);

  return (
    <DockableTray floatingClassName={FLOATING} data-testid="blur-panel">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'visible mb-2 max-h-[min(46vh,380px)] opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
      >
        <div className="max-h-[min(46vh,380px)] space-y-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-primary">
              <BlurIcon size={14} className="shrink-0" />
              <span className="truncate">Blur Studio</span>
            </span>
            <ResetButton tool={tool} subtle />
          </div>
          <Controls tool={tool} studio />
        </div>
      </div>
      {message && (
        <p
          className="mb-1.5 rounded-full px-3 py-1 text-center text-[10px] leading-snug"
          style={{ background: 'rgba(17,20,26,0.92)', color: ACCENT, border: '1px solid rgba(0,245,255,0.2)' }}
          data-testid="blur-hint"
        >
          {message}
        </p>
      )}
      <div
        className="flex items-center gap-1.5 rounded-2xl px-2 py-2.5"
        style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
        data-testid="blur-mini-bar"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-primary hover:bg-primary/10"
              aria-label={`Blur mode: ${MODE_ITEMS.find((m) => m.id === current)?.label}`}
              data-testid="blur-mode-pill"
            >
              {settings.mode === 'brush' ? <BlurIcon size={14} /> : <Focus size={14} />}
              <ChevronDown size={11} className="shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="z-[10000] w-56 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Blur mode</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={current} onValueChange={(v) => applyModeKey(tool, v as ModeKey)}>
              {MODE_ITEMS.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id} className="text-xs data-[state=checked]:text-primary">
                  {m.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="hidden shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground min-[400px]:inline">{pm.label.split(' ')[0]}</span>
        <div className="min-w-0 flex-1 px-1">
          <Slider
            min={lim.min}
            max={lim.max}
            step={1}
            value={[settings[primary]]}
            onValueChange={([v]) => tool.update({ [primary]: v })}
            aria-label={pm.label}
          />
        </div>
        <span className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">{Math.round(settings[primary])}{pm.unit}</span>
        {settings.mode === 'focus' && <ApplyButton tool={tool} iconOnly />}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Collapse blur controls' : 'Expand blur controls'}
          data-dock-toggle="true"
          data-testid="blur-expand"
          className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ color: ACCENT, background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
