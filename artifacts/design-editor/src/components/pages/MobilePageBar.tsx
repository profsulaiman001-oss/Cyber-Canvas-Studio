import { useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy, Plus, Trash2, X } from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import PageThumb from '@/components/pages/PageThumb';

const ACCENT = '#00F5FF';

const iconButton =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-200 active:bg-white/10 disabled:opacity-30';

/**
 * Mobile page pill:  ‹  Page 1 / 3  ›  |  +  ⧉
 * Floats at the top-centre of the canvas area so it never covers the bottom
 * toolbar or its panels. Tapping the label opens the thumbnails sheet.
 */
export default function MobilePageBar() {
  const { state } = useEditor();
  const api = usePageManagerApi();
  const { pages, activePageIndex: active, busy } = api;
  const [sheetOpen, setSheetOpen] = useState(false);
  const aspect = state.canvasSize.width / Math.max(1, state.canvasSize.height);
  const full = pages.length >= api.maxPages;

  return (
    <>
      <div
        className="pointer-events-auto absolute left-1/2 top-1.5 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-full px-1 py-0.5"
        style={{
          background: 'rgba(13,17,23,0.9)',
          border: '1px solid rgba(0,245,255,0.28)',
          boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
          touchAction: 'manipulation',
        }}
        data-testid="mobile-page-bar"
      >
        <button type="button" className={iconButton} disabled={busy || active === 0} onClick={() => void api.goTo(active - 1)} aria-label="Previous page">
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="min-w-[72px] px-1 text-center text-[11px] font-semibold"
          style={{ color: ACCENT }}
          aria-label="Open pages"
          data-testid="mobile-page-label"
        >
          Page {active + 1} / {pages.length}
        </button>
        <button type="button" className={iconButton} disabled={busy || active >= pages.length - 1} onClick={() => void api.goTo(active + 1)} aria-label="Next page">
          <ChevronRight size={16} />
        </button>
        <span className="mx-0.5 h-4 w-px bg-white/15" aria-hidden="true" />
        <button type="button" className={iconButton} style={{ color: ACCENT }} disabled={busy || full} onClick={() => void api.addBlank()} aria-label="Add page">
          <Plus size={16} />
        </button>
        <button type="button" className={iconButton} disabled={busy || full} onClick={() => void api.duplicate()} aria-label="Duplicate page">
          <Copy size={14} />
        </button>
      </div>

      {sheetOpen && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end" data-testid="mobile-page-sheet">
          <button
            type="button"
            aria-label="Close pages"
            className="absolute inset-0 bg-black/55"
            onClick={() => setSheetOpen(false)}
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
              <button type="button" className={iconButton} onClick={() => setSheetOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 overflow-y-auto pb-2" style={{ maxHeight: '44dvh' }}>
              {pages.map((page, index) => (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => { void api.goTo(index); setSheetOpen(false); }}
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
      )}
    </>
  );
}
