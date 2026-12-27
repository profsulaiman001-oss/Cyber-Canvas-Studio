import type { PageTransition } from '@/lib/transitions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasController, CanvasHistoryState } from '@/hooks/useFabricCanvas';
import { useEditor, type CanvasBgConfig, type PageMeta } from '@/store/editorStore';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import { useToast } from '@/hooks/use-toast';
import { renderPageToDataUrl } from '@/lib/renderProjectImage';
import {
  MAX_PAGES,
  PAGES_KEY,
  attachStoredDuration,
  attachStoredPages,
  autoPageName,
  cloneJson,
  isAutoPageName,
  newPageId,
  readStoredDuration,
  readStoredPages,
  stripStoredDuration,
  stripStoredPages,
  type StoredPages,
} from '@/lib/pages';
import { DEFAULT_PAGE_DURATION, normalizePageDuration } from '@/lib/animation';
import { attachStoredAudio, readStoredAudio, stripStoredAudio } from '@/lib/audioStored';
import { audioTrackStore } from '@/lib/audioTrack';
import {
  DEFAULT_DPI,
  DEFAULT_UNIT,
  attachStoredUnits,
  readStoredUnits,
  stripStoredUnits,
} from '@/lib/units';

type Json = Record<string, unknown>;

const THUMB_SIDE = 160;
const BLANK_PAGE_JSON = (): Json => ({ version: '7.3.1', objects: [], background: '#ffffff' });

/** Everything needed to bring one page back exactly as it was left. */
interface PageRuntime {
  id: string;
  name: string;
  /** Canvas JSON while the page is NOT open; null for the open page (the live canvas is the truth). */
  json: Json | null;
  /** Page-scoped Undo/Redo stacks, set while the page is not open. */
  history: CanvasHistoryState | null;
  canvasBg: CanvasBgConfig;
  guides: { h: number[]; v: number[] };
  thumbnailUrl?: string;
  /** Playback length in seconds; undefined = the 3.0s default. */
  duration?: number;
  transition?: PageTransition;
}

interface Snapshot {
  pages: PageRuntime[];
  active: number;
}

export interface PageExportItem {
  index: number;
  name: string;
  json: Json;
  duration?: number;
  transition?: PageTransition;
}

export interface PageManagerApi {
  pages: PageMeta[];
  activePageIndex: number;
  busy: boolean;
  maxPages: number;
  goTo: (index: number) => Promise<void>;
  addBlank: () => Promise<void>;
  duplicate: (index?: number) => Promise<void>;
  remove: (index?: number, confirmed?: boolean) => Promise<void>;
  move: (index: number, direction: -1 | 1) => void;
  rename: (index: number, name: string) => void;
  /** Playback length of the open page in seconds. */
  pageDuration: number;
  setPageDuration: (seconds: number) => void;
  setTransition: (index: number, transition: PageTransition | undefined) => void;
  /** Canvas JSON of every page in order; the open page is read live. */
  getPagesForExport: () => Promise<PageExportItem[]>;
}

interface UsePageManagerParams {
  /** The raw Fabric controller (not the page-aware wrapper). */
  controller: CanvasController;
  /** Leave pen / brush / vector editing and close panels before swapping pages. */
  resetTools: () => void;
  /** A page was added / removed / reordered / renamed: mark dirty + auto-save. */
  onStructureChanged: () => void;
}

function hasContent(json: Json | null): boolean {
  const objects = json?.objects;
  return Array.isArray(objects) && objects.length > 0;
}

/**
 * Multi-page (carousel / artboard) manager.
 *
 * The Fabric canvas always shows ONE page. Every other page is kept as a
 * serialized JSON in `pagesRef`, together with its own Undo/Redo stacks
 * (via captureHistory / restoreHistory), canvas background and guides, so a
 * page switch can never leak layers or history into another page.
 *
 * Persistence is transparent: `getJSON` adds a `spxPages` block to the active
 * canvas JSON and `loadFromJSON` rebuilds the pages from it. A single-page
 * design serializes exactly like before.
 */
