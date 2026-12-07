import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { addVectorElement } from '@/lib/addVectorElement';
import {
  MOCKUP_CATEGORIES,
  MOCKUP_LIBRARY,
  getMockupsByCategory,
  searchMockups,
  type MockupDef,
  type MockupId,
} from '@/data/mockupLibrary';
import {
  DEFAULT_STROKE_WIDTH,
  DEFAULT_VIEWBOX,
  VECTOR_CATEGORIES,
  VECTOR_DEFAULT_COLOR,
  getAssetsByCategory,
  getCategoryLabel,
  searchVectorLibrary,
  type NativeShape,
  type VectorAsset,
  type VectorCategoryId,
} from '@/data/vectorLibrary';

interface AddElementSheetProps {
  controller: CanvasController;
}

type CategoryFilter = VectorCategoryId | 'all' | 'mockups';

const SURFACE = '#0d1117';
const ACCENT = VECTOR_DEFAULT_COLOR;

/** data-testid kept identical to the previous hard-coded shape cards. */
const NATIVE_TEST_IDS: Record<NativeShape, string> = {
  rect: 'add-rect',
  circle: 'add-circle',
  triangle: 'add-triangle',
  rightTriangle: 'add-right-triangle',
  star: 'add-star',
  hexagon: 'add-hexagon',
  pentagon: 'add-pentagon',
  heart: 'add-heart',
  arrow: 'add-arrow',
};

/* ─── Thumbnail card ─── */

const ElementCard = memo(function ElementCard({
  asset,
  onAdd,
}: {
  asset: VectorAsset;
  onAdd: (asset: VectorAsset) => void;
}) {
  const isStroke = asset.style === 'stroke';
  return (
    <button
      type="button"
      onClick={() => onAdd(asset)}
      aria-label={`Add ${asset.name}`}
      data-testid={asset.native ? NATIVE_TEST_IDS[asset.native] : `add-vector-${asset.id}`}
      className="flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors active:scale-95 active:bg-[rgba(0,242,254,0.12)] hover:border-[rgba(0,242,254,0.5)]"
      style={{
        background: 'rgba(0,242,254,0.03)',
        borderColor: 'rgba(255,255,255,0.08)',
        touchAction: 'manipulation',
        // Off-screen cards skip layout/paint, which keeps long grids smooth on mid-range phones.
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto 76px',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <svg
        viewBox={asset.viewBox ?? DEFAULT_VIEWBOX}
        className="h-9 w-9 flex-shrink-0"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={asset.d}
          fill={isStroke ? 'none' : ACCENT}
          fillRule={asset.evenodd ? 'evenodd' : undefined}
          stroke={isStroke ? ACCENT : undefined}
          strokeWidth={isStroke ? (asset.strokeWidth ?? DEFAULT_STROKE_WIDTH) : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="w-full truncate text-center text-[10px] leading-tight text-muted-foreground">
        {asset.name}
      </span>
    </button>
  );
});

/** SVG thumbnail rendered from the same parts that build the canvas frame. */
function MockupThumb({ def }: { def: MockupDef }) {
  const gradients = def.parts
    .map((p, i) => (p.gradient ? { id: `${def.id}-g${i}`, stops: p.gradient } : null))
    .filter((g): g is { id: string; stops: [string, string] } => g !== null);
  return (
    <svg
      viewBox={`0 0 ${def.width} ${def.height}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-12 w-full flex-shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {gradients.map((g) => (
          <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={g.stops[0]} />
            <stop offset="1" stopColor={g.stops[1]} />
          </linearGradient>
        ))}
      </defs>
      {def.parts.map((p, i) => {
        const fill = p.gradient ? `url(#${def.id}-g${i})` : (p.fill ?? 'none');
        const common = {
          fill: fill === 'transparent' ? 'none' : fill,
          stroke: p.stroke,
          strokeWidth: p.stroke ? (p.strokeWidth ?? 1) : undefined,
          strokeDasharray: p.dash ? p.dash.join(' ') : undefined,
          opacity: p.opacity,
        };
        if (p.kind === 'ellipse') {
          return <ellipse key={i} cx={p.x + p.w / 2} cy={p.y + p.h / 2} rx={p.w / 2} ry={p.h / 2} {...common} />;
        }
        if (p.kind === 'path') return <path key={i} d={p.d} {...common} />;
        return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.rx} {...common} />;
      })}
    </svg>
  );
}

const MockupCard = memo(function MockupCard({
  def,
  onAdd,
}: {
  def: MockupDef;
  onAdd: (id: MockupId) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onAdd(def.id)}
      aria-label={`Add ${def.name} mockup`}
      data-testid={`add-mockup-${def.id}`}
      className="flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors active:scale-95 active:bg-[rgba(0,242,254,0.12)] hover:border-[rgba(0,242,254,0.5)]"
      style={{
        background: 'rgba(0,242,254,0.03)',
        borderColor: 'rgba(255,255,255,0.08)',
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <MockupThumb def={def} />
      <span className="w-full truncate text-center text-[10px] leading-tight text-muted-foreground">{def.name}</span>
    </button>
  );
});

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
      {children}
    </p>
  );
}

