import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { addVectorElement } from '@/lib/addVectorElement';
import { addBackgroundLayer } from '@/lib/addBackground';
import { add3DIcon } from '@/lib/add3DIcon';
import {
  THREE_D_CATEGORY_LABEL,
  getThreeDIconDataUrl,
  searchThreeDIcons,
  type ThreeDIconDef,
} from '@/data/threeDIconLibrary';
import {
  BACKGROUND_CATEGORY_LABEL,
  BACKGROUND_GROUPS,
  BACKGROUND_LIBRARY,
  getBackgroundThumb,
  searchBackgrounds,
  type BackgroundDef,
} from '@/data/backgroundLibrary';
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

type CategoryFilter = VectorCategoryId | 'all' | 'mockups' | '3d' | 'backgrounds';

const categoryLabel = (c: CategoryFilter): string =>
  c === 'mockups' ? 'Mockups' : c === 'backgrounds' ? BACKGROUND_CATEGORY_LABEL : c === '3d' ? THREE_D_CATEGORY_LABEL : c === 'all' ? 'All' : getCategoryLabel(c);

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

/** Fires once when the element nears the viewport, so thumbnails paint only when needed. */
function useNearViewport<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '160px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}

const BackgroundCard = memo(function BackgroundCard({
  def,
  busy,
  onAdd,
}: {
  def: BackgroundDef;
  busy: boolean;
  onAdd: (id: string) => void;
}) {
  const [ref, near] = useNearViewport<HTMLButtonElement>();
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (!near || thumb) return;
    // Deferred a tick so opening the panel is never blocked by thumbnail painting.
    const t = window.setTimeout(() => setThumb(getBackgroundThumb(def.id)), 0);
    return () => window.clearTimeout(t);
  }, [near, thumb, def.id]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onAdd(def.id)}
      disabled={busy}
      aria-label={`Apply ${def.name} background`}
      aria-busy={busy}
      data-testid={`add-background-${def.id}`}
      className="flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors active:scale-95 hover:border-[rgba(0,242,254,0.5)]"
      style={{
        background: 'rgba(0,242,254,0.03)',
        borderColor: busy ? 'rgba(0,242,254,0.6)' : 'rgba(255,255,255,0.08)',
        opacity: busy ? 0.7 : 1,
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span
        className="block w-full overflow-hidden rounded-md"
        style={{ aspectRatio: '4 / 3', background: '#161B22' }}
      >
        {thumb && (
          <img src={thumb} alt="" draggable={false} decoding="async" className="h-full w-full select-none object-cover" aria-hidden="true" />
        )}
      </span>
      <CardLabel>{busy ? 'Applying…' : def.name}</CardLabel>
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
  const [busyBgId, setBusyBgId] = useState<string | null>(null);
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
    category === 'mockups' || category === '3d' || category === 'backgrounds' ? 'all' : category;

  // Vector elements are hidden in the Mockups, 3D Icons and Backgrounds pills
  // unless the person widens a search to every group.
  const vectorVisible = category !== 'mockups' && ((category !== '3d' && category !== 'backgrounds') || searchAll);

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

  // Backgrounds appear in "All" and in their own pill; vector-category pills hide them.
  const backgroundResults = useMemo(() => {
    const visible = category === 'backgrounds' || category === 'all' || searchAll;
    if (!visible) return [];
    return searching ? searchBackgrounds(trimmed) : BACKGROUND_LIBRARY;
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
      searchThreeDIcons(trimmed).length +
      searchBackgrounds(trimmed).length;
    const inScope = results.length + threeDResults.length + backgroundResults.length;
    return total - inScope;
  }, [searching, scope, category, trimmed, results.length, threeDResults.length, backgroundResults.length]);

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

  const designSizeRef = useRef(state.canvasSize);
  designSizeRef.current = state.canvasSize;

  const handleAddBackground = useCallback(
    async (id: string) => {
      setBusyBgId(id);
      try {
        const ok = await addBackgroundLayer(controllerRef.current, id, designSizeRef.current);
        if (ok && !inDock) dispatch({ type: 'CLOSE_PANEL' });
      } finally {
        setBusyBgId(null);
      }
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
    { id: 'backgrounds', label: BACKGROUND_CATEGORY_LABEL },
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
  const backgroundSection = backgroundResults.length > 0 && (
    <div className={`space-y-5 ${category === 'backgrounds' ? '' : 'mt-5'}`} data-testid="background-results">
      {searching ? (
        <section>
          <SectionLabel>{BACKGROUND_CATEGORY_LABEL} ({backgroundResults.length})</SectionLabel>
          <div className={mockupGridClass}>
            {backgroundResults.map((def) => (
              <BackgroundCard key={def.id} def={def} busy={busyBgId === def.id} onAdd={handleAddBackground} />
            ))}
          </div>
        </section>
      ) : (
        BACKGROUND_GROUPS.map((g) => {
          const defs = backgroundResults.filter((b) => b.group === g.id);
          if (defs.length === 0) return null;
          return (
            <section key={g.id}>
              <SectionLabel>{category === 'all' ? `${BACKGROUND_CATEGORY_LABEL} · ${g.label}` : g.label}</SectionLabel>
              <div className={mockupGridClass}>
                {defs.map((def) => (
                  <BackgroundCard key={def.id} def={def} busy={busyBgId === def.id} onAdd={handleAddBackground} />
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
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

          {/* Premium & wedding backgrounds */}
          {backgroundSection}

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

          {searching && results.length === 0 && mockupResults.length === 0 && threeDResults.length === 0 && backgroundResults.length === 0 && (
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
