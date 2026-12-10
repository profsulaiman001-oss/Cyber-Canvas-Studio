import { useCallback, useRef, useState } from 'react';
import { useIncomingFiles } from '@/hooks/useIncomingFiles';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/toaster';
import DesignEditor from '@/pages/DesignEditor';
import HomeScreen, { type HomeTab, type OpenProjectOptions } from '@/pages/HomeScreen';
import { EditorProvider, useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { setActiveProjectId, type Project } from '@/hooks/useProjects';
import { loadAppSettings } from '@/lib/appSettings';

type View = 'home' | 'editor';

/**
 * Top-level navigation: the app opens on the tabbed Home screen. Opening or
 * creating a project mounts DesignEditor (which restores the active project
 * from storage exactly as it always has); "← Home" saves and unmounts it.
 */
function AppShell() {
  const { state, dispatch } = useEditor();
  const [view, setView] = useState<View>('home');
  const [homeTab, setHomeTab] = useState<HomeTab>('home');
  const stateRef = useRef(state);
  stateRef.current = state;
  const sessionDefaultsApplied = useRef(false);

  const openProject = useCallback((
    project: Project,
    { isNew }: OpenProjectOptions,
    bgOverride?: Partial<CanvasBgConfig> | null,
  ) => {
    // Seed the editor store *before* the editor mounts so the canvas is created
    // at the right size and no state leaks over from the previously open design.
    const current = stateRef.current;
    const background = (project.canvasJSON as { background?: unknown }).background;

    dispatch({ type: 'DISMISS_OVERLAYS' });
    dispatch({ type: 'SET_SELECTED', payload: [] });
    dispatch({ type: 'SET_UNDO_REDO', payload: { canUndo: false, canRedo: false } });
    dispatch({ type: 'SET_GUIDES', payload: { h: [], v: [] } });
    dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: project.canvasWidth, height: project.canvasHeight } });
    dispatch({ type: 'SET_PROJECT_NAME', payload: project.name });
    dispatch({ type: 'SET_DIRTY', payload: false });
    dispatch({
      type: 'SET_CANVAS_BG',
      payload: bgOverride
        ? { ...current.canvasBg, ...bgOverride }
        : typeof background === 'string' && background
          ? { ...current.canvasBg, type: 'solid', color: background }
          : { ...current.canvasBg, type: 'solid', color: '#ffffff' },
    });

    // Grid / snap defaults from Settings: for every new design, and once per
    // session for existing ones (so a mid-session toggle is never overridden).
    if (isNew || !sessionDefaultsApplied.current) {
      sessionDefaultsApplied.current = true;
      const prefs = loadAppSettings();
      if (current.gridEnabled !== prefs.gridEnabled) dispatch({ type: 'TOGGLE_GRID' });
      if (current.snapToGrid !== prefs.snapToGrid) dispatch({ type: 'TOGGLE_SNAP' });
      if (current.gridSize !== prefs.gridSize) dispatch({ type: 'SET_GRID_SIZE', payload: prefs.gridSize });
    }

    // DesignEditor restores this project from storage when it mounts.
    return setActiveProjectId(project.id).finally(() => setView('editor'));
  }, [dispatch]);

  const exitToHome = useCallback(() => {
    setHomeTab('home');
    setView('home');
  }, []);

  // "Open with Spiexel": .spx projects and shared photos.
  const onOpenerChange = useIncomingFiles(view, openProject);

  return (
    <>
      {view === 'home' ? (
        <HomeScreen tab={homeTab} onTabChange={setHomeTab} onOpenProject={openProject} />
      ) : (
        <DesignEditor onExitToHome={exitToHome} onOpenerChange={onOpenerChange} />
      )}
      <Toaster />
    </>
  );
}

function App() {
  return (
    <EditorProvider>
      <TooltipProvider>
        <AppShell />
      </TooltipProvider>
    </EditorProvider>
  );
}

export default App;
