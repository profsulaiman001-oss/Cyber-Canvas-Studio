import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { documentTabLabel, type DocumentTab } from '@/hooks/useDocumentTabs';

interface DocumentTabBarProps {
  tabs: DocumentTab[];
  activeId: string;
  busy: boolean;
  canAddTab: boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
}

const ACCENT = '#00f2fe';
const BAR_BG = '#0d1117';
const TAB_ACTIVE_BG = '#11141A';
const BAR_BORDER = '#1e2530';

/**
 * Desktop-only document tab strip ("Design 1", "Design 2", "+").
 * Purely presentational: all document switching lives in useDocumentTabs.
 * It is only ever mounted by WorkspaceLayout's desktop branch, so mobile
 * layouts never render it.
 */
export default function DocumentTabBar({
  tabs,
  activeId,
  busy,
  canAddTab,
  onSelect,
  onClose,
  onNew,
}: DocumentTabBarProps) {
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);

  const handleKey = (event: KeyboardEvent<HTMLDivElement>, id: string, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      if (next) onSelect(next.id);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      onClose(id);
    }
  };

  return (
    <div
      className="flex h-8 shrink-0 items-stretch gap-px overflow-x-auto overflow-y-hidden px-1.5 pt-1"
      style={{ background: BAR_BG, borderBottom: `1px solid ${BAR_BORDER}`, scrollbarWidth: 'none' }}
      role="tablist"
      aria-label="Open designs"
      data-testid="document-tab-bar"
    >
      {tabs.map((tab, index) => {
        const active = tab.id === activeId;
        const label = documentTabLabel(tab);
        return (
          <div
            key={tab.id}
            ref={active ? activeRef : undefined}
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            title={label}
            data-testid={`document-tab-${index}`}
            onClick={() => { if (!active && !busy) onSelect(tab.id); }}
            onAuxClick={(event: MouseEvent) => {
              if (event.button === 1) { event.preventDefault(); if (!busy) onClose(tab.id); }
            }}
            onKeyDown={(event) => handleKey(event, tab.id, index)}
            className="group flex max-w-[180px] min-w-[96px] shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-t-md pl-3 pr-1 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-[#00f2fe]/60"
            style={{
              background: active ? TAB_ACTIVE_BG : 'transparent',
              color: active ? ACCENT : 'rgba(226,232,240,0.6)',
              borderTop: `2px solid ${active ? ACCENT : 'transparent'}`,
              borderLeft: active ? `1px solid ${BAR_BORDER}` : '1px solid transparent',
              borderRight: active ? `1px solid ${BAR_BORDER}` : '1px solid transparent',
              fontWeight: active ? 600 : 500,
            }}
          >
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {tab.dirty ? (
              <span
                aria-label="Unsaved changes"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: ACCENT }}
              />
            ) : null}
            <button
              type="button"
              aria-label={`Close ${label}`}
              data-testid={`document-tab-close-${index}`}
              disabled={busy}
              onClick={(event) => { event.stopPropagation(); onClose(tab.id); }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-current opacity-60 hover:bg-white/10 hover:opacity-100 disabled:opacity-30"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        aria-label="New design tab"
        title={canAddTab ? 'New design' : 'Tab limit reached — close a tab to open another'}
        data-testid="document-tab-new"
        disabled={busy || !canAddTab}
        onClick={onNew}
        className="ml-1 flex h-6 w-7 shrink-0 items-center justify-center self-center rounded-md text-slate-300 transition-colors hover:bg-white/10 hover:text-[#00f2fe] disabled:cursor-not-allowed disabled:opacity-30"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