/* ─── Sheet ─── */

export default function AddElementSheet({ controller }: AddElementSheetProps) {
  const { state, dispatch } = useEditor();
  const { docked, container } = useDock();
  const isOpen = state.activePanel === 'add';
  const inDock = docked && !!container;

  const [category, setCategory] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [searchAll, setSearchAll] = useState(false);
  const deferredQuery = useDeferredValue(query);

  // The controller object is re-created on every editor render; keeping it in a
  // ref lets handleAdd stay stable so the memoized cards never re-render needlessly.
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  // Fresh search every time the panel is opened; the chosen category is kept.
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setSearchAll(false);
    }
  }, [isOpen]);

  const trimmed = deferredQuery.trim();
  const searching = trimmed.length > 0;

  // Scope: the active group, unless the person widened the search to every group.
  const scope: CategoryFilter = searchAll ? 'all' : category;

  const vectorCategory: VectorCategoryId | 'all' = category === 'mockups' ? 'all' : category;

  const results = useMemo(() => {
    if (category === 'mockups') return [];
    return searching ? searchVectorLibrary(trimmed, scope as VectorCategoryId | 'all') : getAssetsByCategory(vectorCategory);
  }, [searching, trimmed, scope, category, vectorCategory]);

  // Mockups appear in "All" and in their own pill; vector-category pills hide them.
  const mockupResults = useMemo(() => {
    const visible = category === 'mockups' || category === 'all' || searchAll;
    if (!visible) return [];
    return searching ? searchMockups(trimmed) : MOCKUP_LIBRARY;
  }, [category, searchAll, searching, trimmed]);

  // How many extra matches exist in other groups (drives the "search all" hint).
  const outsideMatches = useMemo(() => {
    if (!searching || scope === 'all' || category === 'mockups') return 0;
    return searchVectorLibrary(trimmed, 'all').length + searchMockups(trimmed).length - results.length;
  }, [searching, scope, category, trimmed, results.length]);

  const grouped = useMemo(() => {
    if (searching || category !== 'all') return null;
    return VECTOR_CATEGORIES.map((c) => ({
      category: c,
      assets: getAssetsByCategory(c.id),
    }));
  }, [searching, category]);

  const handleAddMockup = useCallback(
    (id: MockupId) => {
      controllerRef.current.addMockupFrame(id);
      if (!inDock) dispatch({ type: 'CLOSE_PANEL' });
    },
    [dispatch, inDock],
  );

  const handleAdd = useCallback(
    (asset: VectorAsset) => {
      const controller = controllerRef.current;
      if (asset.native) {
        const actions: Record<NativeShape, () => void> = {
          rect: controller.addRect,
          circle: controller.addCircle,
          triangle: controller.addTriangle,
          rightTriangle: controller.addRightTriangle,
          star: controller.addStar,
          hexagon: controller.addHexagon,
          pentagon: controller.addPentagon,
          heart: controller.addHeart,
          arrow: controller.addArrow,
        };
        actions[asset.native]();
      } else {
        addVectorElement(controller, asset);
      }
      // Bottom sheet closes after adding (as before); the desktop dock stays
      // open so several elements can be added in a row.
      if (!inDock) dispatch({ type: 'CLOSE_PANEL' });
    },
    [dispatch, inDock],
  );

  const selectCategory = (id: CategoryFilter) => {
    setCategory(id);
    setSearchAll(false);
  };

  const gridClass = inDock
    ? 'grid grid-cols-3 gap-2'
    : 'grid grid-cols-4 gap-2 sm:grid-cols-6';

  const pills: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    ...VECTOR_CATEGORIES,
    { id: 'mockups', label: 'Mockups' },
  ];
  const mockupGridClass = inDock ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-3 gap-2 sm:grid-cols-4';

  const sheetStyle: React.CSSProperties = inDock
    ? { background: SURFACE, border: 'none' }
    : {
        background: SURFACE,
        border: 'none',
        height: 'min(80vh, 640px)',
        maxHeight: '80vh',
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
        overflow: 'hidden',
      };

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={sheetStyle}
        data-testid="add-element-sheet"
      >
        {/* Header + search + category pills. Sticky in the dock (which scrolls
            as a whole), fixed above the scrolling grid in the bottom sheet. */}
        <div
          className="sticky top-0 z-10 flex-shrink-0"
          style={{ background: SURFACE }}
        >
          <SheetHeader className={inDock ? 'sr-only' : 'px-4 pb-2 pt-4 pr-10'}>
            <SheetTitle className="text-sm font-semibold">Add Element</SheetTitle>
          </SheetHeader>

          <div className={inDock ? 'pb-2 pl-3 pr-10 pt-3' : 'px-4 pb-2'}>
            <div
              className="flex h-9 items-center gap-2 rounded-lg border px-2.5 focus-within:border-[rgba(0,242,254,0.6)]"
              style={{ background: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.1)' }}
            >
              <Search size={14} className="flex-shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  category === 'all'
                    ? 'Search elements…'
                    : `Search in ${category === 'mockups' ? 'Mockups' : getCategoryLabel(category)}…`
                }
                aria-label="Search elements"
                data-testid="vector-search-input"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => { setQuery(''); setSearchAll(false); }}
                  aria-label="Clear search"
                  className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Element categories"
            data-testid="vector-category-tabs"
            className={`flex gap-1.5 overflow-x-auto pb-2.5 ${inDock ? 'px-3' : 'px-4'}`}
            style={{
              scrollbarWidth: 'none',
              touchAction: 'pan-x',
              overscrollBehaviorX: 'contain',
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {pills.map((pill) => {
              const active = category === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectCategory(pill.id)}
                  data-testid={`vector-tab-${pill.id}`}
                  className="flex-shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                  style={{
                    color: active ? ACCENT : '#9ca3af',
                    background: active ? 'rgba(0,242,254,0.12)' : 'rgba(255,255,255,0.04)',
                    borderColor: active ? 'rgba(0,242,254,0.55)' : 'rgba(255,255,255,0.08)',
                    touchAction: 'manipulation',
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
          <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />
        </div>

        {/* Results. Own scroll area in the bottom sheet; flows inside the dock's scroller on desktop. */}
        <div
          className={inDock ? 'px-3 pt-3' : 'min-h-0 flex-1 overflow-y-auto px-4 pt-3'}
          style={{
            paddingBottom: 'max(24px, env(safe-area-inset-bottom))',
            overscrollBehaviorY: 'contain',
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y',
          }}
          data-testid="vector-results"
        >
          {/* Vector elements (hidden in the Mockups pill) */}
          {category !== 'mockups' && (grouped ? (
            <div className="space-y-5">
              {grouped.map(({ category: c, assets }) => (
                <section key={c.id}>
                  <SectionLabel>{c.label}</SectionLabel>
                  <div className={gridClass}>
                    {assets.map((asset) => (
                      <ElementCard key={asset.id} asset={asset} onAdd={handleAdd} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : results.length > 0 ? (
            <section>
              <SectionLabel>
                {searching
                  ? `${results.length} result${results.length === 1 ? '' : 's'}${
                      scope === 'all' ? '' : ` in ${getCategoryLabel(category as VectorCategoryId)}`
                    }`
                  : getCategoryLabel(category as VectorCategoryId)}
              </SectionLabel>
              <div className={gridClass}>
                {results.map((asset) => (
                  <ElementCard key={asset.id} asset={asset} onAdd={handleAdd} />
                ))}
              </div>
            </section>
          ) : null)}

          {/* Mockup frames */}
          {mockupResults.length > 0 && (
            <div className={`space-y-5 ${category === 'mockups' ? '' : 'mt-5'}`} data-testid="mockup-results">
              {searching ? (
                <section>
                  <SectionLabel>Mockups ({mockupResults.length})</SectionLabel>
                  <div className={mockupGridClass}>
                    {mockupResults.map((def) => (
                      <MockupCard key={def.id} def={def} onAdd={handleAddMockup} />
                    ))}
                  </div>
                </section>
              ) : (
                MOCKUP_CATEGORIES.map((mc) => {
                  const defs = getMockupsByCategory(mc.id);
                  if (defs.length === 0) return null;
                  return (
                    <section key={mc.id}>
                      <SectionLabel>{category === 'all' ? `Mockups · ${mc.label}` : mc.label}</SectionLabel>
                      <div className={mockupGridClass}>
                        {defs.map((def) => (
                          <MockupCard key={def.id} def={def} onAdd={handleAddMockup} />
                        ))}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
          )}

          {searching && results.length === 0 && mockupResults.length === 0 && (
            <div className="py-10 text-center text-xs text-muted-foreground" data-testid="vector-empty">
              No elements match “{trimmed}”.
            </div>
          )}

          {searching && outsideMatches > 0 && (
            <button
              type="button"
              onClick={() => setSearchAll(true)}
              data-testid="vector-search-all"
              className="mt-4 w-full rounded-lg border py-2 text-xs font-medium transition-colors"
              style={{
                color: ACCENT,
                borderColor: 'rgba(0,242,254,0.35)',
                background: 'rgba(0,242,254,0.06)',
                touchAction: 'manipulation',
              }}
            >
              {outsideMatches} more in other groups — search all
            </button>
          )}
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
