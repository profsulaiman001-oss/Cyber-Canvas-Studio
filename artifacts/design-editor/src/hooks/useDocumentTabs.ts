import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { CanvasController, CanvasHistoryState } from '@/hooks/useFabricCanvas';
import {
  clearOpenTabsSession,
  deleteProjectById,
  getOpenTabsSession,
  loadProjectById,
  setActiveProjectId,
  setOpenTabsSession,
  useProjects,
} from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { readBackgroundImageMeta, resolveCanvasBackground } from '@/lib/canvasBackground';
import { createBlankProject } from '@/lib/projectLaunch';
import { loadAppSettings } from '@/lib/appSettings';

/** Name a design has until the user renames it. Tabs show "Design N" for it. */
export const DEFAULT_DESIGN_NAME = 'Untitled Design';
/** Inactive tabs keep their canvas JSON + history in memory, so cap the count. */
export const MAX_DOCUMENT_TABS = 10;

export interface DocumentTab {
  /** Project id — every open tab is a persisted project. */
  id: string;
  name: string;
  /** Sequential number used for the "Design N" label while unnamed. */
  ordinal: number;
  dirty: boolean;
}

export function isDefaultDesignName(name: string): boolean {
  const trimmed = name.trim().toLowerCase();
  return trimmed === '' || trimmed === DEFAULT_DESIGN_NAME.toLowerCase();
}

export function documentTabLabel(tab: Pick<DocumentTab, 'name' | 'ordinal'>): string {
  return isDefaultDesignName(tab.name) ? `Design ${tab.ordinal}` : tab.name;
}

/** Everything needed to bring one design back exactly as it was left. */
interface TabRuntime {
  json: object;
  history: CanvasHistoryState | null;
  canvasBg: CanvasBgConfig;
  guides: { h: number[]; v: number[] };
  width: number;
  height: number;
  dirty: boolean;
  name: string;
}

interface UseDocumentTabsParams {
  /** true on desktop (useIsDesktop); tabs never act while false. */
  enabled: boolean;
  controller: CanvasController;
  currentProjectId: string | null;
  currentProjectIdRef: MutableRefObject<string | null>;
  setCurrentProjectId: (id: string | null) => void;
  saveCurrentProject: () => Promise<void>;
  /** Called after the last open tab is closed (e.g. return to Home). */
  onLastTabClosed?: () => void;
  /**
   * Called when the open design is discarded with its last tab (a pristine
   * design that was deleted), so nothing re-saves or re-seeds a deleted project.
   */
  onActiveProjectDiscarded?: () => void;
}

/** A never-renamed, empty, untouched design: safe to discard instead of leaving clutter in Recents. */
function isPristineRuntime(rt: { json: object; history: CanvasHistoryState | null; dirty: boolean; name: string }): boolean {
  const objects = (rt.json as { objects?: unknown[] }).objects;
  return isDefaultDesignName(rt.name)
    && Array.isArray(objects) && objects.length === 0
    && !rt.dirty
    && (rt.history?.undo.length ?? 0) === 0
    && (rt.history?.redo.length ?? 0) === 0;
}

