import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { QrCode, Search, X } from 'lucide-react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { addVectorElement } from '@/lib/addVectorElement';
import { add3DIcon } from '@/lib/add3DIcon';
import {
  THREE_D_CATEGORY_LABEL,
  getThreeDIconDataUrl,
  searchThreeDIcons,
  type ThreeDIconDef,
} from '@/data/threeDIconLibrary';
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

type CategoryFilter = VectorCategoryId | 'all' | 'mockups' | '3d';

const categoryLabel = (c: CategoryFilter): string =>
  c === 'mockups' ? 'Mockups' : c === '3d' ? THREE_D_CATEGORY_LABEL : c === 'all' ? 'All' : getCategoryLabel(c);

/** Short names for the one-line category strip; section headings keep the full ones. */
const PILL_LABELS: Partial<Record<CategoryFilter, string>> = {
  basic: 'Shapes',
  badges: 'Badges',
  arrows: 'Arrows',
  organic: 'Blobs',
  decor: 'Flourishes',
  corners: 'Borders',
  wedding: 'Wedding',
};

const SURFACE = '#0d1117';
const ACCENT = VECTOR_DEFAULT_COLOR;

/** Detailed line-art groups get a larger thumbnail so ornaments stay readable. */
const LARGE_THUMB_CATEGORIES = new Set<VectorCategoryId>(['corners', 'wedding']);

/** Two-line label: long names wrap instead of being cut off with an ellipsis. */
function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="line-clamp-2 min-h-[2.3em] w-full break-words text-center text-[10px] leading-[1.15] text-muted-foreground"
      style={{ overflowWrap: 'anywhere' }}
    >
      {children}
    </span>
  );
}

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
  const large = LARGE_THUMB_CATEGORIES.has(asset.category);
  const vbMax = Math.max(...(asset.viewBox ?? DEFAULT_VIEWBOX).split(/\s+/).slice(2).map(Number));
  // Hairline ornaments would vanish at thumbnail size, so previews keep a minimum stroke.
  const thumbStroke = Math.max(asset.strokeWidth ?? DEFAULT_STROKE_WIDTH, vbMax * 0.034);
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
        containIntrinsicSize: large ? 'auto 92px' : 'auto 76px',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <svg
        viewBox={asset.viewBox ?? DEFAULT_VIEWBOX}
        className={large ? 'h-12 w-12 flex-shrink-0' : 'h-9 w-9 flex-shrink-0'}
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={asset.d}
          fill={isStroke ? 'none' : ACCENT}
          fillRule={asset.evenodd ? 'evenodd' : undefined}
          stroke={isStroke ? ACCENT : undefined}
          strokeWidth={isStroke ? thumbStroke : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <CardLabel>{asset.name}</CardLabel>
    </button>
  );
});

