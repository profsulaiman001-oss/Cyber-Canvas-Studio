import { Bandage, Blend, Circle, Contrast, Eye, Gauge, LassoSelect, Moon } from 'lucide-react';
import StudioTray, { StudioSlider, StudioTabs, studioAction, type StudioParam } from './StudioTray';
import { useEditor } from '@/store/editorStore';
import type { RetouchKind, RetouchTool } from '@/hooks/useRetouchTool';

const TOOLS: { id: RetouchKind; label: string; title: string; Icon: typeof Eye; hint: string }[] = [
  { id: 'heal', label: 'Heal', title: 'Spot Healing Brush', Icon: Bandage, hint: 'Tap or drag over a blemish.' },
  { id: 'patch', label: 'Patch', title: 'Patch Tool', Icon: LassoSelect, hint: 'Circle an area, then drag inside it.' },
  { id: 'redeye', label: 'Red Eye', title: 'Red Eye Tool', Icon: Eye, hint: 'Tap or drag over each red pupil.' },
];

const PATCH_MODES = [{ id: 'source', label: 'Source' }, { id: 'destination', label: 'Destination' }] as const;

export default function RetouchPanel({ tool }: { tool: RetouchTool }) {
  const { state } = useEditor();
  if (state.activePanel !== 'retouch') return null;
  const s = tool.settings;
  const params: StudioParam[] = s.kind === 'heal' ? [
    { key: 'size', label: 'Size', Icon: Circle, value: s.size, min: 4, max: 120, unit: 'px', onChange: (size) => tool.update({ size }) },
    { key: 'hardness', label: 'Hardness', Icon: Contrast, value: s.hardness, min: 0, max: 100, unit: '%', onChange: (hardness) => tool.update({ hardness }) },
    { key: 'strength', label: 'Strength', Icon: Gauge, value: s.strength, min: 0, max: 100, unit: '%', onChange: (strength) => tool.update({ strength }) },
  ] : s.kind === 'redeye' ? [
    { key: 'pupil', label: 'Pupil Size', Icon: Blend, value: s.pupil, min: 8, max: 100, unit: 'px', onChange: (pupil) => tool.update({ pupil }) },
    { key: 'darken', label: 'Darken Amount', Icon: Moon, value: s.darken, min: 0, max: 100, unit: '%', onChange: (darken) => tool.update({ darken }) },
  ] : [];
  const patchTabs = <StudioTabs label="Patch mode" value={s.patchMode} options={PATCH_MODES} onChange={(patchMode) => tool.update({ patchMode })} />;

  return (
    <StudioTray name="Retouch" Icon={Bandage} testId="retouch-panel" onClose={tool.close} params={params} barFallback={patchTabs} needsAttention={tool.needsRaster}>
      <div className="border-t border-border">
        <StudioTabs label="Retouch tool" value={s.kind} options={TOOLS} onChange={(kind) => tool.update({ kind })} />
      </div>
      <div className="space-y-3 border-t border-border pt-3">
        {s.kind === 'patch' ? patchTabs : params.map((p) => <StudioSlider {...p} key={p.key} />)}
        <p role="status" className="text-[11px] text-muted-foreground">
          {tool.message ?? (tool.needsRaster ? 'Select an image layer to retouch, or rasterize this one.' : TOOLS.find((t) => t.id === s.kind)!.hint)}
        </p>
        {tool.needsRaster && <button type="button" onClick={tool.rasterize} className={studioAction}>Rasterize layer</button>}
      </div>
    </StudioTray>
  );
}
