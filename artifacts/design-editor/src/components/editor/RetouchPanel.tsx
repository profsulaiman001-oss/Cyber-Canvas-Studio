import { Bandage, Eye, LassoSelect, X } from 'lucide-react';
import DockableTray, { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import { useDock } from '@/components/layout/DockContext';
import { useEditor } from '@/store/editorStore';
import type { RetouchKind, RetouchTool } from '@/hooks/useRetouchTool';
import { cn } from '@/lib/utils';

const TOOLS: { id: RetouchKind; label: string; Icon: typeof Eye; hint: string }[] = [
  { id: 'heal', label: 'Spot Healing Brush', Icon: Bandage, hint: 'Tap or drag over a blemish.' },
  { id: 'patch', label: 'Patch Tool', Icon: LassoSelect, hint: 'Circle an area, then drag inside it.' },
  { id: 'redeye', label: 'Red Eye Tool', Icon: Eye, hint: 'Tap or drag over each red pupil.' },
];

const chip = (on: boolean) => cn(
  'rounded-lg border px-2 py-1.5 text-[11px]',
  on ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]' : 'border-white/10 text-muted-foreground hover:bg-white/5',
);

function Slider({ label, value, min, max, unit, onChange }: {
  label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
      <span className="w-24 shrink-0">{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#00F5FF]" />
      <span className="w-11 shrink-0 text-right tabular-nums">{value}{unit}</span>
    </label>
  );
}

export default function RetouchPanel({ tool }: { tool: RetouchTool }) {
  const { state } = useEditor();
  const { docked } = useDock();
  if (state.activePanel !== 'retouch') return null;
  const s = tool.settings;
  return (
    <DockableTray
      floatingClassName={cn(MINI_TRAY_FLOATING, 'max-h-[45dvh] overflow-y-auto rounded-2xl border border-[#00F5FF]/25 bg-[#0d1117]/95 p-2 shadow-2xl backdrop-blur-xl')}
      data-testid="retouch-panel"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-1.5">
          <div className={cn('grid flex-1 gap-1.5', docked ? 'grid-cols-1' : 'grid-cols-3')}>
            {TOOLS.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-pressed={s.kind === id} onClick={() => tool.update({ kind: id })} className={cn(chip(s.kind === id), 'flex items-center justify-center gap-1.5')}>
                <Icon size={14} className="shrink-0" />{label}
              </button>
            ))}
          </div>
          {!docked && <button type="button" aria-label="Close retouch tools" onClick={tool.close} className="p-1 text-muted-foreground"><X size={16} /></button>}
        </div>
        {s.kind === 'heal' && <>
          <Slider label="Size" value={s.size} min={4} max={120} unit="px" onChange={(size) => tool.update({ size })} />
          <Slider label="Hardness" value={s.hardness} min={0} max={100} unit="%" onChange={(hardness) => tool.update({ hardness })} />
          <Slider label="Strength" value={s.strength} min={0} max={100} unit="%" onChange={(strength) => tool.update({ strength })} />
        </>}
        {s.kind === 'patch' && (
          <div className="grid grid-cols-2 gap-1.5">
            {(['source', 'destination'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={s.patchMode === m} onClick={() => tool.update({ patchMode: m })} className={chip(s.patchMode === m)}>
                {m === 'source' ? 'Source' : 'Destination'}
              </button>
            ))}
          </div>
        )}
        {s.kind === 'redeye' && <>
          <Slider label="Pupil Size" value={s.pupil} min={8} max={100} unit="px" onChange={(pupil) => tool.update({ pupil })} />
          <Slider label="Darken Amount" value={s.darken} min={0} max={100} unit="%" onChange={(darken) => tool.update({ darken })} />
        </>}
        <p role="status" className="text-[11px] text-muted-foreground">
          {tool.message ?? (tool.needsRaster ? 'Select an image layer to retouch, or rasterize this one.' : TOOLS.find((t) => t.id === s.kind)!.hint)}
        </p>
        {tool.needsRaster && <button type="button" onClick={tool.rasterize} className={chip(true)}>Rasterize layer</button>}
      </div>
    </DockableTray>
  );
}