const ThreeDIconCard = memo(function ThreeDIconCard({
  icon,
  onAdd,
}: {
  icon: ThreeDIconDef;
  onAdd: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onAdd(icon.id)}
      aria-label={`Add ${icon.name} 3D icon`}
      data-testid={`add-3d-icon-${icon.id}`}
      className="flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors active:scale-95 active:bg-[rgba(0,242,254,0.12)] hover:border-[rgba(0,242,254,0.5)]"
      style={{
        background: 'rgba(0,242,254,0.03)',
        borderColor: 'rgba(255,255,255,0.08)',
        touchAction: 'manipulation',
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto 84px',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* Inline SVG data URL: generated locally, zero network requests. */}
      <img
        src={getThreeDIconDataUrl(icon.id)}
        alt=""
        draggable={false}
        decoding="async"
        className="h-12 w-12 flex-shrink-0 select-none object-contain"
        aria-hidden="true"
      />
      <CardLabel>{icon.name}</CardLabel>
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
      <CardLabel>{def.name}</CardLabel>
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

  const vectorCategory: VectorCategoryId | 'all' =
    category === 'mockups' || category === '3d' ? 'all' : category;

  // Vector elements are hidden in the Mockups and 3D Icons pills
  // unless the person widens a search to every group.
  const vectorVisible = category !== 'mockups' && (category !== '3d' || searchAll);

  const results = useMemo(() => {
    if (!vectorVisible) return [];
    return searching ? searchVectorLibrary(trimmed, scope as VectorCategoryId | 'all') : getAssetsByCategory(vectorCategory);
  }, [searching, trimmed, scope, vectorVisible, vectorCategory]);

  // 3D icons appear in "All" and in their own pill; other category pills hide them.
  const threeDResults = useMemo(() => {
    const visible = category === '3d' || category === 'all' || searchAll;
    if (!visible) return [];
    return searching ? searchThreeDIcons(trimmed) : searchThreeDIcons('');
  }, [category, searchAll, searching, trimmed]);

  // Mockups appear in "All" and in their own pill; vector-category pills hide them.
  const mockupResults = useMemo(() => {
    const visible = category === 'mockups' || category === 'all' || searchAll;
    if (!visible) return [];
    return searching ? searchMockups(trimmed) : MOCKUP_LIBRARY;
  }, [category, searchAll, searching, trimmed]);

  // How many extra matches exist in other groups (drives the "search all" hint).
  const outsideMatches = useMemo(() => {
    if (!searching || scope === 'all' || category === 'mockups') return 0;
    const total =
      searchVectorLibrary(trimmed, 'all').length +
      searchMockups(trimmed).length +
      searchThreeDIcons(trimmed).length;
    const inScope = results.length + threeDResults.length;
    return total - inScope;
  }, [searching, scope, category, trimmed, results.length, threeDResults.length]);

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

  const handleAdd3DIcon = useCallback(
    (id: string) => {
      void add3DIcon(controllerRef.current, id);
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

  // Category strip: track which edges have more pills, for the fade.
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  useEffect(() => {
    if (!strip) return;
    const update = () => {
      const left = strip.scrollLeft > 1;
      const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setFade((f) => (f.left === left && f.right === right ? f : { left, right }));
    };
    // A plain mouse wheel only scrolls vertically, so turn it sideways here.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const before = strip.scrollLeft;
      strip.scrollLeft += e.deltaY;
      if (strip.scrollLeft !== before) e.preventDefault();
    };
    // Reopening the panel keeps the chosen category, so bring its pill into view.
    const active = strip.querySelector<HTMLElement>('[aria-selected="true"]');
    if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(strip);
    strip.addEventListener('scroll', update, { passive: true });
    strip.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      strip.removeEventListener('scroll', update);
      strip.removeEventListener('wheel', onWheel);
    };
  }, [strip]);

  const fadeMask = `linear-gradient(to right, ${fade.left ? 'transparent, #000 24px' : '#000, #000 24px'}, ${
    fade.right ? '#000 calc(100% - 24px), transparent' : '#000 calc(100% - 24px), #000'
  })`;

  const closeButton = (
    <button
      type="button"
      onClick={() => dispatch({ type: 'CLOSE_PANEL' })}
      aria-label="Close Add Element"
      data-testid="add-element-close"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ touchAction: 'manipulation' }}
    >
      <X size={18} aria-hidden="true" />
    </button>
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
    ...VECTOR_CATEGORIES.flatMap((c) =>
      c.id === 'icons2d' ? [c, { id: '3d' as const, label: THREE_D_CATEGORY_LABEL }] : [c],
    ),
    { id: 'mockups', label: 'Mockups' },
  ];
  const mockupGridClass = inDock ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-3 gap-2 sm:grid-cols-4';

  const threeDSection = threeDResults.length > 0 && (
    <section data-testid="threed-results">
      <SectionLabel>
        {searching ? `${THREE_D_CATEGORY_LABEL} (${threeDResults.length})` : THREE_D_CATEGORY_LABEL}
      </SectionLabel>
      <div className={mockupGridClass}>
        {threeDResults.map((icon) => (
          <ThreeDIconCard key={icon.id} icon={icon} onAdd={handleAdd3DIcon} />
        ))}
      </div>
    </section>
  );
  const hasVectorBlock = vectorVisible && (grouped !== null || results.length > 0);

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
        showCloseButton={false}
      >
        {/* Header + search + category pills. Sticky in the dock (which scrolls
            as a whole), fixed above the scrolling grid in the bottom sheet. */}
        <div
          className="sticky top-0 z-10 flex-shrink-0"
          style={{ background: SURFACE }}
        >
          {/* The dock already shows the title, so there the × sits beside search. */}
          <SheetHeader
            className={inDock ? 'sr-only' : 'flex-row items-center justify-between space-y-0 px-4 pb-2 pt-3'}
          >
            <SheetTitle className="text-sm font-semibold">Add Element</SheetTitle>
            {!inDock && closeButton}
          </SheetHeader>

          <div className={`flex items-center gap-2 pb-2 ${inDock ? 'px-3 pt-3' : 'px-4'}`}>
            <div
              className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 focus-within:border-[rgba(0,242,254,0.6)]"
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
                    : `Search in ${categoryLabel(category)}…`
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
            {inDock && closeButton}
          </div>

          <div className={`pb-2 ${inDock ? 'px-3' : 'px-4'}`}>
            <button
              type="button"
              onClick={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'qrCode' })}
              data-testid="add-qr-code"
              className="flex h-9 w-full items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 text-xs font-medium text-primary"
            >
              <QrCode size={15} aria-hidden="true" />
              QR Code
            </button>
          </div>

          <div
            ref={setStrip}
            role="tablist"
            aria-label="Element categories"
            data-testid="vector-category-tabs"
            className={`relative flex shrink-0 flex-nowrap gap-2 overflow-x-auto pb-2.5 [&::-webkit-scrollbar]:hidden ${inDock ? 'px-3' : 'px-4'}`}
            style={{
              scrollbarWidth: 'none',
              overscrollBehaviorX: 'contain',
              maskImage: fadeMask,
              WebkitMaskImage: fadeMask,
            }}
          >
            {pills.map((pill) => {
              const active = category === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  title={pill.label}
                  aria-selected={active}
                  onClick={() => selectCategory(pill.id)}
                  data-testid={`vector-tab-${pill.id}`}
                  className="shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                  style={{
                    color: active ? ACCENT : '#9ca3af',
                    background: active ? 'rgba(0,242,254,0.12)' : 'rgba(255,255,255,0.04)',
                    borderColor: active ? 'rgba(0,242,254,0.55)' : 'rgba(255,255,255,0.08)',
                    touchAction: 'manipulation',
                  }}
                >
                  {PILL_LABELS[pill.id] ?? pill.label}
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
          {/* Vector elements (hidden in the Mockups and 3D Icons pills) */}
          {vectorVisible && (grouped ? (
            <div className="space-y-5">
              {grouped.map(({ category: c, assets }) => (
                <div key={c.id} className="space-y-5">
                  <section>
                    <SectionLabel>{c.label}</SectionLabel>
                    <div className={LARGE_THUMB_CATEGORIES.has(c.id) ? mockupGridClass : gridClass}>
                      {assets.map((asset) => (
                        <ElementCard key={asset.id} asset={asset} onAdd={handleAdd} />
                      ))}
                    </div>
                  </section>
                  {/* 3D Icons sit right after the 2D Icons in the "All" view. */}
                  {c.id === 'icons2d' && threeDSection}
                </div>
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
              <div className={category !== 'all' && LARGE_THUMB_CATEGORIES.has(category as VectorCategoryId) ? mockupGridClass : gridClass}>
                {results.map((asset) => (
                  <ElementCard key={asset.id} asset={asset} onAdd={handleAdd} />
                ))}
              </div>
            </section>
          ) : null)}

          {/* 3D icons (own pill, search hits, and "All" when not already grouped above) */}
          {!grouped && threeDSection && (
            <div className={hasVectorBlock ? 'mt-5' : ''}>{threeDSection}</div>
          )}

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

          {searching && results.length === 0 && mockupResults.length === 0 && threeDResults.length === 0 && (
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