export function usePageManager({ controller, resetTools, onStructureChanged }: UsePageManagerParams) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const resetToolsRef = useRef(resetTools);
  resetToolsRef.current = resetTools;
  const changedRef = useRef(onStructureChanged);
  changedRef.current = onStructureChanged;

  const pagesRef = useRef<PageRuntime[]>([]);
  const activeRef = useRef(0);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  /** Page runtimes (incl. inactive Undo stacks) behind a JSON handed out by getJSON. */
  const runtimeByJsonRef = useRef(new WeakMap<object, Snapshot>());
  const lastSerializedRef = useRef<Json | null>(null);
  const thumbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── bootstrap / publishing ─────────────────────────────────────── */
  const ensureInit = useCallback(() => {
    if (pagesRef.current.length > 0) return;
    const first = stateRef.current.pages[0];
    pagesRef.current = [{
      id: first?.id ?? newPageId(),
      name: first?.name ?? autoPageName(0),
      json: null,
      history: null,
      canvasBg: stateRef.current.canvasBg,
      guides: stateRef.current.guides,
      duration: first?.duration,
      transition: first?.transition,
    }];
    activeRef.current = 0;
  }, []);

  const normalizeNames = useCallback(() => {
    pagesRef.current.forEach((page, index) => {
      if (isAutoPageName(page.name)) page.name = autoPageName(index);
    });
  }, []);

  const publish = useCallback(() => {
    normalizeNames();
    dispatch({
      type: 'SET_PAGES',
      payload: {
        pages: pagesRef.current.map((p) => ({ id: p.id, name: p.name, thumbnailUrl: p.thumbnailUrl, duration: p.duration, transition: p.transition })),
        activePageIndex: activeRef.current,
      },
    });
  }, [dispatch, normalizeNames]);

  const guardBusy = useCallback(async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast({
        title: 'Page action failed',
        description: error instanceof Error ? error.message : 'Something went wrong. Your pages are unchanged.',
        variant: 'destructive',
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [toast]);

  /* ── thumbnails ─────────────────────────────────────────────────── */
  /** Non-intrusive snapshot of the open page (no selection / viewport changes). */
  const liveThumbnail = useCallback((): string | undefined => {
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return undefined;
    try {
      const { width, height } = stateRef.current.canvasSize;
      const zoom = canvas.getZoom() || 1;
      const vp = canvas.viewportTransform ?? [zoom, 0, 0, zoom, 0, 0];
      const target = THUMB_SIDE / Math.max(width, height);
      // Render exactly the artboard rectangle whatever the pan / zoom is.
      const element = canvas.toCanvasElement(target / zoom, {
        left: vp[4], top: vp[5], width: width * zoom, height: height * zoom,
      });
      const flat = document.createElement('canvas');
      flat.width = element.width;
      flat.height = element.height;
      const ctx = flat.getContext('2d');
      if (!ctx) return undefined;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, flat.width, flat.height);
      ctx.drawImage(element, 0, 0);
      return flat.toDataURL('image/jpeg', 0.65);
    } catch {
      return undefined;
    }
  }, []);

  const refreshActiveThumbnail = useCallback(() => {
    if (busyRef.current || pagesRef.current.length === 0) return;
    const url = liveThumbnail();
    if (!url) return;
    const page = pagesRef.current[activeRef.current];
    if (!page) return;
    page.thumbnailUrl = url;
    publish();
  }, [liveThumbnail, publish]);

  /** Debounced: called whenever the open page's canvas changes. */
  const scheduleThumbnail = useCallback(() => {
    if (pagesRef.current.length <= 1 && stateRef.current.pages.length <= 1) return;
    if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
    thumbTimerRef.current = setTimeout(() => {
      thumbTimerRef.current = null;
      refreshActiveThumbnail();
    }, 900);
  }, [refreshActiveThumbnail]);

  const fillMissingThumbnails = useCallback(async () => {
    const { width, height } = stateRef.current.canvasSize;
    for (const page of [...pagesRef.current]) {
      if (page.thumbnailUrl || !page.json) continue;
      try {
        page.thumbnailUrl = await renderPageToDataUrl(page.json, width, height, {
          format: 'jpeg', quality: 0.65, multiplier: THUMB_SIDE / Math.max(width, height),
        });
        publish();
      } catch { /* a missing thumbnail only shows the page number */ }
    }
  }, [publish]);

  // Audio track edits (add, volume, mute, offset, remove) count as document changes: mark the
  // project dirty and let auto-save write the new `spxAudio` block.
  useEffect(() => audioTrackStore.subscribeEdits(() => {
    lastSerializedRef.current = null;
    changedRef.current();
  }), []);

  useEffect(() => () => {
    if (thumbTimerRef.current) clearTimeout(thumbTimerRef.current);
  }, []);

  /* ── capture / load ─────────────────────────────────────────────── */
  /** Freeze the open page (JSON, history, background, guides, thumbnail) into its runtime. */
  const captureActive = useCallback(() => {
    const ctrl = controllerRef.current;
    const canvas = ctrl.getCanvas();
    const page = pagesRef.current[activeRef.current];
    if (!canvas || !page) throw new Error('The canvas is not ready yet.');
    canvas.discardActiveObject();
    ctrl.pushUndoNow(); // flush a pending history entry into THIS page's stack
    page.json = stripStoredPages(ctrl.getJSON()) as Json;
    page.history = ctrl.captureHistory();
    page.canvasBg = stateRef.current.canvasBg;
    page.guides = stateRef.current.guides;
    page.thumbnailUrl = liveThumbnail() ?? page.thumbnailUrl;
  }, [liveThumbnail]);

  const loadIntoCanvas = useCallback(async (page: PageRuntime) => {
    const ctrl = controllerRef.current;
    if (!page.json) throw new Error('This page has no data.');
    resetToolsRef.current();
    await ctrl.loadFromJSON(page.json); // swaps atomically; clears history
    if (page.history) ctrl.restoreHistory(page.history);
    dispatch({ type: 'SET_CANVAS_BG', payload: page.canvasBg });
    dispatch({ type: 'SET_GUIDES', payload: page.guides });
    dispatch({ type: 'SET_SELECTED', payload: [] });
  }, [dispatch]);

  /**
   * Make `nextPages[nextActive]` the open page. The new list is only committed
   * once the canvas has loaded, so a failure leaves everything as it was.
   */
  const transition = useCallback(async (nextPages: PageRuntime[], nextActive: number) => {
    const target = nextPages[nextActive];
    await loadIntoCanvas(target);
    pagesRef.current = nextPages;
    activeRef.current = nextActive;
    target.json = null;
    target.history = null;
    publish();
  }, [loadIntoCanvas, publish]);

  /* ── public actions ─────────────────────────────────────────────── */
  const goTo = useCallback((index: number) => guardBusy(async () => {
    ensureInit();
    const pages = pagesRef.current;
    if (index < 0 || index >= pages.length || index === activeRef.current) return;
    captureActive();
    await transition([...pages], index);
    changedRef.current(); // persists the new active page index
  }), [captureActive, ensureInit, guardBusy, transition]);

  const insertPage = useCallback(async (build: (source: PageRuntime) => PageRuntime) => {
    ensureInit();
    const pages = pagesRef.current;
    if (pages.length >= MAX_PAGES) throw new Error(`A project can have up to ${MAX_PAGES} pages.`);
    captureActive();
    const source = pages[activeRef.current];
    const created = build(source);
    const at = activeRef.current + 1;
    const next = [...pages.slice(0, at), created, ...pages.slice(at)];
    await transition(next, at);
    changedRef.current();
  }, [captureActive, ensureInit, transition]);

  const addBlank = useCallback(() => guardBusy(() => insertPage((source) => ({
    id: newPageId(),
    name: autoPageName(0),
    json: BLANK_PAGE_JSON(),
    history: null,
    canvasBg: { ...source.canvasBg, type: 'solid', color: '#ffffff' },
    guides: { h: [], v: [] },
  }))), [guardBusy, insertPage]);

  const duplicate = useCallback((index?: number, confirmed?: boolean) => guardBusy(async () => {
    ensureInit();
    const from = index ?? activeRef.current;
    if (from < 0 || from >= pagesRef.current.length) return;
    // Duplicate right after the source page: open the source first if needed.
    if (from !== activeRef.current) {
      captureActive();
      await transition([...pagesRef.current], from);
    }
    await insertPage((source) => ({
      id: newPageId(),
      name: isAutoPageName(source.name) ? autoPageName(0) : `${source.name} copy`.slice(0, 80),
      json: cloneJson(source.json as Json),
      history: null,
      canvasBg: cloneJson(source.canvasBg),
      guides: cloneJson(source.guides),
      thumbnailUrl: source.thumbnailUrl,
      duration: source.duration,
      transition: source.transition,
    }));
  }), [captureActive, ensureInit, guardBusy, insertPage, transition]);

  const remove = useCallback((index?: number) => guardBusy(async () => {
    ensureInit();
    const pages = pagesRef.current;
    const at = index ?? activeRef.current;
    if (pages.length <= 1 || at < 0 || at >= pages.length) return; // one page always remains
    const isActive = at === activeRef.current;
    const content = isActive
      ? (controllerRef.current.getCanvas()?.getObjects().length ?? 0) > 0
      : hasContent(pages[at].json);
    if (content && !confirmed && !window.confirm(`Delete "${pages[at].name}"? This cannot be undone.`)) return;

    const next = pages.filter((_, i) => i !== at);
    if (isActive) {
      await transition(next, Math.min(at, next.length - 1));
    } else {
      pagesRef.current = next;
      activeRef.current = at < activeRef.current ? activeRef.current - 1 : activeRef.current;
      publish();
    }
    changedRef.current();
  }), [ensureInit, guardBusy, publish, transition]);

  const move = useCallback((index: number, direction: -1 | 1) => {
    ensureInit();
    const pages = [...pagesRef.current];
    const to = index + direction;
    if (busyRef.current || index < 0 || index >= pages.length || to < 0 || to >= pages.length) return;
    [pages[index], pages[to]] = [pages[to], pages[index]];
    const active = activeRef.current;
    activeRef.current = active === index ? to : active === to ? index : active;
    pagesRef.current = pages;
    publish();
    changedRef.current();
  }, [ensureInit, publish]);

  const rename = useCallback((index: number, name: string) => {
    ensureInit();
    const page = pagesRef.current[index];
    const trimmed = name.trim().slice(0, 80);
    if (!page || !trimmed || trimmed === page.name) return;
    page.name = trimmed;
    publish();
    changedRef.current();
  }, [ensureInit, publish]);

  const setPageDuration = useCallback((seconds: number) => {
    ensureInit();
    const page = pagesRef.current[activeRef.current];
    if (!page) return;
    const value = Math.round(normalizePageDuration(seconds) * 10) / 10;
    const next = value === DEFAULT_PAGE_DURATION ? undefined : value;
    if (next === page.duration) return;
    page.duration = next;
    lastSerializedRef.current = null;
    publish();
    changedRef.current();
  }, [ensureInit, publish]);

  const setTransition = useCallback((index: number, transition: PageTransition | undefined) => {
    ensureInit();
    const page = pagesRef.current[index];
    if (!page) return;
    page.transition = transition;
    lastSerializedRef.current = null;
    publish();
    changedRef.current();
  }, [ensureInit, publish]);

  /* ── persistence hooks (wrap the controller's getJSON / loadFromJSON) ── */
  const getJSON = useCallback((): object => {
    const ctrl = controllerRef.current;
    // Mid-switch the canvas and the page list disagree; hand out the last consistent copy.
    if (busyRef.current && lastSerializedRef.current) return lastSerializedRef.current;
    // Unit + DPI ride along in the canvas JSON (only when not the px default).
    const liveUnits = stateRef.current;
    // The project's optional audio track (Animation Phase 4A) rides along too; no block when there is none.
    const live = attachStoredAudio(
      attachStoredUnits(ctrl.getJSON() as Json, { unit: liveUnits.canvasUnit, dpi: liveUnits.canvasDpi }),
      audioTrackStore.serialize(),
    );
    const pages = pagesRef.current;
    if (pages.length <= 1) {
      // A single page keeps its duration beside the units; omitted at the default.
      const single = attachStoredDuration(live, pages[0]?.duration);
      lastSerializedRef.current = single;
      return single;
    }
    const active = activeRef.current;
    const latest = stateRef.current;
    const stored: StoredPages = {
      v: 1,
      activePageIndex: active,
      pages: pages.map((page, index) => ({
        id: page.id,
        name: page.name,
        background: index === active ? latest.canvasBg : page.canvasBg,
        thumbnailUrl: page.thumbnailUrl,
        canvasData: index === active ? null : page.json,
        ...(page.duration !== undefined ? { duration: page.duration } : {}),
        ...(page.transition ? { transition: page.transition } : {}),
      })),
    };
    const out = attachStoredPages(live, stored);
    // Lets a desktop tab switch bring back every page's Undo/Redo, not just the open page's.
    runtimeByJsonRef.current.set(out, {
      pages: pages.map((page, index) => (index === active
        ? { ...page, json: null, history: ctrl.captureHistory(), canvasBg: latest.canvasBg, guides: latest.guides }
        : { ...page })),
      active,
    });
    lastSerializedRef.current = out;
    return out;
  }, []);

  const loadFromJSON = useCallback(async (json: object) => {
    const ctrl = controllerRef.current;
    const stored = readStoredPages(json);
    // Restore the document's unit + DPI (a design saved without them is px).
    const units = readStoredUnits(json);
    dispatch({ type: 'SET_CANVAS_UNITS', payload: { unit: units?.unit ?? DEFAULT_UNIT, dpi: units?.dpi ?? DEFAULT_DPI } });
    const singleDuration = readStoredDuration(json);
    // Every document load sets the project's audio track (or clears it when the document has none).
    audioTrackStore.restore(readStoredAudio(json));
    await ctrl.loadFromJSON(stripStoredAudio(stripStoredDuration(stripStoredUnits(stripStoredPages(json)))));

    if (!stored || stored.pages.length <= 1) {
      pagesRef.current = [{
        id: stored?.pages[0]?.id ?? newPageId(),
        name: stored?.pages[0]?.name ?? autoPageName(0),
        json: null,
        history: null,
        canvasBg: stateRef.current.canvasBg,
        guides: { h: [], v: [] },
        duration: stored?.pages[0]?.duration ?? singleDuration ?? undefined,
        transition: stored?.pages[0]?.transition,
      }];
      activeRef.current = 0;
      lastSerializedRef.current = null;
      publish();
      return;
    }

    const active = stored.activePageIndex;
    const known = runtimeByJsonRef.current.get(json);
    const sameDoc = known
      && known.pages.length === stored.pages.length
      && known.pages.every((p, i) => p.id === stored.pages[i].id);
    const base = stateRef.current.canvasBg;
    const fallbackBg = (data: Json | null): CanvasBgConfig => {
      // A page saved without its config but carrying an artboard image.
      const withImage = data ? resolveCanvasBackground(base, data) : null;
      if (withImage?.type === 'image') return withImage;
      const bg = data?.background;
      return typeof bg === 'string' && bg
        ? { ...base, type: 'solid', color: bg }
        : { ...base, type: typeof bg === 'string' ? 'transparent' : base.type };
    };

    pagesRef.current = stored.pages.map((page, index): PageRuntime => {
      const prior = sameDoc ? known!.pages[index] : null;
      return {
        id: page.id,
        name: page.name,
        json: index === active ? null : page.canvasData,
        history: prior?.history ?? null,
        canvasBg: page.background ?? prior?.canvasBg ?? fallbackBg(page.canvasData),
        guides: prior?.guides ?? { h: [], v: [] },
        thumbnailUrl: page.thumbnailUrl ?? prior?.thumbnailUrl,
        duration: page.duration,
        transition: page.transition,
      };
    });
    activeRef.current = active;
    const open = pagesRef.current[active];
    // The open page's own Undo/Redo comes back with it.
    if (open.history) {
      ctrl.restoreHistory(open.history);
      open.history = null;
    }
    lastSerializedRef.current = null;
    dispatch({ type: 'SET_CANVAS_BG', payload: open.canvasBg });
    publish();
    void fillMissingThumbnails();
  }, [dispatch, fillMissingThumbnails, publish]);

  const getPagesForExport = useCallback(async (): Promise<PageExportItem[]> => {
    ensureInit();
    const live = stripStoredPages(controllerRef.current.getJSON()) as Json;
    return pagesRef.current.map((page, index) => ({
      index,
      name: page.name,
      json: index === activeRef.current ? live : (page.json ?? BLANK_PAGE_JSON()),
      duration: page.duration,
      transition: page.transition,
    }));
  }, [ensureInit]);

  const api = useMemo<PageManagerApi>(() => ({
    pages: state.pages,
    activePageIndex: state.activePageIndex,
    busy,
    maxPages: MAX_PAGES,
    pageDuration: state.pages[state.activePageIndex]?.duration ?? DEFAULT_PAGE_DURATION,
    setPageDuration,
    setTransition,
    goTo,
    addBlank,
    duplicate,
    remove,
    move,
    rename,
    getPagesForExport,
  }), [state.pages, state.activePageIndex, busy, goTo, addBlank, duplicate, remove, move, rename, setPageDuration, getPagesForExport]);

  return { api, getJSON, loadFromJSON, scheduleThumbnail };
}

export { PAGES_KEY };
