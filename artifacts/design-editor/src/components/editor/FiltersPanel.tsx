import { useState } from 'react';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import FilterGallery from './FilterGallery';
import DuotoneStudio from './DuotoneStudio';

type FiltersView = 'gallery' | 'duotone';
const VIEW_TABS: { id: FiltersView; label: string }[] = [
  { id: 'gallery', label: 'Filter Gallery' },
  { id: 'duotone', label: 'Duotone' },
];

/**
 * Mobile-only "Filters" tool. Hosts the existing Filter Gallery and Duotone
 * components unchanged. On desktop the Image menu / right dock keep opening
 * them through AdjustPanel, so this renders nothing when docked.
 */
export default function FiltersPanel({ controller }: { controller: CanvasController }) {
  const { state } = useEditor();
  const { docked } = useDock();
  const [tab, setTab] = useState<FiltersView>('gallery');

  if (docked || state.activePanel !== 'filterGallery') return null;

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="filters-panel"
    >
      <div className="mx-auto mb-2 grid w-72 max-w-full grid-cols-2 gap-1 rounded-xl border border-[#00F5FF]/30 bg-[#0d1117] p-1" data-testid="filters-view-switch">
        {VIEW_TABS.map(({ id, label }) => {
          const on = id === tab;
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => setTab(id)}
              data-testid={`filters-view-${id}`}
              className={`h-7 rounded-lg text-[11px] font-medium ${on ? 'bg-[#00F5FF]/15 text-[#00F5FF]' : 'text-slate-400'}`}>
              {label}
            </button>
          );
        })}
      </div>
      {tab === 'gallery' ? <FilterGallery controller={controller} /> : <DuotoneStudio controller={controller} />}
    </DockableTray>
  );
}
