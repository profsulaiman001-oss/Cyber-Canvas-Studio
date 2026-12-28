import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FabricImage } from 'fabric';
import { ArrowLeftRight, Check, ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useEditor } from '@/store/editorStore';
import { useDock } from '@/components/layout/DockContext';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import ColorPicker from './ColorPicker';
import {
  DUOTONE_DEFAULTS,
  DUOTONE_PRESETS,
  duotoneGradientCss,
  type DuotoneParams,
} from '@/lib/duotoneEngine';
import { findDuotone, withDuotone } from '@/lib/duotoneFilter';

type SliderKey = 'intensity' | 'contrast' | 'balance';
type StopKey = 'shadow' | 'mid' | 'highlight';

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);
const SLIDERS: { key: SliderKey; label: string; short: string; min: number; max: number; fmt: (v: number) => string }[] = [
  { key: 'intensity', label: 'Intensity / Mix', short: 'Intensity', min: 0, max: 100, fmt: (v) => `${v}%` },
  { key: 'contrast', label: 'Tonal Contrast', short: 'Contrast', min: -100, max: 100, fmt: signed },
  { key: 'balance', label: 'Tone Balance', short: 'Balance', min: -100, max: 100, fmt: signed },
];

const ACCENT = '#00F5FF';
const shell = 'w-full min-w-0 max-w-full rounded-2xl border border-[#00F5FF]/30 bg-[#11141A] p-2.5';
const button = 'flex h-8 min-w-0 flex-1 items-center justify-center gap-1 truncate rounded-lg border border-white/10 px-2 text-[11px] text-slate-300 transition-colors hover:bg-white/[0.08] disabled:opacity-40';

