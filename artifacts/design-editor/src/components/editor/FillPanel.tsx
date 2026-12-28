import { ArrowLeftRight, Blend, PaintBucket, X } from 'lucide-react';
import DockableTray, { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import { useDock } from '@/components/layout/DockContext';
import { useEditor } from '@/store/editorStore';
import type { FillTool } from '@/hooks/useFillTool';
import { BLEND_MODES } from '@/lib/fill';
import { cn } from '@/lib/utils';

const chip = (on: boolean) => cn(
  'flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]',
  on ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]' : 'border-white/10 text-muted-foreground hover:bg-white/5',
);
const row = 'flex items-center gap-2 text-[11px] text-muted-foreground';
const swatch = 'h-8 w-12 cursor-pointer rounded-md border border-white/10 bg-transparent';

function Slider({ label, value, unit, onChange }: { label: string; value: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className={row}>
      <span className="w-20 shrink-0">{label}</span>
      <input type="range" min={0} max={100} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#00F5FF]" />
      <span className="w-11 shrink-0 text-right tabular-nums">{value}{unit}</span>
    </label>
  );
}

export default function FillPanel({ tool }: { tool: FillTool }) {
  const { state } = useEditor();
  const { docked } = useDock();
  if (state.activePanel !== 'fill') return null;
  const s = tool.settings;
  const gradient = s.kind === 'gradient';
  return (
    <DockableTray
      floatingClassName={cn(MINI_TRAY_FLOATING, 'max-h-[45dvh] overflow-y-auto rounded-2xl border border-[#00F5FF]/25 bg-[#0d1117]/95 p-2 shadow-2xl backdrop-blur-xl')}
      data-testid="fill-panel"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-1.5 border-b border-white/10 pb-2">
          <div className="grid flex-1 grid-cols-2 gap-1.5">
            <button type="button" aria-pressed={gradient} onClick={() => tool.update({ kind: 'gradient' })} className={chip(gradient)}><Blend size={14} />Gradient Tool</button>
            <button type="button" aria-pressed={!gradient} onClick={() => tool.update({ kind: 'bucket' })} className={chip(!gradient)}><PaintBucket size={14} />Paint Bucket Tool</button>
          </div>
          {!docked && <button type="button" aria-label="Close fill tools" onClick={tool.close} className="p-1 text-muted-foreground"><X size={16} /></button>}
        </div>

        {gradient ? <>
          <div className="grid grid-cols-3 gap-1.5">
            {(['linear', 'radial', 'angle'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={s.type === t} onClick={() => tool.update({ type: t })} className={cn(chip(s.type === t), 'capitalize')}>{t}</button>
            ))}
          </div>
          <div className={cn(row, 'justify-center')}>
            Start<input type="color" aria-label="Start color" value={s.start} onChange={(e) => tool.update({ start: e.target.value })} className={swatch} />
            <button type="button" aria-label="Swap colors" onClick={() => tool.update({ start: s.end, end: s.start })} className={chip(false)}><ArrowLeftRight size={14} /></button>
            <input type="color" aria-label="End color" value={s.end} onChange={(e) => tool.update({ end: e.target.value })} className={swatch} />End
          </div>
        </> : <>
          <div className={row}>
            <span className="w-20">Fill Color</span>
            <input type="color" aria-label="Fill color" value={s.color} onChange={(e) => tool.update({ color: e.target.value })} className={swatch} />
            <label className="ml-auto flex items-center gap-1.5">
              <input type="checkbox" checked={s.contiguous} onChange={(e) => tool.update({ contiguous: e.target.checked })} className="accent-[#00F5FF]" />Contiguous
            </label>
          </div>
          <Slider label="Tolerance" value={s.tolerance} unit="" onChange={(tolerance) => tool.update({ tolerance })} />
        </>}

        <label className={row}>
          <span className="w-20 shrink-0">Blend Mode</span>
          <select value={s.blend} onChange={(e) => tool.update({ blend: e.target.value as GlobalCompositeOperation })} className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#161B22] px-2 py-1 text-foreground">
            {BLEND_MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <Slider label="Opacity" value={s.opacity} unit="%" onChange={(opacity) => tool.update({ opacity })} />

        <p role="status" className="text-[11px] text-muted-foreground">
          {tool.busy ? 'Filling…' : tool.message ?? (tool.needsRaster
            ? 'Select a raster/image layer, or rasterize this one.'
            : gradient ? 'Drag on an image layer to draw the gradient.' : 'Tap an area of an image layer to fill it.')}
        </p>
        {tool.needsRaster && <button type="button" onClick={tool.rasterize} className={chip(true)}>Rasterize layer</button>}
      </div>
    </DockableTray>
  );
}
