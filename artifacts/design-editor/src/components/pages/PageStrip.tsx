import { Fragment, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Copy, Plus, Trash2 } from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { WORKSPACE_RESET_EVENT } from '@/lib/workspaceReset';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import PageThumb from '@/components/pages/PageThumb';
import { PlayAllButton, TransitionBadge } from '@/components/pages/TransitionControls';
import PagePlayback from '@/components/pages/PagePlayback';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const ACCENT = '#00F5FF';

function ActionButton({
  label, onClick, disabled, danger, children,
}: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          data-testid={`page-action-${label.toLowerCase().replace(/\s+/g, '-')}`}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.1] disabled:pointer-events-none disabled:opacity-35"
          style={danger ? { color: '#ff6b6b' } : undefined}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Desktop filmstrip: live thumbnails of every page plus quick actions.
 * Purely presentational; all logic lives in usePageManager.
 */
export default function PageStrip() {
  const { state } = useEditor();
  const api = usePageManagerApi();
  const { pages, activePageIndex: active, busy } = api;
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const aspect = state.canvasSize.width / Math.max(1, state.canvasSize.height);

  useEffect(() => {
    const reset = () => setCollapsed(false);
    window.addEventListener(WORKSPACE_RESET_EVENT, reset);
    return () => window.removeEventListener(WORKSPACE_RESET_EVENT, reset);
  }, []);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [active, pages.length]);

  return (
    <div
      className="shrink-0"
      style={{ background: '#0d1117', borderTop: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="page-strip"
    >
      <div className="flex h-8 items-center gap-2 px-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: ACCENT }}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Show pages' : 'Hide pages'}
        >
          {collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          Pages
          <span className="font-mono text-[10px] normal-case text-slate-400">{active + 1} / {pages.length}</span>
        </button>
        <PagePlayback />
        <PlayAllButton />
        <div className="ml-auto flex items-center gap-1">
          <ActionButton label="Add Blank Page" onClick={() => void api.addBlank()} disabled={busy || pages.length >= api.maxPages}>
            <Plus size={14} />
          </ActionButton>
          <ActionButton label="Duplicate Page" onClick={() => void api.duplicate()} disabled={busy || pages.length >= api.maxPages}>
            <Copy size={13} />
          </ActionButton>
          <ActionButton label="Move Left" onClick={() => api.move(active, -1)} disabled={busy || active === 0}>
            <ArrowLeft size={14} />
          </ActionButton>
          <ActionButton label="Move Right" onClick={() => api.move(active, 1)} disabled={busy || active >= pages.length - 1}>
            <ArrowRight size={14} />
          </ActionButton>
          <ActionButton label="Delete Page" onClick={() => void api.remove()} disabled={busy || pages.length <= 1} danger>
            <Trash2 size={13} />
          </ActionButton>
        </div>
      </div>

      {!collapsed && (
        <div
          className="flex items-start gap-2.5 overflow-x-auto overflow-y-hidden px-2 pb-2"
          style={{ scrollbarWidth: 'thin' }}
          role="tablist"
          aria-label="Pages"
        >
          {pages.map((page, index) => {
            const isActive = index === active;
            return (
              <Fragment key={page.id}>
              <div
                ref={isActive ? activeRef : undefined}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => { if (!isActive) void api.goTo(index); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void api.goTo(index); }
                }}
                className="flex shrink-0 cursor-pointer flex-col items-center gap-1 outline-none"
                data-testid={`page-thumb-${index}`}
              >
                <PageThumb page={page} index={index} aspect={aspect} height={64} active={isActive} />
                {editing === index ? (
                  <input
                    autoFocus
                    defaultValue={page.name}
                    maxLength={80}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => { api.rename(index, e.currentTarget.value); setEditing(null); }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                    className="w-20 rounded border border-white/20 bg-[#11141A] px-1 text-center text-[10px] text-white outline-none"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => { e.stopPropagation(); setEditing(index); }}
                    title="Double-click to rename"
                    className="max-w-[80px] truncate text-[10px]"
                    style={{ color: isActive ? ACCENT : '#94a3b8' }}
                  >
                    {page.name}
                  </span>
                )}
              </div>
              {index < pages.length - 1 && <TransitionBadge index={index} />}
              </Fragment>
            );
          })}
          <button
            type="button"
            onClick={() => void api.addBlank()}
            disabled={busy || pages.length >= api.maxPages}
            aria-label="Add blank page"
            className="flex shrink-0 items-center justify-center rounded-md border border-dashed border-white/20 text-slate-400 transition-colors hover:border-[#00F5FF] hover:text-[#00F5FF] disabled:opacity-35"
            style={{ width: Math.max(40, Math.min(128, Math.round(64 * aspect))), height: 64 }}
          >
            <Plus size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