/** One colour stop: swatch + hex, expanding into the dark colour picker. */
function StopRow({ label, value, open, onToggle, onChange, testid }: {
  label: string; value: string; open: boolean; onToggle: () => void; onChange: (hex: string) => void; testid: string;
}) {
  return (
    <div className="min-w-0" data-testid={testid}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${label} color`}
        className="flex w-full min-w-0 items-center justify-between rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-white/5">
        <span className="text-[11px] text-slate-300">{label}</span>
        <span className="flex items-center gap-2">
          <span className="h-5 w-5 rounded-md border-2 border-[#0d1117] ring-1 ring-white/20" style={{ background: value }} />
          <span className="font-mono text-[10px] uppercase text-muted-foreground">{value}</span>
        </span>
      </button>
      {open && <div className="mt-1.5 min-w-0 max-w-full overflow-hidden"><ColorPicker value={value} onChange={onChange} /></div>}
    </div>
  );
}

export default function DuotoneStudio({ controller, header }: { controller: CanvasController; header?: ReactNode }) {
  const { docked } = useDock();
  const { dispatch } = useEditor();
  const selected = controller.selectedObject;
  const image = selected?.type === 'image' ? (selected as FabricImage) : null;

  const [params, setParams] = useState<DuotoneParams>({ ...DUOTONE_DEFAULTS });
  const [dirty, setDirty] = useState(false);
  const [openStop, setOpenStop] = useState<StopKey | null>(null);
  const [activeKey, setActiveKey] = useState<SliderKey>('intensity');
  const [expanded, setExpanded] = useState(true);

  const paramsRef = useRef(params);
  /** Filter stack as it was before the live preview; null when nothing is pending. */
  const pending = useRef<{ image: FabricImage; filters: FabricImage['filters'] } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commit = useRef(controller.commitChange);
  commit.current = controller.commitChange;

  const render = (target: FabricImage) => {
    target.applyFilters();
    target.dirty = true;
    target.canvas?.requestRenderAll();
  };

  /** Discards an unapplied preview and restores the exact pre-preview filters (original pixels). */
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const before = pending.current;
    if (!before) return;
    pending.current = null;
    before.image.filters = before.filters;
    render(before.image);
    commit.current(); // no-op unless another edit captured the preview in history
  };

  const load = (target: FabricImage | null) => {
    const saved = target ? findDuotone(target) : undefined;
    const next = saved ? saved.getParams() : { ...DUOTONE_DEFAULTS };
    paramsRef.current = next;
    setParams(next);
    setDirty(false);
    setOpenStop(null);
  };

  // Unapplied previews are discarded on selection change, tab switch or panel close.
  useEffect(() => {
    load(image);
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image]);

  /** Throttled live preview: always renders the latest params, at most every ~60ms. */
  const schedule = () => {
    if (timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      const job = pending.current;
      if (!job) return;
      job.image.filters = withDuotone(job.image.filters, paramsRef.current);
      render(job.image);
    }, 60);
  };

  const update = (patch: Partial<DuotoneParams>) => {
    const next = { ...paramsRef.current, ...patch };
    paramsRef.current = next;
    setParams(next);
    if (!image) return;
    setDirty(true);
    pending.current ??= { image, filters: [...image.filters] };
    schedule();
  };

  const apply = () => {
    const job = pending.current;
    if (!job) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    job.image.filters = withDuotone(job.image.filters, paramsRef.current);
    render(job.image);
    pending.current = null;
    setDirty(false);
    commit.current();
  };

  /** Back to the last applied look (or the defaults when nothing is applied). */
  const revert = () => { cancel(); load(image); };

  /** Removes the duotone entirely; original pixels return. */
  const reset = () => {
    cancel();
    paramsRef.current = { ...DUOTONE_DEFAULTS };
    setParams(paramsRef.current);
    setDirty(false);
    setOpenStop(null);
    if (!image || !findDuotone(image)) return;
    image.filters = withDuotone(image.filters, null);
    render(image);
    commit.current();
  };

  /** Discards any unapplied preview and leaves the studio. */
  const exit = () => { cancel(); dispatch({ type: 'CLOSE_PANEL' }); };

  const swap = () => update({ shadow: params.highlight, highlight: params.shadow });

  const rasterize = async () => {
    const canvas = controller.getCanvas();
    if (!canvas || !selected) return;
    const raster = await FabricImage.fromURL(selected.toCanvasElement({ multiplier: 2 }).toDataURL());
    raster.scale(0.5);
    raster.setPositionByOrigin(selected.getCenterPoint(), 'center', 'center');
    canvas.insertAt(canvas.getObjects().indexOf(selected), raster);
    canvas.remove(selected);
    canvas.setActiveObject(raster);
    canvas.requestRenderAll();
    commit.current();
  };

  const top = (
    <div className={header ? 'relative' : 'flex justify-end'}>
      {header}
      <button type="button" onClick={exit} data-testid="duotone-exit-top"
        className={`${header ? 'absolute right-0 -top-1.5' : ''} flex h-7 items-center gap-1 rounded-lg border border-white/10 px-2 text-[11px] text-slate-300 hover:bg-white/[0.08]`}>
        <X size={12} aria-hidden="true" />Cancel
      </button>
    </div>
  );

  if (!image) {
    return (
      <div className={`${shell} space-y-2 text-center text-xs text-muted-foreground`} data-testid="duotone-studio">
        {top}
        {selected && selected.type !== 'activeSelection' ? (
          <>
            <button type="button" className={`${button} w-full flex-none`} onClick={() => void rasterize()}>Convert to image</button>
          </>
        ) : 'Select a single image layer to use Duotone.'}
      </div>
    );
  }

  const toggleStop = (stop: StopKey) => setOpenStop((cur) => (cur === stop ? null : stop));
  const activePreset = DUOTONE_PRESETS.find((p) => p.shadow === params.shadow && p.highlight === params.highlight);

  const ramp = (
    <div className="h-3 w-full rounded-full border-2 border-[#0d1117] ring-1 ring-white/15"
      style={{ background: duotoneGradientCss(params) }} aria-hidden="true" data-testid="duotone-ramp" />
  );

  const presets = (
    <div className={`grid gap-1.5 ${docked ? 'grid-cols-2' : 'grid-cols-3'}`} data-testid="duotone-presets">
      {DUOTONE_PRESETS.map((p) => {
        const on = activePreset?.id === p.id;
        return (
          <button key={p.id} type="button" aria-pressed={on} title={p.name}
            onClick={() => { update({ shadow: p.shadow, mid: p.mid, highlight: p.highlight }); setOpenStop(null); }}
            className={`min-w-0 rounded-lg border bg-[#0d1117] p-1 text-left transition-colors ${on ? 'border-[#00F5FF]' : 'border-white/10 hover:border-white/25'}`}
            data-testid={`duotone-preset-${p.id}`}>
            <span className="block h-4 w-full rounded-full border-2 border-[#0d1117] ring-1 ring-white/15"
              style={{ background: duotoneGradientCss({ shadow: p.shadow, mid: p.mid, highlight: p.highlight, useMid: params.useMid }) }} />
            <span className="mt-1 block truncate text-[10px] text-slate-300">{p.name}</span>
          </button>
        );
      })}
    </div>
  );

  const stops = (
    <div className="min-w-0 space-y-0.5">
      <StopRow label="Shadow" value={params.shadow} open={openStop === 'shadow'} onToggle={() => toggleStop('shadow')}
        onChange={(hex) => update({ shadow: hex })} testid="duotone-shadow" />
      <StopRow label="Highlight" value={params.highlight} open={openStop === 'highlight'} onToggle={() => toggleStop('highlight')}
        onChange={(hex) => update({ highlight: hex })} testid="duotone-highlight" />
      <div className="flex gap-2 pt-1">
        <button type="button" className={button} onClick={swap} data-testid="duotone-swap">
          <ArrowLeftRight size={13} aria-hidden="true" />Swap Colors
        </button>
      </div>
      <div className="flex items-center justify-between rounded-lg px-1.5 pt-2">
        <label htmlFor="duotone-mid-toggle" className="text-[11px] text-slate-300">Midtone Stop (Tritone)</label>
        <Switch id="duotone-mid-toggle" checked={params.useMid} onCheckedChange={(on) => { update({ useMid: on }); if (!on && openStop === 'mid') setOpenStop(null); }}
          aria-label="Midtone stop (Tritone)" data-testid="duotone-mid-toggle" />
      </div>
      {params.useMid && (
        <StopRow label="Midtone" value={params.mid} open={openStop === 'mid'} onToggle={() => toggleStop('mid')}
          onChange={(hex) => update({ mid: hex })} testid="duotone-mid" />
      )}
    </div>
  );

  const slider = (key: SliderKey) => {
    const s = SLIDERS.find((x) => x.key === key)!;
    return (
      <Slider min={s.min} max={s.max} step={1} value={[params[key]]} aria-label={s.label} className="w-full"
        onValueChange={([v]) => update({ [key]: v } as Partial<DuotoneParams>)} data-testid={`duotone-slider-${key}`} />
    );
  };

  /* ───────────── Desktop right dock: the complete studio ───────────── */
  if (docked) {
    return (
      <div data-testid="duotone-studio" className="w-full min-w-0 max-w-full space-y-2">
        <div className={`${shell} space-y-3`}>
          {top}
          {ramp}
          <section className="min-w-0 space-y-1.5">
            <h3 className="text-[11px] font-semibold" style={{ color: ACCENT }}>Presets</h3>
            {presets}
          </section>
          <section className="min-w-0 space-y-1 border-t border-white/10 pt-3">
            <h3 className="text-[11px] font-semibold" style={{ color: ACCENT }}>Colors</h3>
            {stops}
          </section>
          <section className="min-w-0 space-y-3 border-t border-white/10 pt-3">
            {SLIDERS.map((s) => (
              <div key={s.key} className="min-w-0">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>{s.label}</span><span className="tabular-nums" style={{ color: ACCENT }}>{s.fmt(params[s.key])}</span>
                </div>
                {slider(s.key)}
              </div>
            ))}
          </section>
          <div className="flex gap-2">
            <button type="button" className={button} onClick={reset} data-testid="duotone-reset"><RotateCcw size={12} aria-hidden="true" />Reset</button>
            <button type="button" className={button} onClick={revert} disabled={!dirty} data-testid="duotone-cancel">Cancel</button>
            <button type="button" className={`${button} !text-[#00F5FF]`} onClick={apply} disabled={!dirty} data-testid="duotone-apply">Apply</button>
          </div>
        </div>
      </div>
    );
  }

  /* ───────────── Mobile: 3D-style compact strip + expandable drawer ───────────── */
  const active = SLIDERS.find((s) => s.key === activeKey)!;
  return (
    <div data-testid="duotone-studio" className="w-full min-w-0 max-w-full space-y-2">
      {expanded && (
        <div className={`${shell} max-h-[40vh] space-y-3 overflow-y-auto`} data-testid="duotone-drawer">
          {top}
          {ramp}
          {presets}
          <div className="border-t border-white/10 pt-2">{stops}</div>
          <div className="sticky -bottom-2.5 z-10 -mb-2.5 flex gap-2 border-t border-border bg-[#11141A] py-2.5">
            <button type="button" className={button} onClick={reset} data-testid="duotone-reset"><RotateCcw size={12} aria-hidden="true" />Reset</button>
            <button type="button" className={button} onClick={revert} disabled={!dirty} data-testid="duotone-cancel">Cancel</button>
            <button type="button" className={`${button} !text-[#00F5FF]`} onClick={apply} disabled={!dirty} data-testid="duotone-apply">Apply</button>
          </div>
        </div>
      )}
      <div className={`${shell} flex items-center gap-2`} data-testid="duotone-strip">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 max-w-[96px] shrink-0 items-center gap-0.5 rounded-lg border border-white/10 px-1.5 text-[10px] text-[#00F5FF]"
            aria-label={`Duotone parameter: ${active.label}`} data-testid="duotone-selector-toggle">
            <span className="truncate">{active.short}</span><ChevronDown size={11} className="shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="z-[10000] border-cyan-400/20 bg-[#11141A]">
            {SLIDERS.map((s) => (
              <DropdownMenuItem key={s.key} className={`text-xs ${s.key === activeKey ? 'text-[#00F5FF]' : ''}`} onSelect={() => setActiveKey(s.key)}>{s.short}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1">{slider(activeKey)}</div>
        <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-[#00F5FF]" data-testid="duotone-active-value">{active.fmt(params[activeKey])}</span>
        <button type="button" aria-label={expanded ? 'Hide presets and colors' : 'Show presets and colors'} aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)} data-testid="duotone-expand"
          className="flex h-8 w-8 shrink-0 items-center justify-center text-[#00F5FF]">
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>
    </div>
  );
}