function nextOrdinal(tabs: DocumentTab[]): number {
  const used = new Set(tabs.map((t) => t.ordinal));
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

function isBgConfig(value: unknown): value is CanvasBgConfig {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<CanvasBgConfig>;
  return (v.type === 'solid' || v.type === 'transparent' || v.type === 'gradient' || v.type === 'image')
    && typeof v.color === 'string'
    && Array.isArray(v.gradientStops);
}

export function useDocumentTabs({
  enabled,
  controller,
  currentProjectId,
  currentProjectIdRef,
  setCurrentProjectId,
  saveCurrentProject,
  onLastTabClosed,
  onActiveProjectDiscarded,
}: UseDocumentTabsParams) {
  const { state, dispatch } = useEditor();
  const { saveProject } = useProjects();
  const [tabs, setTabs] = useState<DocumentTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const lastTabClosedRef = useRef(onLastTabClosed);
  lastTabClosedRef.current = onLastTabClosed;
  const discardedRef = useRef(onActiveProjectDiscarded);
  discardedRef.current = onActiveProjectDiscarded;
  /** Set once the tab session has been ended (last tab closed / back to Home): nothing may re-seed or re-persist it. */
  const sessionEndedRef = useRef(false);

  const runtimeRef = useRef(new Map<string, TabRuntime>());
  const backgroundsRef = useRef<Record<string, CanvasBgConfig>>({});
  const seededRef = useRef(false);
  const seedingRef = useRef<Promise<void> | null>(null);
  const busyRef = useRef(false);

  /* ── session seeding ───────────────────────────────────────────── */
  const seed = useCallback(async () => {
    if (seededRef.current || sessionEndedRef.current) return;
    if (seedingRef.current) return seedingRef.current;
    const run = (async () => {
      // A never-saved first design has no project yet: persist it so the tab has an id.
      if (!currentProjectIdRef.current) await saveCurrentProject();
      const activeProjectId = currentProjectIdRef.current;
      if (!activeProjectId || sessionEndedRef.current) return;

      // Every editor launch starts with exactly ONE tab: the design that was just
      // opened or created. The previously persisted tab list is never restored, so
      // tabs from an earlier (closed) session cannot come back as ghosts. Other
      // designs only join the bar when the user opens them (Open Projects…, .spx).
      // Only the per-design background configs are read back: gradients cannot be
      // rebuilt from the canvas JSON alone.
      let session = null;
      try { session = await getOpenTabsSession(); } catch { /* start fresh */ }

      for (const [id, cfg] of Object.entries(session?.backgrounds ?? {})) {
        if (isBgConfig(cfg)) backgroundsRef.current[id] = cfg;
      }
      const activeBg = backgroundsRef.current[activeProjectId];
      if (activeBg) dispatch({ type: 'SET_CANVAS_BG', payload: activeBg });

      const built: DocumentTab[] = [{
        id: activeProjectId,
        name: stateRef.current.projectName,
        ordinal: 1,
        dirty: false,
      }];

      seededRef.current = true;
      setTabs(built);
      setActiveId(activeProjectId);
    })().finally(() => { seedingRef.current = null; });
    seedingRef.current = run;
    return run;
  }, [currentProjectIdRef, dispatch, saveCurrentProject]);

  useEffect(() => {
    if (!enabled || seededRef.current || sessionEndedRef.current || !currentProjectId) return;
    void seed();
  }, [enabled, currentProjectId, seed]);

  /* ── keep the active tab's label + dirty marker live ───────────── */
  useEffect(() => {
    if (!seededRef.current || !activeId) return;
    setTabs((current) => {
      let changed = false;
      const next = current.map((tab) => {
        if (tab.id !== activeId) return tab;
        if (tab.name === state.projectName && tab.dirty === state.isDirty) return tab;
        changed = true;
        return { ...tab, name: state.projectName, dirty: state.isDirty };
      });
      return changed ? next : current;
    });
  }, [activeId, state.projectName, state.isDirty]);

  /* ── external project change (Projects panel load / new) ───────── */
  useEffect(() => {
    if (!seededRef.current || busyRef.current) return;
    if (!currentProjectId || !activeId || currentProjectId === activeId) return;
    runtimeRef.current.delete(activeId);
    setTabs((current) => {
      const replaced = current
        .filter((t) => t.id !== currentProjectId)
        .map((t) => (t.id === activeId
          ? { ...t, id: currentProjectId, name: stateRef.current.projectName, dirty: false }
          : t));
      return replaced.some((t) => t.id === currentProjectId)
        ? replaced
        : [...replaced, { id: currentProjectId, name: stateRef.current.projectName, ordinal: nextOrdinal(replaced), dirty: false }];
    });
    setActiveId(currentProjectId);
  }, [currentProjectId, activeId]);

  /* ── persist the open-tab session offline ──────────────────────── */
  useEffect(() => {
    if (!seededRef.current || !activeId || sessionEndedRef.current) return;
    const backgrounds: Record<string, CanvasBgConfig> = {};
    for (const tab of tabs) {
      const bg = tab.id === activeId
        ? state.canvasBg
        : (runtimeRef.current.get(tab.id)?.canvasBg ?? backgroundsRef.current[tab.id]);
      if (bg) backgrounds[tab.id] = bg;
    }
    backgroundsRef.current = backgrounds;
    void setOpenTabsSession({
      ids: tabs.map((t) => t.id),
      activeId,
      ordinals: Object.fromEntries(tabs.map((t) => [t.id, t.ordinal])),
      backgrounds,
    }).catch(() => { /* session is a convenience; projects themselves are saved separately */ });
  }, [tabs, activeId, state.canvasBg]);

  /** Write the open-tab list immediately (closing a tab must not wait for the next render). */
  const writeSessionNow = useCallback((list: DocumentTab[], active: string | null) => {
    if (sessionEndedRef.current || !active || list.length === 0) return;
    void setOpenTabsSession({
      ids: list.map((t) => t.id),
      activeId: active,
      ordinals: Object.fromEntries(list.map((t) => [t.id, t.ordinal])),
      backgrounds: backgroundsRef.current,
    }).catch(() => { /* session is a convenience; projects themselves are saved separately */ });
  }, []);

  /**
   * End the tab session (last tab closed, or File ▸ Back to Home): forget the open-tab
   * list in storage and block any later re-seed/persist. Saved projects are untouched.
   */
  const endSession = useCallback(async () => {
    sessionEndedRef.current = true;
    runtimeRef.current.clear();
    try {
      await clearOpenTabsSession({ keepBackgrounds: true });
    } catch { /* the seed ignores a stale list anyway */ }
  }, []);

  /* ── helpers ───────────────────────────────────────────────────── */
  /** Snapshot the live canvas (flushing pending history) and persist it if it changed. */
  const captureActive = useCallback(async (): Promise<TabRuntime | null> => {
    const ctrl = controllerRef.current;
    if (!ctrl.getCanvas()) return null;
    const before = ctrl.captureHistory().undo.length;
    ctrl.pushUndoNow();
    const history = ctrl.captureHistory();
    const latest = stateRef.current;
    let dirty = latest.isDirty || history.undo.length !== before;
    if (dirty) {
      try {
        await saveCurrentProject();
        dirty = false;
      } catch {
        // Keep the edits in memory so nothing is lost; the dirty marker stays on.
      }
    }
    return {
      json: ctrl.getJSON(),
      history,
      canvasBg: latest.canvasBg,
      guides: latest.guides,
      width: latest.canvasSize.width,
      height: latest.canvasSize.height,
      dirty,
      name: latest.projectName,
    };
  }, [saveCurrentProject]);

  const loadStoredRuntime = useCallback(async (id: string): Promise<TabRuntime | null> => {
    const project = await loadProjectById(id);
    if (!project) return null;
    const background = (project.canvasJSON as { background?: unknown }).background;
    const base = stateRef.current.canvasBg;
    const canvasBg = backgroundsRef.current[id]
      ?? (readBackgroundImageMeta(project.canvasJSON)
        ? (resolveCanvasBackground(base, project.canvasJSON) ?? base)
        : null)
      ?? (typeof background === 'string' && background
        ? { ...base, type: 'solid' as const, color: background }
        : { ...base, type: 'solid' as const, color: '#ffffff' });
    return {
      json: project.canvasJSON,
      history: null,
      canvasBg,
      guides: { h: [], v: [] },
      width: project.canvasWidth,
      height: project.canvasHeight,
      dirty: false,
      name: project.name,
    };
  }, []);

  /** Replace the live canvas + editor state with one document's runtime. */
  const applyDocument = useCallback(async (id: string, doc: TabRuntime) => {
    const ctrl = controllerRef.current;
    if (stateRef.current.activeTool === 'pen') ctrl.cancelPenTool();
    if (ctrl.isVectorEditActive) {
      ctrl.deactivateVectorEdit();
      ctrl.setSelectedVectorAnchorIdx(null);
    }
    dispatch({ type: 'DISMISS_OVERLAYS' });
    await ctrl.loadFromJSON(doc.json);
    if (doc.history) ctrl.restoreHistory(doc.history);
    ctrl.setCanvasSize(doc.width, doc.height);
    currentProjectIdRef.current = id;
    setCurrentProjectId(id);
    dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: doc.width, height: doc.height } });
    dispatch({ type: 'SET_PROJECT_NAME', payload: doc.name });
    dispatch({ type: 'SET_CANVAS_BG', payload: doc.canvasBg });
    dispatch({ type: 'SET_GUIDES', payload: doc.guides });
    dispatch({ type: 'SET_SELECTED', payload: [] });
    dispatch({ type: 'SET_DIRTY', payload: doc.dirty });
    setActiveId(id);
  }, [currentProjectIdRef, dispatch, setCurrentProjectId]);

  const withBusy = useCallback(async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  /* ── actions ───────────────────────────────────────────────────── */
  const switchTo = useCallback((id: string) => withBusy(async () => {
    await seed();
    const from = activeIdRef.current;
    if (!from || id === from) return;
    const captured = await captureActive();
    if (!captured) return;
    runtimeRef.current.set(from, captured);

    const target = runtimeRef.current.get(id) ?? await loadStoredRuntime(id);
    if (!target) {
      // The project was deleted elsewhere: drop its tab and stay put.
      setTabs((current) => current.filter((t) => t.id !== id));
      runtimeRef.current.delete(id);
      return;
    }
    runtimeRef.current.delete(id);
    await applyDocument(id, target);
  }), [applyDocument, captureActive, loadStoredRuntime, seed, withBusy]);

  const newTab = useCallback(() => withBusy(async () => {
    await seed();
    const from = activeIdRef.current;
    if (!from || tabsRef.current.length >= MAX_DOCUMENT_TABS) return;
    const captured = await captureActive();
    if (!captured) return;
    runtimeRef.current.set(from, captured);

    const latest = stateRef.current;
    // A "+" tab is a standalone design: it starts from the app's default canvas size,
    // not from whatever size the design that was open happens to have.
    const defaults = loadAppSettings();
    const project = await createBlankProject(defaults.defaultWidth, defaults.defaultHeight);
    const ordinal = nextOrdinal(tabsRef.current);
    setTabs((current) => [...current, { id: project.id, name: project.name, ordinal, dirty: false }]);
    await applyDocument(project.id, {
      json: project.canvasJSON,
      history: null,
      canvasBg: { ...latest.canvasBg, type: 'solid', color: '#ffffff' },
      guides: { h: [], v: [] },
      width: project.canvasWidth,
      height: project.canvasHeight,
      dirty: false,
      name: project.name,
    });
  }), [applyDocument, captureActive, seed, withBusy]);

  /**
   * Open an already-persisted project (e.g. an imported .spx) in its own tab.
   * At the tab limit it takes over the active tab; that design stays in Recents.
   * Resolves false if another tab action is still running.
   */
  const openDocument = useCallback(async (id: string, canvasBg: CanvasBgConfig | null): Promise<boolean> => {
    let opened = false;
    await withBusy(async () => {
      await seed();
      const from = activeIdRef.current;
      if (!from) return;
      const captured = await captureActive();
      if (!captured) return;
      const full = tabsRef.current.length >= MAX_DOCUMENT_TABS;
      if (full && captured.dirty) throw new Error('Save the open design first, then import again.');
      const target = await loadStoredRuntime(id);
      if (!target) return;
      if (canvasBg) target.canvasBg = canvasBg;

      await applyDocument(id, target);
      runtimeRef.current.set(from, captured);
      if (full) runtimeRef.current.delete(from);
      const entry = { id, name: target.name, ordinal: nextOrdinal(tabsRef.current), dirty: false };
      setTabs((current) => (full
        ? current.map((t) => (t.id === from ? entry : t))
        : [...current, entry]));
      await setActiveProjectId(id);
      opened = true;
    });
    return opened;
  }, [applyDocument, captureActive, loadStoredRuntime, seed, withBusy]);

  /**
   * Project Browser ▸ "Open in New Tab". A design that is already open just
   * gets focus (never a duplicate tab); anything else goes through openDocument.
   */
  const openOrSwitch = useCallback(async (id: string, canvasBg: CanvasBgConfig | null): Promise<boolean> => {
    if (tabsRef.current.some((t) => t.id === id)) {
      if (id !== activeIdRef.current) await switchTo(id);
      return true;
    }
    return openDocument(id, canvasBg);
  }, [openDocument, switchTo]);

  /**
   * Project Browser ▸ "Replace Current". The stored project takes over the
   * ACTIVE tab; the design it replaces is saved first and stays in Recents
   * (an untouched blank one is discarded, like closing its tab would).
   * Resolves false when nothing changed (busy, missing, already open elsewhere).
   */
  const replaceActive = useCallback(async (id: string, canvasBg: CanvasBgConfig | null): Promise<boolean> => {
    let replaced = false;
    await withBusy(async () => {
      await seed();
      const from = activeIdRef.current;
      if (!from || id === from) return;
      if (tabsRef.current.some((t) => t.id === id)) return; // already has its own tab
      const captured = await captureActive();
      if (!captured) return;
      if (captured.dirty) throw new Error('Save the open design first, then try again.');
      const target = await loadStoredRuntime(id);
      if (!target) return;
      if (canvasBg) target.canvasBg = canvasBg;

      await applyDocument(id, target);
      runtimeRef.current.delete(from);
      delete backgroundsRef.current[from];
      if (isPristineRuntime(captured)) await deleteProjectById(from).catch(() => undefined);
      setTabs((current) => current.map((t) => (
        t.id === from ? { ...t, id, name: target.name, dirty: false } : t
      )));
      await setActiveProjectId(id);
      replaced = true;
    });
    return replaced;
  }, [applyDocument, captureActive, loadStoredRuntime, seed, withBusy]);

  /** Canvas background config remembered for an open tab (gradients are not recoverable from stored JSON). */
  const getCanvasBg = useCallback((id: string): CanvasBgConfig | null => (
    runtimeRef.current.get(id)?.canvasBg ?? backgroundsRef.current[id] ?? null
  ), []);

  const closeTab = useCallback((id: string) => withBusy(async () => {
    await seed();
    const list = tabsRef.current;
    const index = list.findIndex((t) => t.id === id);
    if (index < 0) return;
    const closing = list[index];
    const wasActive = id === activeIdRef.current;

    // A pristine, never-renamed, empty design is discarded instead of cluttering Recents.
    const isPristine = isPristineRuntime;

    if (wasActive) {
      const captured = await captureActive();
      if (!captured) return;
      if (list.length === 1) {
        // Last document closed: end the session so these tabs can never come back.
        const hasHome = Boolean(lastTabClosedRef.current);
        if (isPristine(captured)) {
          await deleteProjectById(id).catch(() => undefined);
          // The discarded design must not be re-saved (and resurrected) while leaving.
          discardedRef.current?.();
        }
        runtimeRef.current.clear();
        backgroundsRef.current = {};
        setTabs([]);
        seededRef.current = false;
        setActiveId(null);
        if (hasHome) {
          sessionEndedRef.current = true;
          await clearOpenTabsSession().catch(() => undefined);
        } else {
          void setOpenTabsSession({ ids: [], activeId: null, ordinals: {}, backgrounds: {} }).catch(() => undefined);
        }
        lastTabClosedRef.current?.();
        return;
      }
      const neighbour = list[index + 1] ?? list[index - 1];
      const target = runtimeRef.current.get(neighbour.id) ?? await loadStoredRuntime(neighbour.id);
      if (!target) {
        setTabs((current) => current.filter((t) => t.id !== neighbour.id));
        return;
      }
      runtimeRef.current.delete(neighbour.id);
      setTabs((current) => current.filter((t) => t.id !== id));
      writeSessionNow(list.filter((t) => t.id !== id), neighbour.id);
      if (isPristine(captured)) await deleteProjectById(id).catch(() => undefined);
      await applyDocument(neighbour.id, target);
      return;
    }

    // Inactive tab: flush any edits that failed to persist earlier, then drop it.
    const rt = runtimeRef.current.get(id);
    if (rt?.dirty) {
      try {
        const stored = await loadProjectById(id);
        await saveProject(id, rt.name, rt.json, stored?.thumbnail ?? '', rt.width, rt.height);
        // saveProject marks it as the active project; restore the real one.
        if (activeIdRef.current) await setActiveProjectId(activeIdRef.current);
      } catch { /* the in-memory copy is all that remains; closing is still what was asked */ }
    } else if (rt ? isPristine(rt) : isDefaultDesignName(closing.name)) {
      if (rt) await deleteProjectById(id).catch(() => undefined);
    }
    runtimeRef.current.delete(id);
    setTabs((current) => current.filter((t) => t.id !== id));
    writeSessionNow(list.filter((t) => t.id !== id), activeIdRef.current);
  }), [applyDocument, captureActive, loadStoredRuntime, saveProject, seed, withBusy, writeSessionNow]);

  /** Tabs to render. Before the session is seeded the single open design still shows as "Design N". */
  const visibleTabs = useMemo<DocumentTab[]>(() => {
    if (tabs.length > 0) return tabs;
    return [{ id: currentProjectId ?? '__pending__', name: state.projectName, ordinal: 1, dirty: state.isDirty }];
  }, [tabs, currentProjectId, state.projectName, state.isDirty]);

  return {
    tabs: visibleTabs,
    activeId: activeId ?? visibleTabs[0].id,
    busy,
    canAddTab: visibleTabs.length < MAX_DOCUMENT_TABS,
    switchTo,
    newTab,
    closeTab,
    openDocument,
    openOrSwitch,
    replaceActive,
    getCanvasBg,
    endSession,
    enabled,
  };
}
