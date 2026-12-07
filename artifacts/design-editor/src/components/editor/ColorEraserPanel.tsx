import { useState } from 'react';
import { ChevronDown, ChevronUp, Eraser, RotateCcw, Replace, X } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import type { ColorEraserTool } from '@/hooks/useColorEraserTool';
import { isValidHex, type ColorEraserMode } from '@/lib/colorReplace';

interface ColorEraserPanelProps {
  tool: ColorEraserTool;
}

const ACCENT = '#00F5FF';
const SWATCHES = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00F5FF', '#0a84ff', '#7B2FFF', '#ff2d92', '#ffffff', '#000000'];
const FLOATING = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';

const MODES: { id: ColorEraserMode; label: string; short: string; icon: React.ReactNode }[] = [
  { id: 'erase', label: 'Erase Color', short: 'Erase', icon: <Eraser size={13} /> },
  { id: 'replace', label: 'Replace Color', short: 'Replace', icon: <Replace size={13} /> },
];

function ModeSelector({ tool, compact }: { tool: ColorEraserTool; compact?: boolean }) {
  return (
    <div
      role="radiogroup"
      aria-label="Color eraser mode"
      className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl p-1"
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
            data-testid={`color-eraser-mode-${m.id}`}
            className="flex h-8 min-w-0 items-center justify-center gap-1 truncate rounded-lg px-1 text-[10px] font-semibold transition-colors"
            style={{ color: active ? '#0d1117' : 'rgba(255,255,255,0.7)', background: active ? ACCENT : 'transparent' }}
          >
            {m.icon}
            <span className="truncate">{compact ? m.short : m.label}</span>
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

function ReplacementPicker({ tool }: { tool: ColorEraserTool }) {
  const color = tool.settings.replacement;
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? color;
  return (
    <div className="min-w-0 space-y-2">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Replacement color</span>
      <div className="flex min-w-0 items-center gap-2">
        <input
          type="color"
          value={color.length === 7 ? color.toLowerCase() : '#00f5ff'}
          onChange={(e) => tool.update({ replacement: e.target.value })}
          aria-label="Pick replacement color"
          data-testid="color-eraser-replacement-input"
          className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-white/10 bg-transparent p-0.5"
        />
        <input
          type="text"
          value={shown}
          maxLength={7}
          spellCheck={false}
          aria-label="Replacement color hex"
          onChange={(e) => {
            const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
            setDraft(v);
            if (isValidHex(v) && v.length === 7) tool.update({ replacement: v });
          }}
          onBlur={() => setDraft(null)}
          className="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 font-mono text-[11px] uppercase text-foreground outline-none focus:border-primary/60"
        />
      </div>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Use ${c}`}
            onClick={() => { setDraft(null); tool.update({ replacement: c }); }}
            className="h-6 w-6 rounded-full border"
            style={{ background: c, borderColor: color.toLowerCase() === c.toLowerCase() ? ACCENT : 'rgba(255,255,255,0.2)', boxShadow: color.toLowerCase() === c.toLowerCase() ? `0 0 0 2px ${ACCENT}55` : undefined }}
          />
        ))}
      </div>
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

function Actions({ tool, compact }: { tool: ColorEraserTool; compact?: boolean }) {
  const dirty = tool.ui.dirty;
  return (
    <>
      <button
        type="button"
        onClick={tool.reset}
        disabled={!dirty}
        aria-label="Reset to original"
        title="Reset to original"
        data-testid="color-eraser-reset"
        className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-35"
      >
        <RotateCcw size={12} />
        {!compact && 'Reset'}
      </button>
      {!compact && (
        <button
          type="button"
          onClick={tool.close}
          data-testid="color-eraser-close"
          className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-[#ff9b9b] transition-colors hover:bg-white/[0.08]"
        >
          <X size={12} />
          Close
        </button>
      )}
      <button
        type="button"
        onClick={tool.apply}
        disabled={!dirty}
        data-testid="color-eraser-apply"
        className="flex h-8 min-w-0 shrink-0 items-center justify-center rounded-lg px-3.5 text-[11px] font-bold transition-opacity disabled:opacity-35"
        style={{ background: ACCENT, color: '#0d1117' }}
      >
        Apply
      </button>
    </>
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
          <SliderRow label="Shade preservation" value={settings.shading} onChange={(v) => tool.update({ shading: v })} />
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

  if (state.activePanel !== 'colorEraser') return null;

  const message = tool.ui.message && (
    <p className="min-w-0 text-[10px] leading-snug text-muted-foreground" data-testid="color-eraser-message">{tool.ui.message}</p>
  );

  // Desktop dock: one full-width inspector card.
  if (docked) {
    return (
      <DockableTray floatingClassName={FLOATING} data-testid="color-eraser-panel">
        <div
          className="w-full min-w-0 max-w-full space-y-3 rounded-2xl border px-3.5 py-3"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Eraser size={14} className="shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-primary">Color Eraser &amp; Replacer</span>
          </div>
          <ModeSelector tool={tool} />
          <TargetChip tool={tool} />
          {message}
          <Controls tool={tool} />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
            <Actions tool={tool} />
          </div>
          <p className="text-[10px] text-muted-foreground">
            Click the image to pick a color. Nothing changes permanently until Apply (one Undo step).
          </p>
        </div>
      </DockableTray>
    );
  }

  // Mobile: collapsible drawer above an always-visible mini bar.
  return (
    <DockableTray floatingClassName={FLOATING} data-testid="color-eraser-panel">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'mb-2 max-h-[min(52vh,460px)] opacity-100' : 'pointer-events-none max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
      >
        <div className="max-h-[min(52vh,460px)] space-y-3 overflow-y-auto px-4 pb-4 pt-3">
          <TargetChip tool={tool} />
          <Controls tool={tool} />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={tool.close}
              data-testid="color-eraser-close"
              className="flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-[#ff9b9b]"
            >
              <X size={12} />
              Close
            </button>
          </div>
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
        className="flex items-center gap-1.5 rounded-2xl px-2 py-2.5"
        style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
        data-testid="color-eraser-mini-bar"
      >
        <span
          className="h-7 w-7 shrink-0 rounded-lg border border-white/20"
          title={tool.ui.target?.hex ?? 'No color picked'}
          style={{ background: tool.ui.target?.hex ?? 'repeating-conic-gradient(#2a2f3a 0% 25%, #1a1d25 0% 50%) 0 0 / 8px 8px' }}
        />
        <ModeSelector tool={tool} compact />
        <Actions tool={tool} compact />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Collapse color eraser controls' : 'Expand color eraser controls'}
          data-dock-toggle="true"
          data-testid="color-eraser-expand"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{ color: ACCENT, background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
