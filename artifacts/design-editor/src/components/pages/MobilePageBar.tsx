import { useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy, Plus, Trash2, X } from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import PageThumb from '@/components/pages/PageThumb';

const ACCENT = '#00F5FF';

const iconButton =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-200 active:bg-white/10 disabled:opacity-30';

const cardButton =
  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/20 bg-white/[0.04] text-[#00F5FF] active:bg-cyan-400/15 disabled:opacity-30';

/**
 * Pages card inside the phone ☰ drawer:  ‹  Page 1 / 3  ›  |  +  ⧉
 * Tapping the label opens the thumbnails sheet (reorder, rename, delete).
 */
export function MobilePagesCard({ onOpenPages }: { onOpenPages: () => void }) {
  const api = usePageManagerApi();
  const { pages, activePageIndex: active, busy } = api;
  const full = pages.length >= api.maxPages;
  const [armed, setArmed] = useState<number | null>(null);
  const confirming = armed === active && pages.length > 1;

  return (
    <div
      className="mt-2 shrink-0 rounded-2xl border border-cyan-400/25 bg-cyan-400/5 p-2.5"
      style={{ touchAction: 'manipulation' }}
      data-testid="mobile-pages-card"
    >
      <p className="mb-2 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pages</p>
      <div className="flex items-center gap-1">
        <button type="button" className={cardButton} disabled={busy || active === 0} onClick={() => void api.goTo(active - 1)} aria-label="Previous page">
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          onClick={onOpenPages}
          className="h-10 min-w-0 flex-1 rounded-xl text-center text-xs font-semibold tabular-nums text-slate-100 active:bg-white/10"
          aria-label="Manage pages"
          data-testid="mobile-page-label"
        >
          Page {active + 1} / {pages.length}
        </button>
        <button type="button" className={cardButton} disabled={busy || active >= pages.length - 1} onClick={() => void api.goTo(active + 1)} aria-label="Next page">
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className={`${cardButton} !w-full gap-2 text-xs font-medium`} disabled={busy || full} onClick={() => void api.addBlank()} aria-label="Add page">
          <Plus size={16} /> <span className="text-slate-200">Add</span>
        </button>
        <button type="button" className={`${cardButton} !w-full gap-2 text-xs font-medium`} disabled={busy || full} onClick={() => void api.duplicate()} aria-label="Duplicate page">
          <Copy size={15} /> <span className="text-slate-200">Duplicate</span>
        </button>
      </div>
      <button
        type="button"
        className={`mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-medium disabled:opacity-40 ${confirming ? 'bg-red-500/20 text-red-200' : 'text-red-300 active:bg-red-500/10'}`}
        disabled={busy || pages.length <= 1}
        onClick={() => {
          if (!confirming) return setArmed(active);
          setArmed(null);
          void api.remove(active, true);
        }}
        data-testid="mobile-delete-page"
      >
        <Trash2 size={15} /> {confirming ? `Tap again to delete page ${active + 1}` : 'Delete Page'}
      </button>
      {confirming && (
        <button type="button" className="h-9 w-full text-xs text-muted-foreground" onClick={() => setArmed(null)}>Cancel</button>
      )}
    </div>
  );
}

/** Bottom sheet with page thumbnails and page management actions. */
export default function MobilePageSheet({ onClose }: { onClose: () => void }) {
  const { state } = useEditor();
  const api = usePageManagerApi();
  const { pages, activePageIndex: active, busy } = api;
  const aspect = state.canvasSize.width / Math.max(1, state.canvasSize.height);
  const full = pages.length >= api.maxPages;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end" data-testid="mobile-page-sheet">
      <button
        type="button"
        aria-label="Close pages"
        className="absolute inset-0 bg-black/55"
        onClick={() => onClose()}
      />
      <div
        className="relative rounded-t-2xl px-3 pt-3"
        style={{
          background: '#0d1117',
          border: '1px solid rgba(0,245,255,0.18)',
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          maxHeight: '70dvh',
        }}
      >
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: ACCENT }}>
            Pages <span className="font-mono normal-case text-slate-400">{pages.length}</span>
          </p>
          <button type="button" className={iconButton} onClick={() => onClose()} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 overflow-y-auto pb-2" style={{ maxHeight: '44dvh' }}>
          {pages.map((page, index) => (
            <button
              key={page.id}
              type="button"
              onClick={() => { void api.goTo(index); onClose(); }}
              className="flex min-w-0 flex-col items-center gap-1"
            >
              <PageThumb page={page} index={index} aspect={aspect} height={84} active={index === active} />
              <span className="max-w-full truncate text-[10px]" style={{ color: index === active ? ACCENT : '#94a3b8' }}>
                {page.name}
              </span>
            </button>
          ))}
          <button
            type="button"
            disabled={busy || full}
            onClick={() => void api.addBlank()}
            className="flex flex-col items-center gap-1 disabled:opacity-35"
            aria-label="Add blank page"
          >
            <span
              className="flex items-center justify-center rounded-md border border-dashed border-white/25 text-slate-300"
              style={{ width: Math.max(40, Math.min(168, Math.round(84 * aspect))), height: 84 }}
            >
              <Plus size={20} />
            </span>
            <span className="text-[10px] text-slate-400">Add</span>
          </button>
        </div>

        <div className="mt-2 grid grid-cols-5 gap-2 border-t border-white/10 pt-3">
          {[
            { label: 'Left', icon: <ArrowLeft size={15} />, run: () => api.move(active, -1), off: active === 0 },
            { label: 'Right', icon: <ArrowRight size={15} />, run: () => api.move(active, 1), off: active >= pages.length - 1 },
            { label: 'Duplicate', icon: <Copy size={15} />, run: () => void api.duplicate(), off: full },
            { label: 'Rename', icon: <span className="text-[12px] font-bold">Aa</span>, run: () => {
              const next = window.prompt('Page name', pages[active]?.name ?? '');
              if (next) api.rename(active, next);
            }, off: false },
            { label: 'Delete', icon: <Trash2 size={15} />, run: () => void api.remove(), off: pages.length <= 1, danger: true },
          ].map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={busy || action.off}
              onClick={action.run}
              className="flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 disabled:opacity-30"
              style={action.danger ? { color: '#ff6b6b' } : undefined}
            >
              {action.icon}
              <span className="text-[9px]">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
