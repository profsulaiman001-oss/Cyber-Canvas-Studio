import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Lightbulb, Search, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ALL_GUIDES, GUIDE_CATEGORIES, type ToolGuide } from '@/data/quickGuides';

interface QuickGuidesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACCENT = '#00F5FF';
const SURFACE = '#0f141c';
const SIDEBAR = '#161B22';

function matches(tool: ToolGuide, categoryTitle: string, query: string): boolean {
  const haystack = [tool.name, tool.summary, tool.keywords ?? '', categoryTitle, tool.shortcut ?? '', ...tool.steps, tool.tip]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/**
 * Help → Quick Guides: a two-column, searchable, fully offline guide to every
 * Spiexel tool. Content lives in `@/data/quickGuides`; nothing is fetched.
 */
export default function QuickGuidesDialog({ open, onOpenChange }: QuickGuidesDialogProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(ALL_GUIDES[0].id);
  const contentRef = useRef<HTMLDivElement>(null);

  const categories = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return GUIDE_CATEGORIES;
    return GUIDE_CATEGORIES
      .map((category) => ({
        ...category,
        tools: category.tools.filter((tool) => matches(tool, category.title, trimmed)),
      }))
      .filter((category) => category.tools.length > 0);
  }, [query]);

  const visibleTools = useMemo(() => categories.flatMap((category) => category.tools), [categories]);

  // Keep a visible guide selected while the list is being filtered.
  useEffect(() => {
    if (visibleTools.length > 0 && !visibleTools.some((tool) => tool.id === selectedId)) {
      setSelectedId(visibleTools[0].id);
    }
  }, [visibleTools, selectedId]);

  useEffect(() => {
    contentRef.current?.scrollTo?.({ top: 0 });
  }, [selectedId]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const selected = ALL_GUIDES.find((tool) => tool.id === selectedId) ?? ALL_GUIDES[0];
  const SelectedIcon = selected.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[min(86dvh,640px)] w-[min(94vw,880px)] max-w-none flex-row gap-0 overflow-hidden rounded-2xl p-0 text-foreground"
        style={{
          background: SURFACE,
          border: '1px solid rgba(0,245,255,0.22)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.03)',
        }}
        // Typing or pressing keys in this window must never trigger canvas shortcuts.
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation();
        }}
        data-testid="dialog-quick-guides"
      >
        <DialogTitle className="sr-only">Quick Guides</DialogTitle>
        <DialogDescription className="sr-only">Searchable offline guides for every Spiexel tool.</DialogDescription>

        {/* ── Left: search + categories ── */}
        <aside
          className="flex w-[260px] flex-shrink-0 flex-col"
          style={{ background: SIDEBAR, borderRight: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="flex-shrink-0 px-3 pb-2 pt-3.5">
            <div className="mb-2.5 flex items-center gap-2 px-1">
              <BookOpen size={15} style={{ color: ACCENT }} />
              <span className="text-[13px] font-semibold">Quick Guides</span>
            </div>
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && query) {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery('');
                  }
                }}
                placeholder="Search tools..."
                aria-label="Search tools"
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-full rounded-lg border border-white/10 bg-[#0d1117] pl-8 pr-7 text-xs text-foreground placeholder:text-slate-500 focus:border-[#00F5FF]/60 focus:outline-none"
                data-testid="input-guide-search"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:text-foreground"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <nav
            aria-label="Tool guides"
            className="dock-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3"
          >
            {categories.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-slate-500" data-testid="guide-no-results">
                No tools match “{query.trim()}”.
              </p>
            )}
            {categories.map((category) => (
              <div key={category.id} className="mt-2">
                <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {category.title}
                </p>
                {category.tools.map((tool) => {
                  const active = tool.id === selected.id;
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setSelectedId(tool.id)}
                      aria-current={active ? 'true' : undefined}
                      data-testid={`guide-item-${tool.id}`}
                      className="mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.05] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#00F5FF]"
                      style={{
                        color: active ? ACCENT : '#c3cad5',
                        background: active ? 'rgba(0,245,255,0.1)' : undefined,
                        boxShadow: active ? 'inset 0 0 0 1px rgba(0,245,255,0.3)' : undefined,
                      }}
                    >
                      <Icon size={15} className="flex-shrink-0" />
                      <span className="min-w-0 truncate">{tool.name}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* ── Right: selected guide ── */}
        <div ref={contentRef} className="dock-scroll min-w-0 flex-1 overflow-y-auto px-7 py-6 pr-12" data-testid="guide-content">
          {visibleTools.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">Try a different search.</div>
          ) : (
            <article key={selected.id}>
              <div className="flex items-start gap-3.5">
                <span
                  className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl"
                  style={{
                    background: 'rgba(0,245,255,0.1)',
                    color: ACCENT,
                    boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.3)',
                  }}
                >
                  <SelectedIcon size={24} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold leading-tight">{selected.name}</h2>
                    {selected.shortcut && (
                      <kbd
                        className="rounded-md px-1.5 py-0.5 font-mono text-[11px]"
                        style={{
                          background: 'rgba(0,245,255,0.08)',
                          color: ACCENT,
                          boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.3)',
                        }}
                        data-testid="guide-shortcut"
                      >
                        {selected.shortcut}
                      </kbd>
                    )}
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-300">{selected.summary}</p>
                </div>
              </div>

              <h3 className="mb-2.5 mt-6 text-[11px] font-semibold uppercase tracking-wider text-slate-500">How to use it</h3>
              <ol className="space-y-2.5">
                {selected.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-3 text-[13px] leading-relaxed text-slate-200">
                    <span
                      className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                      style={{ background: 'rgba(0,245,255,0.12)', color: ACCENT }}
                    >
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>

              <div
                className="mt-6 flex items-start gap-2.5 rounded-xl px-3.5 py-3"
                style={{ background: 'rgba(0,245,255,0.06)', border: '1px solid rgba(0,245,255,0.18)' }}
                data-testid="guide-tip"
              >
                <Lightbulb size={15} className="mt-0.5 flex-shrink-0" style={{ color: ACCENT }} />
                <p className="text-xs leading-relaxed text-slate-300">
                  <span className="font-semibold" style={{ color: ACCENT }}>Tip: </span>
                  {selected.tip}
                </p>
              </div>
            </article>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
