import { ArrowLeftRight, Blend, Droplet, PaintBucket, Pipette } from 'lucide-react';
import StudioTray, { StudioSlider, StudioTabs, studioAction, type StudioParam } from './StudioTray';
import { useEditor } from '@/store/editorStore';
import type { FillTool } from '@/hooks/useFillTool';
import { BLEND_MODES } from '@/lib/fill';

const row = 'flex items-center gap-2 text-[11px] text-muted-foreground';
const swatch = 'h-7 w-11 cursor-pointer rounded-md border border-white/20 bg-transparent';
const KINDS = [
  { id: 'gradient', label: 'Gradient', title: 'Gradient Tool', Icon: Blend },
  { id: 'bucket', label: 'Bucket', title: 'Paint Bucket Tool', Icon: PaintBucket },
] as const;
const TYPES = [{ id: 'linear', label: 'Linear' }, { id: 'radial', label: 'Radial' }, { id: 'angle', label: 'Angle' }] as const;

export default function FillPanel({ tool }: { tool: FillTool }) {
  const { state } = useEditor();
  if (state.activePanel !== 'fill') return null;
  const s = tool.settings;
  const gradient = s.kind === 'gradient';
  const opacity: StudioParam = { key: 'opacity', label: 'Opacity', Icon: Droplet, value: s.opacity, min: 0, max: 100, unit: '%', onChange: (v) => tool.update({ opacity: v }) };
  const tolerance: StudioParam = { key: 'tolerance', label: 'Tolerance', Icon: Pipette, value: s.tolerance, min: 0, max: 100, unit: '', onChange: (v) => tool.update({ tolerance: v }) };

  return (
    <StudioTray name="Gradient" Icon={Blend} testId="fill-panel" onClose={tool.close} params={gradient ? [opacity] : [tolerance, opacity]} needsAttention={tool.needsRaster}>
      <div className="border-t border-border">
        <StudioTabs label="Fill tool" value={s.kind} options={KINDS} onChange={(kind) => tool.update({ kind })} />
      </div>
      <div className="space-y-3 border-t border-border pt-3">
        {gradient ? <>
          <StudioTabs label="Gradient type" value={s.type} options={TYPES} onChange={(type) => tool.update({ type })} />
          <div className={`${row} justify-center`}>
            Start<input type="color" aria-label="Start color" value={s.start} onChange={(e) => tool.update({ start: e.target.value })} className={swatch} />
            <button type="button" aria-label="Swap colors" title="Swap colors" onClick={() => tool.update({ start: s.end, end: s.start })} className="rounded-md p-1.5 text-primary hover:bg-primary/10"><ArrowLeftRight size={14} /></button>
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
          <StudioSlider {...tolerance} key="tolerance" />
        </>}
      </div>
      <div className="space-y-3 border-t border-border pt-3">
        <label className={row}>
          <span className="w-20 shrink-0">Blend Mode</span>
          <select value={s.blend} onChange={(e) => tool.update({ blend: e.target.value as GlobalCompositeOperation })} className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#161B22] px-2 py-1 text-foreground">
            {BLEND_MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <StudioSlider {...opacity} key="opacity" />
        <p role="status" className="text-[11px] text-muted-foreground">
          {tool.busy ? 'Filling…' : tool.message ?? (tool.needsRaster
            ? 'Select a raster/image layer, or rasterize this one.'
            : gradient ? 'Drag on an image layer to draw the gradient.' : 'Tap an area of an image layer to fill it.')}
        </p>
        {tool.needsRaster && <button type="button" onClick={tool.rasterize} className={studioAction}>Rasterize layer</button>}
      </div>
    </StudioTray>
  );
}
