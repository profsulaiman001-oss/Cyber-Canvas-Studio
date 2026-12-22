import { useState } from 'react';
import { useEditor } from '@/store/editorStore';
import { FX_DEFAULTS, FX_PRESETS, makeFx, type FxType, type TextEffects } from '@/lib/textEffectStack';

const KEY = 'spx.textEffectStyles';
const pill = 'shrink-0 rounded-full border border-white/15 px-3 py-1 text-xs text-slate-200 hover:border-cyan-400';
const on = `${pill} border-cyan-400 text-cyan-300`;
const RANGE: Record<string, [number, number]> = { opacity: [0, 1], paddingX: [0, 60], paddingY: [0, 40], radius: [0, 80], distance: [0, 60], angle: [0, 360], depth: [0, 60], steps: [1, 64], width: [0, 24], spread: [0, 100], intensity: [0, 3], passes: [1, 8] };
const label = (k: string) => k.replace(/-/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const readStyles = (): Record<string, TextEffects> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export default function EffectsPanel({ controller }: { controller: any }) {
  const { state } = useEditor();
  const [tab, setTab] = useState<'presets' | 'stack'>('presets');
  const [open, setOpen] = useState('');
  const [styles, setStyles] = useState(readStyles);
  const [, refresh] = useState(0);
  if (state.activePanel !== 'effects') return null;

  const obj = controller.selectedObject;
  const isText = obj && /text/i.test(String(obj.type));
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

  return (
    <div className="fixed inset-x-0 bottom-16 z-40 max-h-[45vh] overflow-y-auto rounded-t-2xl border border-white/10 bg-slate-950/90 p-3 backdrop-blur lg:static lg:max-h-none lg:border-0 lg:bg-transparent">
      {!obj ? <p className="text-xs text-slate-400">Select a layer to add effects</p>
      : !isText ? <p className="text-xs text-slate-400">Effects for this layer type are coming. Use Shadows or 3D for now.</p>
      : <>
        <div className="mb-2 flex gap-2">
          {(['presets', 'stack'] as const).map((t) => <button key={t} className={tab === t ? on : pill} onClick={() => setTab(t)}>{label(t)}</button>)}
        </div>
        {tab === 'presets' ? (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {Object.keys(FX_PRESETS).map((n) => <button key={n} className={obj.textEffects?.presetId === n ? on : pill} onClick={() => apply(FX_PRESETS[n](), n)}>{n}</button>)}
            {Object.entries(styles).map(([n, s]) => <button key={n} className={pill} onClick={() => apply(s.stack.map((i) => ({ ...i })))}>{n}</button>)}
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">Painted from back (top) to front</p>
            {stack.map((i: any, n: number) => (
              <div key={i.id} className="rounded-xl border border-white/10 p-2 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <input type="checkbox" aria-label="Enabled" checked={i.enabled} onChange={() => patch(i.id, { enabled: !i.enabled })} />
                  <button className="flex-1 text-left" onClick={() => setOpen(open === i.id ? '' : i.id)}>{label(i.type)}</button>
                  <button aria-label="Move up" disabled={!n} onClick={() => move(n, -1)}>↑</button>
                  <button aria-label="Move down" disabled={n === stack.length - 1} onClick={() => move(n, 1)}>↓</button>
                  <button onClick={() => apply([...stack.slice(0, n + 1), { ...i, id: makeFx(i.type).id }, ...stack.slice(n + 1)])}>Copy</button>
                  <button onClick={() => apply(stack.filter((x: any) => x.id !== i.id))}>Delete</button>
                </div>
                {open === i.id && Object.keys({ opacity: 1, ...FX_DEFAULTS[i.type as FxType] }).map((k) => (
                  <label key={k} className="mt-2 flex items-center justify-between gap-2">
                    {label(k)}
                    {RANGE[k] ? <input type="range" min={RANGE[k][0]} max={RANGE[k][1]} step={RANGE[k][1] <= 3 ? 0.05 : 1} value={i[k]} onChange={(e) => patch(i.id, { [k]: +e.target.value }, false)} onPointerUp={commit} onKeyUp={commit} />
                    : typeof i[k] === 'boolean' ? <input type="checkbox" checked={i[k]} onChange={() => patch(i.id, { [k]: !i[k] })} />
                    : k === 'join' ? <select className="bg-slate-900" value={i[k]} onChange={(e) => patch(i.id, { join: e.target.value })}><option value="round">Round</option><option value="miter">Miter</option><option value="bevel">Bevel</option></select>
                    : <input type="color" value={i[k] || '#ffffff'} onChange={(e) => patch(i.id, { [k]: e.target.value }, false)} onBlur={commit} />}
                  </label>
                ))}
              </div>
            ))}
            <select className={`${pill} bg-slate-900`} value="" onChange={(e) => apply([...stack, makeFx(e.target.value as FxType)])}>
              <option value="">+ Add effect</option>
              {Object.keys(FX_DEFAULTS).map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </select>
          </div>
        )}
        <div className="mt-2 flex gap-2">
          <button className={pill} disabled={!stack.length} onClick={saveStyle}>Save as style</button>
          <button className={pill} disabled={!stack.length} onClick={() => apply([])}>Clear effects</button>
        </div>
      </>}
    </div>
  );
}
