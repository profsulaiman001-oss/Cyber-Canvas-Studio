import { useState } from 'react';
import { Blend, Contrast, Images } from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import FilterGallery from './FilterGallery';
import DuotoneStudio from './DuotoneStudio';

type FiltersView = 'gallery' | 'duotone';
const VIEW_TABS = [
  { id: 'gallery', label: 'Filter Gallery', icon: Images },
  { id: 'duotone', label: 'Duotone', icon: Contrast },
] as const;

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

  // Rendered at the top of whichever view's studio card is showing (Shadow Studio layout).
  const header = (
    <div className="space-y-3" data-testid="filters-studio-header">
      <div className="flex items-center gap-2">
        <Blend size={14} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="text-xs font-semibold text-primary">Filters Studio</span>
      </div>
      <div className="grid grid-cols-2 border-t border-border pt-2" role="tablist" aria-label="Filter type" data-testid="filters-view-switch">
        {VIEW_TABS.map(({ id, label, icon: Icon }) => {
          const on = id === tab;
          return (
            <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setTab(id)}
              data-testid={`filters-view-${id}`}
              className={`flex min-w-0 flex-col items-center gap-1 border-b-2 py-2 text-[10px] font-semibold leading-none transition-colors ${on ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="filters-panel"
    >
      {tab === 'gallery'
        ? <FilterGallery controller={controller} header={header} />
        : <DuotoneStudio controller={controller} header={header} />}
    </DockableTray>
  );
}
