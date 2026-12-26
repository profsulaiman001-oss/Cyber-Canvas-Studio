import { useState } from 'react';
import { Wand2, Plus, ChevronUp, ChevronDown } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import ColorPicker from '@/components/editor/ColorPicker';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import { useEditor } from '@/store/editorStore';
import { FX_DEFAULTS, FX_PRESETS, LAYER_PRESETS, makeFx, type FxType, type TextEffects } from '@/lib/textEffectStack';

const KEY = 'spx.textEffectStyles';
const pill = 'shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-cyan-400/60 disabled:opacity-40';
const on = `${pill} !border-cyan-400 !bg-cyan-400/10 text-cyan-300`;
const mini = 'rounded-md px-1.5 py-1 text-[10px] text-slate-300 hover:bg-white/10 disabled:opacity-30';
const TEXT_ONLY = ['join', 'tightWrap', 'coreColor', 'flickerSafe'];
const NAMES: Record<string, string> = { outline: 'Outline / Stroke', neon: 'Glow / Neon', 'hard-shadow': 'Hard / Offset shadow', 'extrude-3d': 'Extrude 3D', fill: 'Fill / Color overlay' };
const RANGE: Record<string, [number, number]> = { opacity: [0, 1], paddingX: [0, 60], paddingY: [0, 40], radius: [0, 80], distance: [0, 60], angle: [0, 360], depth: [0, 60], steps: [1, 64], width: [0, 24], spread: [0, 100], intensity: [0, 3], passes: [1, 8] };
const label = (k: string) => k.replace(/-/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const readStyles = (): Record<string, TextEffects> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export default function EffectsPanel({ controller }: { controller: any }) {
  const { state } = useEditor();
  const [tab, setTab] = useState<'presets' | 'stack'>('presets');
  const [open, setOpen] = useState('');
  const [adding, setAdding] = useState(false);
  const [expandedLocal, setExpanded] = useState(false);
  const { docked } = useDock();
  const [styles, setStyles] = useState(readStyles);
  const [, refresh] = useState(0);
  if (state.activePanel !== 'effects') return null;

  const obj = controller.selectedObject;
  const isText = obj && /text/i.test(String(obj.type));
  const isMulti = obj && /activeselection/i.test(String(obj.type));
  const presets = isText ? FX_PRESETS : LAYER_PRESETS;
  const fxName = (t: string) => NAMES[t] ?? label(t);
  const add = (t: FxType) => {
    const fx = makeFx(t, !isText && t === 'fill' ? { color: '#22d3ee' } : {});
    apply([...stack, fx]);
    setOpen(fx.id);
    setAdding(false);
  };
  const stack = obj?.textEffects?.stack ?? [];
  const paint = () => { obj.dirty = true; obj.canvas?.requestRenderAll(); refresh((n) => n + 1); };
  const commit = () => obj.canvas?.fire('object:modified', { target: obj });
  const apply = (next: TextEffects['stack'], presetId?: string, save = true) => {
    obj.textEffects = next.length ? { stack: next, presetId } : undefined;
    paint();
    if (save) commit();
  };
  const patch = (id: string, p: object, save = true) => apply(stack.map((i: any) => (i.id === id ? { ...i, ...p } : i)), undefined, save);
  const move = (n: number, d: number) => { const s = [...stack]; const [i] = s.splice(n, 1); s.splice(n + d, 0, i); apply(s); };
  const saveStyle = () => {
    const next = { ...styles, [`Style ${Object.keys(styles).length + 1}`]: { stack } };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setStyles(next);
  };

  const expanded = expandedLocal || docked;
  const usable = Boolean(obj) && !isMulti;
  const current: any = stack.find((i: any) => i.id === open) ?? stack[stack.length - 1];
  const MAIN: Record<string, string> = { 'backing-box': 'radius', 'hard-shadow': 'distance', 'extrude-3d': 'depth', outline: 'width', neon: 'spread', fill: 'opacity' };
  const key = current ? MAIN[current.type] : 'opacity';
  const [min, max] = RANGE[key];
  const slider = (i: any, k: string) => (
    <Slider className="w-full" min={RANGE[k][0]} max={RANGE[k][1]} step={RANGE[k][1] <= 3 ? 0.05 : 1} value={[i[k]]} aria-label={label(k)}
      onValueChange={([v]) => patch(i.id, { [k]: v }, false)} onValueCommit={commit} />
  );

  return (
    <DockableTray floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2" data-testid="effects-panel">
    <div className={`overflow-y-auto overscroll-contain rounded-2xl border bg-[#11141A] transition-all duration-300 ${expanded ? 'mb-2 max-h-[min(55vh,560px)] border-cyan-400/25 px-4 pb-4 pt-3 shadow-[0_-8px_30px_rgba(0,0,0,0.45)]' : 'pointer-events-none max-h-0 border-transparent opacity-0'}`}>
      <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
        <div className="flex items-center gap-2"><Wand2 size={14} className="text-primary" /><span className="text-xs font-semibold text-primary">Effects Studio</span></div>
        <button className="rounded-md px-2 py-1 text-[10px] text-primary hover:bg-primary/10 disabled:opacity-40" disabled={!usable || !stack.length} onClick={() => apply([])}>Clear</button>
      </div>
      {!obj || isMulti ? <p className="text-xs text-slate-400">Select a single layer to add effects</p>
      : <>
        <div role="tablist" className="mb-3 grid grid-cols-2 rounded-lg border border-white/10 bg-black/30 p-0.5">
          {(['presets', 'stack'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${tab === t ? 'bg-cyan-400/15 text-cyan-300' : 'text-slate-400'}`} onClick={() => setTab(t)}>{label(t)}</button>)}
        </div>
        {tab === 'presets' ? (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {Object.keys(presets).map((n) => <button key={n} className={obj.textEffects?.presetId === n ? on : pill} onClick={() => apply(presets[n](), n)}>{n[0] + n.slice(1).toLowerCase()}</button>)}
            {Object.entries(styles).map(([n, s]) => <button key={n} className={pill} onClick={() => apply(s.stack.map((i) => ({ ...i })))}>{n}</button>)}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">{isText ? 'Painted from back (top) to front' : 'Back to front · color overlay sits above the layer'}</p>
            {stack.map((i: any, n: number) => (
              <div key={i.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-xs text-slate-200">
                <div className="flex items-center gap-1">
                  <input type="checkbox" aria-label="Enabled" checked={i.enabled} onChange={() => patch(i.id, { enabled: !i.enabled })} />
                  <button className="min-w-0 flex-1 truncate text-left" onClick={() => setOpen(open === i.id ? '' : i.id)}>{fxName(i.type)}</button>
                  <button className={mini} aria-label="Move up" disabled={!n} onClick={() => move(n, -1)}>↑</button>
                  <button className={mini} aria-label="Move down" disabled={n === stack.length - 1} onClick={() => move(n, 1)}>↓</button>
                  <button className={mini} onClick={() => apply([...stack.slice(0, n + 1), { ...i, id: makeFx(i.type).id }, ...stack.slice(n + 1)])}>Copy</button>
                  <button className={mini} onClick={() => apply(stack.filter((x: any) => x.id !== i.id))}>Delete</button>
                </div>
                {open === i.id && Object.keys({ opacity: 1, ...FX_DEFAULTS[i.type as FxType] }).filter((k) => isText || !TEXT_ONLY.includes(k)).map((k) => (
                  <div key={k} className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      {label(k)}
                      {RANGE[k] ? <span className="font-mono text-primary">{Math.round(i[k] * 100) / 100}</span>
                      : typeof i[k] === 'boolean' ? <Switch checked={i[k]} aria-label={label(k)} onCheckedChange={(v) => patch(i.id, { [k]: v })} /> : null}
                    </div>
                    {RANGE[k] ? slider(i, k)
                    : k === 'join' ? <div className="grid grid-cols-3 gap-1">{['round', 'miter', 'bevel'].map((j) => <button key={j} className={i.join === j ? on : pill} onClick={() => patch(i.id, { join: j })}>{label(j)}</button>)}</div>
                    : typeof i[k] !== 'boolean' ? <div onPointerUp={commit}><ColorPicker value={i[k] || '#ffffff'} onChange={(hex) => patch(i.id, { [k]: hex }, false)} /></div> : null}
                  </div>
                ))}
              </div>
            ))}
            <button className={`${adding ? on : pill} flex w-full items-center justify-center gap-1`} aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={12} /> Add effect</button>
            {adding && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-cyan-400/25 bg-black/40 p-2 backdrop-blur">
                {(Object.keys(FX_DEFAULTS) as FxType[]).map((t) => <button key={t} className={pill} onClick={() => add(t)}>{fxName(t)}</button>)}
              </div>
            )}
          </div>
        )}
        <div className="mt-3 flex gap-2 border-t border-white/10 pt-3">
          <button className={pill} disabled={!stack.length} onClick={saveStyle}>Save as style</button>
        </div>
      </>}
    </div>
    {!docked && (
      <div className="flex w-full items-center gap-2 rounded-2xl border border-cyan-400/30 bg-[#11141A] px-2.5 py-2.5 shadow-[0_4px_24px_rgba(0,0,0,0.55)]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex h-8 w-12 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] text-primary" aria-label="Choose effect" disabled={!usable}><Wand2 size={14} /><ChevronDown size={11} /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
            {stack.map((i: any) => <DropdownMenuItem key={i.id} className={`text-xs ${current?.id === i.id ? 'text-primary' : ''}`} onSelect={() => setOpen(i.id)}>{fxName(i.type)}</DropdownMenuItem>)}
            {(Object.keys(FX_DEFAULTS) as FxType[]).map((t) => <DropdownMenuItem key={t} className="gap-2 text-xs" onSelect={() => add(t)}><Plus size={12} className="text-primary" />{fxName(t)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1">{current ? slider(current, key) : <Slider disabled min={min} max={max} value={[min]} />}</div>
        <span className="min-w-[34px] shrink-0 text-right font-mono text-[10px] text-primary">{current ? Math.round(current[key] * 100) / 100 : '–'}</span>
        <Switch checked={Boolean(current?.enabled)} disabled={!current} aria-label="Toggle effect" onCheckedChange={(v) => patch(current.id, { enabled: v })} />
        <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-primary/10" data-dock-toggle="true" aria-label={expanded ? 'Collapse effects controls' : 'Expand effects controls'} onClick={() => setExpanded((v) => !v)}>
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>
    )}
    </DockableTray>
  );
}
