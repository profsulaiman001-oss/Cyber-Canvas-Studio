import { TrueScaleHost } from '@/components/truescale/TrueScale';
import { CutoutPanel } from '@/components/editor/CutoutPanel';
import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { useFabricCanvas, type PaintedBackground } from '@/hooks/useFabricCanvas';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import { getActiveProjectId, loadProjectById, duplicateProject, useProjects } from '@/hooks/useProjects';
import { captureArtboardThumbnail } from '@/lib/thumbnails';
import { AUTO_SAVE_DELAYS, loadAppSettings } from '@/lib/appSettings';
import { isModalPanel, useEditor } from '@/store/editorStore';
import { loadStoredFonts } from '@/components/editor/FontUploader';
import CanvasWorkspace from '@/components/editor/Canvas';
import TopBar from '@/components/editor/TopBar';
import BottomToolbar from '@/components/editor/BottomToolbar';
import { FreehandBrushControls } from '@/components/editor/FreehandBrushControls';
import LayersPanel from '@/components/editor/LayersPanel';
import PropertiesPanel from '@/components/editor/PropertiesPanel';
import AddElementSheet from '@/components/editor/AddElementSheet';
import QrCodeStudio from '@/components/editor/QrCodeStudio';
import MockupFrameControls from '@/components/editor/MockupFrameControls';
import ExportDialog from '@/components/editor/ExportDialog';
import CanvasSizeDialog from '@/components/editor/CanvasSizeDialog';
import ProjectManager from '@/components/editor/ProjectManager';
import MobileEditorDrawer from '@/components/editor/MobileEditorDrawer';
import ProjectBrowserModal from '@/components/editor/ProjectBrowserModal';
import AlignmentPanel from '@/components/editor/AlignmentPanel';
import CanvasBgDialog, { type BackgroundEyedropperContext } from '@/components/editor/CanvasBgDialog';
import ColorStudioPanel, { type ColorStudioEyedropperContext } from '@/components/editor/ColorStudioPanel';
import TextPanel from '@/components/editor/TextPanel';
import ShapeModifiersPanel from '@/components/editor/ShapeModifiersPanel';
import NudgePanel from '@/components/editor/NudgePanel';
import { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import AdjustPanel from '@/components/editor/AdjustPanel';
import FiltersPanel from '@/components/editor/FiltersPanel';
import ZoomPanel from '@/components/editor/ZoomPanel';
import TransformPanel from '@/components/editor/TransformPanel';
import PerspectivePanel from '@/components/editor/PerspectivePanel';
import PerspectiveErrorBoundary from '@/components/editor/PerspectiveErrorBoundary';
import { usePerspectiveTool } from '@/hooks/usePerspectiveTool';
import ColorEraserPanel from '@/components/editor/ColorEraserPanel';
import { useRetouchTool } from '@/hooks/useRetouchTool';
import RetouchPanel from '@/components/editor/RetouchPanel';
import { useFillTool, type FillKind } from '@/hooks/useFillTool';
import FillPanel from '@/components/editor/FillPanel';
import { useColorEraserTool } from '@/hooks/useColorEraserTool';
import BlurPanel from '@/components/editor/BlurPanel';
import { useBlurTool } from '@/hooks/useBlurTool';
import BackgroundRemoverPanel from '@/components/editor/BackgroundRemoverPanel';
import { useBackgroundRemoverTool } from '@/hooks/useBackgroundRemoverTool';
import StrokePanel from '@/components/editor/StrokePanel';
import ShadowsPanel from '@/components/editor/ShadowsPanel';
import ThreeDPanel from '@/components/editor/ThreeDPanel';
import GridSettingsSheet from '@/components/editor/GridSettingsSheet';
import OpacityQuickStrip from '@/components/editor/OpacityQuickStrip';
import TexturePanel from '@/components/editor/TexturePanel';
import TypographyPanel from '@/components/editor/TypographyPanel';
import VectorsPanel from '@/components/editor/VectorsPanel';
import VectorNodePanel from '@/components/editor/VectorNodePanel';
import VectorStyleControls from '@/components/editor/VectorStyleControls';
import { isEditableVectorPath } from '@/lib/vectorTarget';
import CropModal from '@/components/editor/CropModal';
import BrushPanel from '@/components/editor/BrushPanel';
import KeyboardShortcutsDialog from '@/components/editor/KeyboardShortcutsDialog';
import QuickGuidesDialog from '@/components/editor/QuickGuidesDialog';
import WhatsNewDialog from '@/components/editor/WhatsNewDialog';
import AboutSpiexelDialog from '@/components/editor/AboutSpiexelDialog';
import { resetWorkspaceLayout } from '@/lib/workspaceReset';
import ContextMenu, { type ContextMenuActions } from '@/components/editor/ContextMenu';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useDocumentTabs } from '@/hooks/useDocumentTabs';
import { useSpxProject } from '@/hooks/useSpxProject';
import SendToPhoneDialog from '@/components/handoff/SendToPhoneDialog';
import { canReceiveFromPc, closeHandoffSheet, openReceiveFromPc, openSendToPc } from '@/lib/handoff';
import { usePageManager } from '@/hooks/usePageManager';
import { PageManagerContext } from '@/components/pages/PageManagerContext';
import PageStrip from '@/components/pages/PageStrip';
import RemoteBridge from '@/components/link/RemoteBridge';
import { sendLinkMessage } from '@/lib/spiexelLink';
import { remoteInput } from '@/lib/spiexelLink';
import TimelinePanel from '@/components/animation/TimelinePanel';
import EffectsPanel from '@/components/editor/EffectsPanel';
import AnimationPanel from '@/components/editor/AnimationPanel';
import AnimationErrorBoundary from '@/components/animation/AnimationErrorBoundary';
import { AnimationContext } from '@/components/animation/AnimationContext';
import { useAnimationPlayer } from '@/hooks/useAnimationPlayer';
import type { DesignOpener } from '@/hooks/useIncomingFiles';
import { spxFileAccept } from '@/utils/spxPlatform';
import DocumentTabBar from '@/components/layout/DocumentTabBar';
import { useViewportMetrics } from '@/hooks/useViewportMetrics';
import { useOverlayAnchor } from '@/hooks/useOverlayAnchor';
import WorkspaceLayout from '@/components/layout/WorkspaceLayout';
import DesktopDropOverlay from '@/components/layout/DesktopDropOverlay';
import { useDesktopFileDrop } from '@/hooks/useDesktopFileDrop';
import DesktopMenuBar from '@/components/layout/DesktopMenuBar';
import DesktopSecondaryToolbar from '@/components/layout/DesktopSecondaryToolbar';
import DesktopToolPalette from '@/components/layout/DesktopToolPalette';
import DesktopRightDock, { type DockTabId } from '@/components/layout/DesktopRightDock';
import { DockContext, isDockablePanel } from '@/components/layout/DockContext';
import { useContextMenu } from '@/hooks/useContextMenu';
import { Slider } from '@/components/ui/slider';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { ChevronDown, SquareRoundCorner } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Switch } from '@/components/ui/switch';
import {
  getCornerRadiusForTarget,
  uniformCornerRadii,
  updateCornerRadiusForTarget,
  type CornerRadiusTarget,
} from '@/lib/radiusUtils';
import type { CornerRadiusValues } from '@/types/canvas';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/* Pixel multiplier used when rasterising any non-image canvas object for crop */
const RASTER_MULT = 2;

function getRectCornerRadii(obj: import('fabric').FabricObject): CornerRadiusValues {
  const rect = obj as import('fabric').FabricObject & {
    cornerRadii?: CornerRadiusValues;
    rx?: number;
  };
  if (rect.cornerRadii) {
    const value = (radius: number) => Math.max(0, Number.isFinite(radius) ? radius : 0);
    return {
      topLeft: value(rect.cornerRadii.topLeft),
      topRight: value(rect.cornerRadii.topRight),
      bottomLeft: value(rect.cornerRadii.bottomLeft),
      bottomRight: value(rect.cornerRadii.bottomRight),
    };
  }
  const scaleX = Number.isFinite(obj.scaleX) && obj.scaleX !== 0 ? Math.abs(obj.scaleX!) : 1;
  const radius = Math.max(0, Number(rect.rx) || 0) * scaleX;
  return uniformCornerRadii(radius);
}

interface DesignEditorProps {
  /**
   * Called after the current project has been saved when the user taps
   * "← Home". When omitted the editor behaves exactly as a standalone editor
   * (no Home button, no hardware-back handling).
   */
  onExitToHome?: (tab?: 'recents') => void;
  /** Receives a function that opens a design once the editor is ready (null on unmount). */
  onOpenerChange?: (opener: DesignOpener | null) => void;
}

export default function DesignEditor({ onExitToHome, onOpenerChange }: DesignEditorProps = {}) {
  const canvasRef    = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  // Layout only: which chrome (mobile vs desktop studio) is drawn around the
  // canvas. Nothing below this depends on it except which panels count as modal.
  const isDesktop = useIsDesktop();
  const viewport = useViewportMetrics();
  // Mobile landscape (phone rotated): never true on the desktop layout.
  const mobileLandscape = !isDesktop && viewport.isLandscape;
  const overlayAnchorRef = useOverlayAnchor(`${viewport.width}x${viewport.height}x${viewport.visualHeight}x${mobileLandscape ? 'l' : 'p'}`);

  // Publish the mobile-landscape state so index.css can lay out sheets / trays
  // around the right-side tool column. The attribute exists only on the mobile
  // layout, so every rule keyed on it is inert on desktop.
  useEffect(() => {
    const root = document.documentElement;
    if (mobileLandscape) root.setAttribute('data-mobile-landscape', 'true');
    else root.removeAttribute('data-mobile-landscape');
    return () => root.removeAttribute('data-mobile-landscape');
  }, [mobileLandscape]);
  const [dockHost, setDockHost] = useState<HTMLElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  // Window → Show Tool Rail: hides the whole left rail for extra canvas width (desktop only).
  const [toolRailOpen, setToolRailOpen] = useState(true);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [sampledColor, setSampledColor] = useState<string | null>(null);
  const [sampledColorCommitted, setSampledColorCommitted] = useState<string | null>(null);
  const eyedropperTargetRef = useRef<ReturnType<typeof useFabricCanvas>['selectedObject']>(null);
  const eyedropperPanelRef = useRef<'colorStudio' | 'canvasBg'>('colorStudio');
  const eyedropperGradientContextRef = useRef<ColorStudioEyedropperContext>({
    mode: 'solid',
    selectedStop: 0,
  });
  const backgroundEyedropperContextRef = useRef<BackgroundEyedropperContext>({
    mode: 'solid',
    selectedStop: 0,
  });
  const lastEyedropperColorRef = useRef<string | null>(null);
  const eyedropperWasActiveRef = useRef(false);
  const { saveProject: persistProject } = useProjects();
  const currentProjectIdRef = useRef<string | null>(null);
  const editorStateRef = useRef(state);
  const controllerRef = useRef<ReturnType<typeof useFabricCanvas> | null>(null);
  /** Page thumbnails refresh when the open page's canvas changes. */
  const scheduleThumbnailRef = useRef<() => void>(() => undefined);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeAttemptedRef = useRef(false);
  /** True once the saved project is back on the canvas (or there was none). */
  const [resumed, setResumed] = useState(false);
  const pendingProjectActionRef = useRef<(() => Promise<void>) | null>(null);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  /** Desktop split-pane Project Browser (File ▸ Open Projects… / Ctrl+O). Never touches `activePanel` or the dock. */
  const [projectBrowserOpen, setProjectBrowserOpen] = useState(false);
  const [exitBusy, setExitBusy] = useState(false);

  currentProjectIdRef.current = currentProjectId;
  editorStateRef.current = state;

  const [vpX, setVpX] = useState(0);
  const [vpY, setVpY] = useState(0);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickGuidesOpen, setQuickGuidesOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const handleGridSettingsOpenChange = useCallback((open: boolean) => {
    if (open && state.activePanel !== 'grid') {
      dispatch({ type: 'TOGGLE_PANEL', payload: 'grid' });
    } else if (!open && state.activePanel === 'grid') {
      dispatch({ type: 'CLOSE_PANEL' });
    }
  }, [dispatch, state.activePanel]);

  const importImagesRef = useRef<HTMLInputElement>(null);
  const fillWithImageRef = useRef<HTMLInputElement>(null);
  const handleImportImages = useCallback(() => { importImagesRef.current?.click(); }, []);
  const [radiusTarget, setRadiusTarget] = useState<CornerRadiusTarget>('all');

  /* ── Unified crop modal state ── */
  type CropMode = 'image' | 'fill' | 'raster';
  const [cropOpen,    setCropOpen]    = useState(false);
  const [cropMode,    setCropMode]    = useState<CropMode>('image');
  // fill mode
  const [pendingFillFile, setPendingFillFile] = useState<File | null>(null);
  // Desktop docked crop: the layer being cropped, the dock node the CROP panel
  // is portalled into, and the dock panel to bring back when the session ends.
  const [cropTarget, setCropTarget] = useState<import('fabric').FabricObject | null>(null);
  const [cropHost, setCropHost] = useState<HTMLElement | null>(null);
  const prevDockPanelRef = useRef<DockTabId | null>(null);
  const pendingFillTargetRef = useRef<import('fabric').FabricObject | null>(null);
  // raster mode
  const [rasterDataUrl, setRasterDataUrl] = useState('');
  const [rasterSrcW,    setRasterSrcW]    = useState(1);
  const [rasterSrcH,    setRasterSrcH]    = useState(1);
  const rasterObjRef     = useRef<import('fabric').FabricObject | null>(null);
  // Keep the original object's visual center and source-to-design scale so a
  // cropped raster replacement remains aligned for shapes, paths, groups, and
  // text.
  const rasterDesignLeft = useRef(0);
  const rasterDesignTop  = useRef(0);
  const rasterScaleX     = useRef(1 / RASTER_MULT);
  const rasterScaleY     = useRef(1 / RASTER_MULT);

  // On the desktop layout the dockable panels live in the right dock and never
  // block the canvas, so they must not count as modal (that would cancel the pen
  // tool / vector editing and hide the tool panels).
  const activePanelIsDocked = isDesktop && isDockablePanel(state.activePanel);
  const blockingModalOpen =
    cropOpen
    || exitDialogOpen
    || shortcutsOpen
    || quickGuidesOpen
    || whatsNewOpen
    || aboutOpen
    || (isDesktop && projectBrowserOpen)
    || (isModalPanel(state.activePanel) && !activePanelIsDocked);

  const openCropModal = useCallback((mode: CropMode) => {
    const dockedSession = isDesktop && mode !== 'fill';
    prevDockPanelRef.current = dockedSession ? state.activePanel : null;
    dispatch({ type: 'DISMISS_OVERLAYS' });
    setCropTarget(dockedSession ? rasterObjRef.current : null);
    if (dockedSession) setDockOpen(true);
    setCropMode(mode);
    setCropOpen(true);
  }, [dispatch, isDesktop, state.activePanel]);

  const openShortcutsDialog = useCallback(() => {
    dispatch({ type: 'DISMISS_OVERLAYS' });
    setShortcutsOpen(true);
  }, [dispatch]);

  const openQuickGuidesDialog = useCallback(() => {
    dispatch({ type: 'DISMISS_OVERLAYS' });
    setQuickGuidesOpen(true);
  }, [dispatch]);

  const openWhatsNewDialog = useCallback(() => {
    dispatch({ type: 'DISMISS_OVERLAYS' });
    setWhatsNewOpen(true);
  }, [dispatch]);

  const openAboutDialog = useCallback(() => {
    dispatch({ type: 'DISMISS_OVERLAYS' });
    setAboutOpen(true);
  }, [dispatch]);

  // Desktop chrome only: dock width/visibility, tool rail and page strip. Projects, pages and layers are untouched.
  const handleResetWorkspace = useCallback(() => {
    resetWorkspaceLayout();
    setDockOpen(true);
    setToolRailOpen(true);
  }, []);

  const handleSelectionChange = useCallback(
    (ids: string[]) => { dispatch({ type: 'SET_SELECTED', payload: ids }); },
    [dispatch]
  );

  // Animation timeline: any non-keyframe edit shows the layer's resting pose so the edit is visible.
  const animationNoteEditRef = useRef<() => void>(() => {});

  const handleCanvasChanged = useCallback(() => {
    dispatch({ type: 'SET_DIRTY', payload: true });
    animationNoteEditRef.current();
    scheduleThumbnailRef.current();
    // Settings → Auto-Save Interval. "Instant" is a short debounce (waits for a
    // pause); 30s / 2m write at most once per interval even during continuous
    // editing; "Off" leaves saving to the Save button and the Home exit prompt.
    const mode = loadAppSettings().autoSave;
    const delay = AUTO_SAVE_DELAYS[mode];
    if (delay === null) {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
      return;
    }
    if (mode === 'instant' || !autoSaveTimerRef.current) {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    } else {
      return; // an interval save is already pending
    }
    const projectId = currentProjectIdRef.current;
    if (!projectId) return;
    autoSaveTimerRef.current = setTimeout(async () => {
      autoSaveTimerRef.current = null;
      const activeController = controllerRef.current;
      const latestState = editorStateRef.current;
      if (!activeController || (projectId !== null && currentProjectIdRef.current !== projectId)) return;
      const canvas = activeController.getCanvas();
      if (!canvas) return;
      try {
        const thumbnail = captureArtboardThumbnail(canvas, latestState.canvasSize.width, latestState.canvasSize.height);
        const project = await persistProject(
          projectId,
          latestState.projectName,
          activeController.getJSON(),
          thumbnail,
          latestState.canvasSize.width,
          latestState.canvasSize.height,
        );
        if (currentProjectIdRef.current === projectId || projectId === null) {
          currentProjectIdRef.current = project.id;
          setCurrentProjectId(project.id);
          dispatch({ type: 'SET_DIRTY', payload: false });
        }
      } catch {
        // Manual Save remains available if a browser storage write fails.
      }
    }, delay);
  }, [dispatch, persistProject]);

  const handleUndoRedoChange = useCallback(
    (canUndo: boolean, canRedo: boolean) => {
      dispatch({ type: 'SET_UNDO_REDO', payload: { canUndo, canRedo } });
    },
    [dispatch]
  );

  // Undo / Redo can bring an artboard image back or take it away; keep the
  // editor's background config (and the Canvas Background panel) in step.
  const handleBackgroundRestored = useCallback(
    (painted: PaintedBackground) => {
      const current = editorStateRef.current.canvasBg;
      if (painted.backgroundImage) {
        const next = resolveCanvasBackground(current, painted);
        if (!next) return;
        if (current.type === 'image' && current.imageId === next.imageId && current.imageFit === next.imageFit) return;
        dispatch({ type: 'SET_CANVAS_BG', payload: next });
      } else if (current.type === 'image') {
        const next = resolveCanvasBackground(current, painted)
          ?? { ...current, type: 'gradient' as const, gradientType: 'angular' as const };
        dispatch({ type: 'SET_CANVAS_BG', payload: next });
      }
    },
    [dispatch]
  );

  const rawController = useFabricCanvas(canvasRef, containerRef, {
    width: state.canvasSize.width,
    height: state.canvasSize.height,
    onSelectionChange: handleSelectionChange,
    onCanvasChanged:   handleCanvasChanged,
    onUndoRedoChange:  handleUndoRedoChange,
    onBackgroundRestored: handleBackgroundRestored,
  });

  /* ── Multi-page / carousel support ──
     Pages live in usePageManager. Its getJSON / loadFromJSON wrap the canvas
     ones, so auto-save, Recents, desktop tabs and .spx import/export all carry
     every page without knowing about them (a one-page design is unchanged). */
  const resetToolsForPages = useCallback(() => {
    const active = controllerRef.current;
    if (active) {
      if (editorStateRef.current.activeTool === 'pen') active.cancelPenTool();
      if (active.isBrushActive) active.deactivateBrush();
      if (active.isVectorEditActive) {
        active.deactivateVectorEdit();
        active.setSelectedVectorAnchorIdx(null);
      }
    }
    dispatch({ type: 'DISMISS_OVERLAYS' });
  }, [dispatch]);
  const pageManager = usePageManager({
    controller: rawController,
    resetTools: resetToolsForPages,
    onStructureChanged: handleCanvasChanged,
  });
  scheduleThumbnailRef.current = pageManager.scheduleThumbnail;
  // Live motion preview: temporary render-time offsets only, never saved layer data.
  const animationApi = useAnimationPlayer({
    getCanvas: rawController.getCanvas,
    designSize: state.canvasSize,
    pageDuration: pageManager.api.pageDuration,
    setPageDuration: pageManager.api.setPageDuration,
    activePageIndex: state.activePageIndex,
    busy: pageManager.api.busy,
  });
  animationNoteEditRef.current = animationApi.noteDocumentEdit;
  const controller: typeof rawController = {
    ...rawController,
    getJSON: pageManager.getJSON,
    loadFromJSON: pageManager.loadFromJSON,
  };
  controllerRef.current = controller;
  const {
    position: contextMenu,
    onContextMenu: handleCanvasContextMenu,
    onLongPress: handleCanvasLongPress,
    close: closeContextMenu,
    menuRef,
  } = useContextMenu(controller);

  const saveCurrentProject = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const activeController = controllerRef.current ?? controller;
    const canvas = activeController.getCanvas();
    if (!canvas) return;
    const latestState = editorStateRef.current;
    const project = await persistProject(
      currentProjectIdRef.current,
      latestState.projectName,
      activeController.getJSON(),
      captureArtboardThumbnail(canvas, latestState.canvasSize.width, latestState.canvasSize.height),
      latestState.canvasSize.width,
      latestState.canvasSize.height,
    );
    currentProjectIdRef.current = project.id;
    setCurrentProjectId(project.id);
    dispatch({ type: 'SET_DIRTY', payload: false });
  }, [controller, dispatch, persistProject]);

  const createNewProject = useCallback(async () => {
    if (!window.confirm('Create a new project? Any unsaved changes will be replaced.')) return;
    const activeController = controllerRef.current ?? controller;
    const canvas = activeController.getCanvas();
    if (!canvas) return;
    const latestState = editorStateRef.current;
    await activeController.loadFromJSON({ version: '7.3.1', objects: [], background: '#ffffff' });
    canvas.renderAll();
    const project = await persistProject(
      null,
      'Untitled Design',
      activeController.getJSON(),
      captureArtboardThumbnail(canvas, latestState.canvasSize.width, latestState.canvasSize.height),
      latestState.canvasSize.width,
      latestState.canvasSize.height,
    );
    currentProjectIdRef.current = project.id;
    setCurrentProjectId(project.id);
    dispatch({ type: 'SET_PROJECT_NAME', payload: 'Untitled Design' });
    dispatch({ type: 'SET_DIRTY', payload: false });
    dispatch({ type: 'CLOSE_PANEL' });
  }, [controller, dispatch, persistProject]);

  const discardUnsavedChanges = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const activeController = controllerRef.current ?? controller;
    const projectId = currentProjectIdRef.current;
    if (projectId) {
      const savedProject = await loadProjectById(projectId);
      if (savedProject) {
        await activeController.loadFromJSON(savedProject.canvasJSON);
        activeController.setCanvasSize(savedProject.canvasWidth, savedProject.canvasHeight);
        dispatch({ type: 'SET_PROJECT_NAME', payload: savedProject.name });
        dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: savedProject.canvasWidth, height: savedProject.canvasHeight } });
      }
    } else {
      await activeController.loadFromJSON({ version: '7.3.1', objects: [], background: '#ffffff' });
    }
    dispatch({ type: 'SET_DIRTY', payload: false });
  }, [controller, dispatch]);

  // The browser is desktop-only: it must not linger if the window shrinks to the mobile layout.
  useEffect(() => {
    if (!isDesktop) setProjectBrowserOpen(false);
  }, [isDesktop]);

  const requestProjectManager = useCallback(() => {
    if (isDesktop) {
      // Desktop: the split-pane browser opens over the workspace. Opening a project
      // there goes into its own tab (the open design is saved, never discarded), so
      // there is no unsaved-changes prompt and no dock panel is involved.
      setProjectBrowserOpen((open) => !open);
      return;
    }
    // Phones: the drawer only acts on this design, so no unsaved-changes prompt.
    dispatch({ type: 'TOGGLE_PANEL', payload: 'project' });
  }, [dispatch, isDesktop]);

  const requestProjectNavigation = useCallback((action: () => Promise<void>) => {
    if (state.isDirty) {
      pendingProjectActionRef.current = action;
      dispatch({ type: 'DISMISS_OVERLAYS' });
      setExitDialogOpen(true);
      return;
    }
    void action();
  }, [dispatch, state.isDirty]);

  const handleExitChoice = useCallback(async (save: boolean) => {
    if (exitBusy) return;
    setExitBusy(true);
    try {
      if (save) {
        await saveCurrentProject();
      } else {
        await discardUnsavedChanges();
      }
      const pendingAction = pendingProjectActionRef.current;
      pendingProjectActionRef.current = null;
      setExitDialogOpen(false);
      if (pendingAction) {
        await pendingAction();
      } else {
        dispatch({ type: 'TOGGLE_PANEL', payload: 'project' });
      }
    } catch {
      toast({
        title: save ? 'Save failed' : 'Exit failed',
        description: save ? 'Your project could not be saved.' : 'The project could not be restored.',
        variant: 'destructive',
      });
    } finally {
      setExitBusy(false);
    }
  }, [discardUnsavedChanges, dispatch, exitBusy, saveCurrentProject, toast]);

  /* ── ← Home: sync the current project, then leave the editor ── */
  const exitingHomeRef = useRef(false);
  /** Filled in once useDocumentTabs exists (it needs handleExitToHome, so it is declared below). */
  const endTabSessionRef = useRef<(() => Promise<void>) | null>(null);
  const handleExitToHome = useCallback(async (tab?: 'recents') => {
    if (!onExitToHome || exitingHomeRef.current) return;
    exitingHomeRef.current = true;
    try {
      dispatch({ type: 'DISMISS_OVERLAYS' });
      const activeController = controllerRef.current ?? controller;
      const canvas = activeController.getCanvas();
      if (canvas) {
        // Leaving an in-progress text edit commits it; treat that as a change.
        const activeObject = canvas.getActiveObject() as (import('fabric').FabricObject & { isEditing?: boolean }) | undefined;
        const wasEditingText = activeObject?.isEditing === true;
        if (activeObject) {
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        }
        const latest = editorStateRef.current;
        const projectId = currentProjectIdRef.current;
        const saved = projectId ? await loadProjectById(projectId) : null;
        const needsSave = projectId
          ? wasEditingText
            || latest.isDirty
            || !saved
            || saved.name !== latest.projectName
            || saved.canvasWidth !== latest.canvasSize.width
            || saved.canvasHeight !== latest.canvasSize.height
          : canvas.getObjects().length > 0;
        if (needsSave) await saveCurrentProject();
      }
      // Desktop tabs: forget the open-tab list so these tabs never resurrect. Saved projects stay.
      await endTabSessionRef.current?.();
      onExitToHome(tab);
    } catch {
      exitingHomeRef.current = false;
      toast({
        title: 'Couldn’t save your design',
        description: 'Staying in the editor so nothing is lost. Try Save from the project menu.',
        variant: 'destructive',
      });
    }
  }, [controller, dispatch, onExitToHome, saveCurrentProject, toast]);

  /* ── Desktop-only multi-canvas document tabs ── */
  const documentTabs = useDocumentTabs({
    enabled: isDesktop,
    controller,
    currentProjectId,
    currentProjectIdRef,
    setCurrentProjectId,
    saveCurrentProject,
    onLastTabClosed: onExitToHome ? () => { void handleExitToHome(); } : undefined,
    onActiveProjectDiscarded: () => {
      currentProjectIdRef.current = null;
      setCurrentProjectId(null);
    },
  });
  endTabSessionRef.current = isDesktop ? documentTabs.endSession : null;

  // On desktop "New Project" opens a fresh tab instead of replacing the open design.
  const handleNewProject = useCallback(() => {
    if (isDesktop) return documentTabs.newTab();
    return createNewProject();
  }, [createNewProject, documentTabs.newTab, isDesktop]);

  /* ── Portable .spx projects ── */
  const importSpxRef = useRef<HTMLInputElement>(null);
  const { serializeCanvas, exportSpx, exportStoredSpx, importSpx, openPreparedDesign, reportImportError } = useSpxProject({
    controller,
    isDesktop,
    currentProjectIdRef,
    setCurrentProjectId,
    saveCurrentProject,
    cancelAutoSave: () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    },
    resetTools: () => {
      const active = controllerRef.current ?? controller;
      if (state.activeTool === 'pen') active.cancelPenTool();
      if (active.isBrushActive) active.deactivateBrush();
      if (active.isVectorEditActive) {
        active.deactivateVectorEdit();
        active.setSelectedVectorAnchorIdx(null);
      }
      dispatch({ type: 'DISMISS_OVERLAYS' });
    },
    openInTab: documentTabs.openDocument,
  });

  const [handoffDialog, setHandoffDialog] = useState<'send' | 'receive' | null>(null);

  const handleImportSpx = useCallback(() => {
    // Electron: native dialog starting in Documents/Spiexel. Elsewhere: <input type="file">.
    if (window.spiexelDesktop) {
      window.spiexelDesktop.openProject()
        .then((file) => (file ? importSpx(file.data) : undefined))
        .catch(reportImportError);
      return;
    }
    importSpxRef.current?.click();
  }, [importSpx, reportImportError]);

  /* ── Desktop Project Browser: thin adapters over the existing tab + .spx handlers ── */
  const flushActiveProject = useCallback(async () => {
    if (currentProjectIdRef.current && editorStateRef.current.isDirty) await saveCurrentProject();
  }, [saveCurrentProject]);

  const browserOpenInNewTab = useCallback(async (project: { id: string }) => {
    const opened = await documentTabs.openOrSwitch(project.id, documentTabs.getCanvasBg(project.id));
    if (!opened) {
      toast({
        title: 'Couldn’t open project',
        description: 'The editor is busy or the project no longer exists. Please try again.',
        variant: 'destructive',
      });
    }
    return opened;
  }, [documentTabs.openOrSwitch, documentTabs.getCanvasBg, toast]);

  const browserReplaceCurrent = useCallback(async (project: { id: string; name: string }) => {
    const replaced = await documentTabs.replaceActive(project.id, documentTabs.getCanvasBg(project.id));
    if (replaced) {
      toast({ title: 'Project loaded', description: `“${project.name}” replaced the current design, which stays saved in Recents.` });
    } else {
      toast({
        title: 'Couldn’t replace the current design',
        description: 'The editor is busy, or that project is already open in another tab.',
        variant: 'destructive',
      });
    }
    return replaced;
  }, [documentTabs.replaceActive, documentTabs.getCanvasBg, toast]);

  const browserExportSpx = useCallback(async (project: Parameters<typeof exportStoredSpx>[0]) => {
    if (project.id === currentProjectIdRef.current) {
      await exportSpx(); // live canvas, so unsaved edits are included
      return;
    }
    await exportStoredSpx(project, documentTabs.getCanvasBg(project.id));
  }, [documentTabs.getCanvasBg, exportSpx, exportStoredSpx]);

  /* ── Desktop-only: drag OS files (images, SVG, fonts, .spx) onto the window ── */
  const dropBlockedRef = useRef(false);
  dropBlockedRef.current = blockingModalOpen || documentTabs.busy;
  const { intent: dropIntent } = useDesktopFileDrop({
    enabled: isDesktop,
    controller,
    canvasSize: state.canvasSize,
    importSpx,
    isBlocked: () => dropBlockedRef.current,
  });

  // Android hardware back: close the open surface first, then return Home.
  const backStateRef = useRef({ cropOpen, shortcutsOpen, exitDialogOpen, activePanel: state.activePanel });
  backStateRef.current = { cropOpen, shortcutsOpen, exitDialogOpen, activePanel: state.activePanel };
  const exitToHomeRef = useRef(handleExitToHome);
  exitToHomeRef.current = handleExitToHome;
  useEffect(() => {
    if (!onExitToHome || !Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;
    CapacitorApp.addListener('backButton', () => {
      if (closeHandoffSheet()) return;
      const current = backStateRef.current;
      if (current.exitDialogOpen || current.cropOpen) return;
      if (current.shortcutsOpen) { setShortcutsOpen(false); return; }
      if (current.activePanel) { dispatch({ type: 'CLOSE_PANEL' }); return; }
      void exitToHomeRef.current();
    }).then((h) => {
      if (disposed) void h.remove(); else handle = h;
    }).catch(() => { /* hardware back unavailable */ });
    return () => { disposed = true; if (handle) void handle.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onExitToHome]);

  useEffect(() => {
    if (resumeAttemptedRef.current) return;
    resumeAttemptedRef.current = true;
    let cancelled = false;
    (async () => {
      const projectId = await getActiveProjectId();
      if (!projectId || cancelled) return;
      const project = await loadProjectById(projectId);
      if (!project || cancelled) return;
      await controller.loadFromJSON(project.canvasJSON);
      if (cancelled) return;
      controller.setCanvasSize(project.canvasWidth, project.canvasHeight);
      setCurrentProjectId(project.id);
      dispatch({ type: 'SET_PROJECT_NAME', payload: project.name });
      dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: project.canvasWidth, height: project.canvasHeight } });
      dispatch({ type: 'SET_DIRTY', payload: false });
    })().catch(() => {
      // A missing or corrupt saved project must not block a fresh editor.
    }).finally(() => setResumed(true));
    return () => {
      cancelled = true;
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  /* ── Files opened from the OS while the editor is on screen ── */
  const openIncomingRef = useRef<DesignOpener>(async () => false);
  openIncomingRef.current = (design) => {
    closeCrop();
    setShortcutsOpen(false);
    setExitDialogOpen(false);
    return openPreparedDesign(design);
  };
  useEffect(() => {
    if (!resumed || !onOpenerChange) return;
    onOpenerChange((design) => openIncomingRef.current(design));
    return () => onOpenerChange(null);
  }, [resumed, onOpenerChange]);

  /* ── Directional Nudge ── */
  const handleNudgeElement = useCallback((direction: 'up' | 'down' | 'left' | 'right', amount: number) => {
    const activeObject  = controller.selectedObject;
    const fabricCanvas  = controller.getCanvas();
    if (!activeObject || !fabricCanvas) return;
    switch (direction) {
      case 'up':    activeObject.set('top',  (activeObject.top  || 0) - amount); break;
      case 'down':  activeObject.set('top',  (activeObject.top  || 0) + amount); break;
      case 'left':  activeObject.set('left', (activeObject.left || 0) - amount); break;
      case 'right': activeObject.set('left', (activeObject.left || 0) + amount); break;
    }
    activeObject.setCoords();
    fabricCanvas.renderAll();
    controller.pushUndoNow();
  }, [controller]);

  useEffect(() => { loadStoredFonts((action) => dispatch(action)); }, [dispatch]);

  useEffect(() => {
    controller.setGridOptions(state.gridEnabled, state.snapToGrid, state.gridSize);
  }, [state.gridEnabled, state.snapToGrid, state.gridSize, controller.setGridOptions]);

  useEffect(() => {
    const c = controller.getCanvas();
    if (!c) return;
    const onRender = () => {
      const vp = c.viewportTransform;
      if (vp) { setVpX(vp[4]); setVpY(vp[5]); }
    };
    c.on('after:render', onRender);
    return () => { c.off('after:render', onRender); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controller.setCanvasBackground(state.canvasBg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.canvasBg]);

  useEffect(() => {
    if (state.activeTool === 'brush') {
      controller.activateBrush(state.brushPreset, state.brushColor, state.brushSize, state.brushOpacity, state.neonIntensity, {
        feather: state.brushFeather,
        flow: state.brushFlow,
        spacing: state.brushSpacing,
        smoothing: state.brushSmoothing,
        tip: state.brushTip,
        angle: state.brushAngle,
        roundness: state.brushRoundness,
        blend: state.brushBlend,
        sizeJitter: state.brushSizeJitter,
        angleJitter: state.brushAngleJitter,
        scatter: state.brushScatter,
        followStroke: state.brushFollowStroke,
        symmetry: state.brushSymmetry,
      });
    } else if (controller.isBrushActive) {
      controller.deactivateBrush();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeTool, state.brushPreset, state.brushColor, state.brushSize, state.brushOpacity, state.neonIntensity, state.brushFeather, state.brushFlow, state.brushSpacing, state.brushSmoothing, state.brushTip, state.brushAngle, state.brushRoundness, state.brushBlend, state.brushSizeJitter, state.brushAngleJitter, state.brushScatter, state.brushFollowStroke, state.brushSymmetry]);

  useEffect(() => {
    controller.setPanMode(state.activeTool === 'pan');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeTool]);

  useEffect(() => {
    controller.setSelectionMode(state.selectionMode);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectionMode]);

  const previousActiveToolRef = useRef(state.activeTool);
  useEffect(() => {
    const previousTool = previousActiveToolRef.current;
    if (blockingModalOpen && previousTool === 'pen' && state.activeTool !== 'pen') {
      controller.cancelPenTool();
    }
    previousActiveToolRef.current = state.activeTool;
  }, [blockingModalOpen, controller, state.activeTool]);

  useEffect(() => {
    if (!blockingModalOpen || !controller.isVectorEditActive) return;
    controller.deactivateVectorEdit();
    controller.setSelectedVectorAnchorIdx(null);
  }, [blockingModalOpen, controller]);

  const penActive    = state.activeTool === 'pen';
  const brushActive  = state.activeTool === 'brush';
  const panActive    = state.activeTool === 'pan';
  const hasSelection = state.selectedObjectIds.length > 0;
  // Perspective cage lifecycle: lives here so it survives mobile <-> desktop layout swaps.
  const perspectiveTool = usePerspectiveTool(controller, blockingModalOpen);
  // Color Eraser / Replacer session: editor-level so it survives mobile <-> desktop layout swaps.
  const colorEraserTool = useColorEraserTool(controller, blockingModalOpen);
  const retouchTool = useRetouchTool(controller, blockingModalOpen);
  const fillTool = useFillTool(controller, blockingModalOpen, retouchTool.rasterize);
  // Blur (brush + focus / lens blur) session: editor-level so it survives mobile <-> desktop layout swaps.
  const blurTool = useBlurTool(controller, blockingModalOpen);
  const backgroundRemoverTool = useBackgroundRemoverTool(controller, blockingModalOpen);
  const selectedType = controller.selectedObject?.type || '';
  const selectedIsText = ['i-text', 'text', 'textbox'].includes(selectedType);
  const selectedIsMockup = controller.selectedObject?.type === 'group'
    && !!(controller.selectedObject as unknown as { _mockup?: unknown })._mockup;

  // Freehand / Arc live inside the pen session: leaving it discards the stroke,
  // and finishing a path returns the toolbar to Select.
  useEffect(() => {
    if (controller.drawTool && state.activeTool !== 'pen') controller.cancelPenTool();
  }, [controller, controller.drawTool, state.activeTool]);
  const seenDrawCommitRef = useRef(controller.drawCommitCount);
  useEffect(() => {
    if (seenDrawCommitRef.current === controller.drawCommitCount) return;
    seenDrawCommitRef.current = controller.drawCommitCount;
    dispatch({ type: 'SET_TOOL', payload: 'select' });
  }, [controller.drawCommitCount, dispatch]);

  const handlePenCancel = useCallback(() => {
    controller.cancelPenTool();
    dispatch({ type: 'SET_TOOL', payload: 'select' });
  }, [controller, dispatch]);

  const handleBrushDone = useCallback(() => {
    controller.deactivateBrush();
    dispatch({ type: 'SET_TOOL', payload: 'select' });
  }, [controller, dispatch]);

  const handleBrushColorChange = useCallback((color: string) => {
    dispatch({ type: 'SET_BRUSH_COLOR', payload: color });
  }, [dispatch]);

  const vectorEditActive = controller.isVectorEditActive;
  // While the Vector Node Editor is open the Fabric selection is discarded, so
  // style handlers (Style & Fill opacity, inline Fill / Stroke) target the path
  // being edited instead.
  const vectorEditObject = vectorEditActive ? controller.getVectorEditObject() : null;
  const styleTarget = controller.selectedObject ?? vectorEditObject;

  const handleVectorEditStart = useCallback(() => {
    const obj = controller.selectedObject ?? controller.getCanvas()?.getActiveObject() ?? null;
    if (!obj || obj.type !== 'path') return;
    controller.activateVectorEdit(obj as import('fabric').FabricObject);
  }, [controller]);

  const handleVectorEditEnd = useCallback(() => {
    controller.deactivateVectorEdit();
    controller.setSelectedVectorAnchorIdx(null);
  }, [controller]);

  const handleReactivatePen = useCallback(() => {
    controller.deactivateVectorEdit();
    controller.setSelectedVectorAnchorIdx(null);
    controller.activatePenTool();
    dispatch({ type: 'SET_TOOL', payload: 'pen' });
  }, [controller, dispatch]);

  const handleGuideMove = useCallback((axis: 'h' | 'v', idx: number, newPos: number) => {
    const g = state.guides;
    dispatch({ type: 'SET_GUIDES', payload: { ...g, [axis]: g[axis].map((p: number, i: number) => i === idx ? newPos : p) } });
  }, [state.guides, dispatch]);

  const handleGridPositionMove = useCallback((
    axis: 'h' | 'v',
    _idx: number,
    _newPos: number,
    positions: number[],
  ) => {
    dispatch({ type: 'SET_GRID_POSITIONS', payload: { axis, positions } });
    dispatch({ type: 'SET_DIRTY', payload: true });
  }, [dispatch]);

  /* ── Eyedropper ── */
  const applyEyedropperColor = useCallback((color: string) => {
    if (eyedropperPanelRef.current === 'canvasBg') {
      const backgroundContext = backgroundEyedropperContextRef.current;
      const currentBackground = editorStateRef.current.canvasBg;
      const nextBackground = backgroundContext.mode === 'solid'
        ? { ...currentBackground, type: 'solid' as const, color }
        : {
            ...currentBackground,
            type: 'gradient' as const,
            gradientType: backgroundContext.mode,
            gradientStops: currentBackground.gradientStops.map((stop, index) => (
              index === backgroundContext.selectedStop ? { ...stop, color } : { ...stop }
            )),
          };
      lastEyedropperColorRef.current = color;
      setSampledColor(color);
      dispatch({ type: 'SET_CANVAS_BG', payload: nextBackground });
      controller.setCanvasBackground(nextBackground);
      return;
    }

    const obj = eyedropperTargetRef.current ?? controller.selectedObject;
    const gradientContext = eyedropperGradientContextRef.current;
    lastEyedropperColorRef.current = color;
    setSampledColor(color);
    if (!obj) return;

    const fill = (obj as typeof obj & { fill?: unknown }).fill;
    const strokeWidth = Number((obj as typeof obj & { strokeWidth?: number }).strokeWidth ?? 0);
    const strokeOnly = obj.type === 'line'
      || (strokeWidth > 0 && (!fill || fill === 'transparent'));
    if (strokeOnly) {
      obj.set('stroke', color);
    } else if (gradientContext.mode !== 'solid') {
      const gradientConfig = (obj as typeof obj & {
        _gradientConfig?: {
          type?: 'linear' | 'radial' | 'angular';
          stops?: { offset: number; color: string }[];
          radialRadius?: number | null;
          angleDeg?: number;
          origin?: { x: number; y: number };
        };
      })._gradientConfig;
      const existingStops = gradientConfig?.stops
        ?? (fill && typeof fill === 'object' && 'colorStops' in fill
          ? (fill as { colorStops?: { offset: number; color: string }[] }).colorStops
          : undefined);
      if (existingStops && existingStops.length >= 2) {
        const stops = existingStops.map((stop, index) => (
          index === gradientContext.selectedStop ? { ...stop, color } : { ...stop }
        ));
        controller.applyGradientFill(
          obj,
          gradientContext.mode,
          stops,
          gradientConfig?.radialRadius ?? undefined,
          gradientConfig?.angleDeg ?? 0,
          gradientConfig?.origin ?? { x: 0.5, y: 0.5 },
          false,
        );
      }
    } else {
      obj.set('fill', color);
      // A sampled pixel is a solid replacement for an existing gradient.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (obj as any)._gradientConfig;
    }
    controller.getCanvas()?.requestRenderAll();
  }, [controller]);

  useEffect(() => {
    if (eyedropperWasActiveRef.current && !controller.eyedropperActive) {
      const panel = eyedropperPanelRef.current;
      dispatch({ type: 'TOGGLE_PANEL', payload: panel });
      const color = lastEyedropperColorRef.current;
      if (color) {
        setSampledColorCommitted(color);
        controller.commitChange();
        toast({
          title: `Color applied: ${color.toUpperCase()}`,
          description: 'Sampled from the canvas',
        });
      }
      eyedropperPanelRef.current = 'colorStudio';
    }
    eyedropperWasActiveRef.current = controller.eyedropperActive;
  }, [controller, dispatch, toast]);

  const handleEyedropper = useCallback(async (
    context: ColorStudioEyedropperContext | BackgroundEyedropperContext,
    panel: 'colorStudio' | 'canvasBg',
  ) => {
    eyedropperPanelRef.current = panel;
    if (panel === 'canvasBg') {
      backgroundEyedropperContextRef.current = context as BackgroundEyedropperContext;
      eyedropperTargetRef.current = null;
    } else {
      eyedropperGradientContextRef.current = context as ColorStudioEyedropperContext;
      eyedropperTargetRef.current = controller.selectedObject
        ?? controller.getCanvas()?.getActiveObject()
        ?? null;
    }
    lastEyedropperColorRef.current = null;
    setSampledColor(null);
    setSampledColorCommitted(null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // The OS picker needs a PC mouse, so phone-driven picks use the canvas sampler.
    if (Date.now() - remoteInput.at > 3000 && 'EyeDropper' in window && typeof (window as any).EyeDropper === 'function') {
      dispatch({ type: 'CLOSE_PANEL' });
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const eyeDropper = new (window as any).EyeDropper();
        const result: { sRGBHex: string } = await eyeDropper.open();
        applyEyedropperColor(result.sRGBHex);
        setSampledColorCommitted(result.sRGBHex);
        controller.commitChange();
      } catch {
        // Browser picker cancellation is intentionally silent.
      } finally {
        dispatch({ type: 'TOGGLE_PANEL', payload: panel });
        eyedropperPanelRef.current = 'colorStudio';
      }
      return;
    }

    if (controller.eyedropperActive) {
      controller.deactivateEyedropper();
      return;
    }

    dispatch({ type: 'CLOSE_PANEL' });
    controller.activateEyedropper(applyEyedropperColor);
  }, [applyEyedropperColor, controller, dispatch]);

  const handleColorStudioEyedropper = useCallback((context: ColorStudioEyedropperContext) => {
    void handleEyedropper(context, 'colorStudio');
  }, [handleEyedropper]);

  const handleBackgroundEyedropper = useCallback((context: BackgroundEyedropperContext) => {
    void handleEyedropper(context, 'canvasBg');
  }, [handleEyedropper]);

  const handleVectorsPenStart = useCallback(() => {
    controller.activatePenTool();
    dispatch({ type: 'SET_TOOL', payload: 'pen' });
  }, [controller, dispatch]);

  const handleQuickExport = useCallback(() => {
    const dataUrl = controller.exportCanvas('png', 1, 1);
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${state.projectName || 'untitled'}_design.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [controller, state.projectName]);

  const handleKeyboardEyedropper = useCallback(() => {
    void handleEyedropper({ mode: 'solid', selectedStop: 0 }, 'colorStudio');
  }, [handleEyedropper]);

  const toggleGridStudio = useCallback(() => {
    dispatch({ type: 'TOGGLE_PANEL', payload: 'grid' });
  }, [dispatch]);

  const setActiveTool = useCallback((tool: import('@/store/editorStore').ActiveTool) => {
    dispatch({ type: 'SET_TOOL', payload: tool });
  }, [dispatch]);

  /* ── Desktop studio layout helpers ── */
  const dockDefaultsAppliedRef = useRef(false);
  useEffect(() => {
    if (!isDesktop || dockDefaultsAppliedRef.current) return;
    dockDefaultsAppliedRef.current = true;
    const current = editorStateRef.current;
    // First time the desktop layout appears: open the Layers dock tab and turn
    // the rulers on. Both are ordinary store toggles the user can change.
    if (current.activePanel === null && current.activeTool !== 'brush') dispatch({ type: 'TOGGLE_PANEL', payload: 'layers' });
    if (!current.showRulers) dispatch({ type: 'TOGGLE_RULERS' });
  }, [isDesktop, dispatch]);

  // The dock shows one inspector at a time. Starting the Brush closes the open
  // panel (so Brush is not stacked under Layers etc.); opening a panel while
  // painting leaves the Brush, as the mobile bottom toolbar does.
  const dockBrushRef = useRef({ brush: false, panel: state.activePanel });
  useEffect(() => {
    const previous = dockBrushRef.current;
    const brush = isDesktop && brushActive;
    dockBrushRef.current = { brush, panel: state.activePanel };
    if (!brush) return;
    if (!previous.brush) {
      setDockOpen(true);
      if (state.activePanel !== null) dispatch({ type: 'CLOSE_PANEL' });
    } else if (state.activePanel !== null && state.activePanel !== previous.panel) {
      handleBrushDone();
    }
  }, [isDesktop, brushActive, state.activePanel, dispatch, handleBrushDone]);

  // Selecting a mockup frame reveals a collapsed dock so its controls are visible.
  useEffect(() => {
    if (isDesktop && selectedIsMockup) setDockOpen(true);
  }, [isDesktop, selectedIsMockup]);

  // Opening any panel (from a tool, menu or shortcut) reveals a collapsed dock.
  useEffect(() => {
    // Dialog-style panels (export, projects, canvas size, grid) open over the
    // workspace and must not pop an empty dock open.
    if (isDesktop && state.activePanel !== null && (isDockablePanel(state.activePanel) || !isModalPanel(state.activePanel))) {
      setDockOpen(true);
    }
  }, [isDesktop, state.activePanel]);

  const openDockPanel = useCallback((panel: DockTabId) => {
    if (penActive) handlePenCancel();
    if (!dockOpen && state.activePanel === panel) {
      // Dock was collapsed with this panel already active: just reveal it.
      setDockOpen(true);
      return;
    }
    setDockOpen(true);
    if (panel === 'retouch' || panel === 'fill') dispatch({ type: 'SET_TOOL', payload: 'select' });
    if (panel === 'threeD') dispatch({ type: 'SET_TOOL', payload: '3d' });
    dispatch({ type: 'TOGGLE_PANEL', payload: panel });
  }, [dispatch, dockOpen, handlePenCancel, penActive, state.activePanel]);

  /* ── Vector Node Editor re-entry + advanced style sub-views ──
     `Edit Vector` (Vector Workshop) is derived from the selection, so closing
     the dock or any panel never loses the editable target. */
  const handleEditVector = useCallback(() => {
    const target = controller.getVectorEditObject()
      ?? controller.selectedObject
      ?? controller.getCanvas()?.getActiveObject()
      ?? null;
    if (!isEditableVectorPath(target)) return;
    if (penActive) handlePenCancel();
    if (brushActive) handleBrushDone();
    // Close the Vector Workshop so the Vector Node Editor leads the dock.
    dispatch({ type: 'CLOSE_PANEL' });
    setDockOpen(true);
    if (controller.getVectorEditObject() !== target) controller.activateVectorEdit(target);
  }, [brushActive, controller, dispatch, handleBrushDone, handlePenCancel, penActive]);

  // Where the user came from when an advanced Fill / Stroke sub-view is open. The
  // node-edit session stays alive underneath, so returning is always possible.
  const [vectorReturn, setVectorReturn] = useState<'stroke' | 'properties' | null>(null);

  const handleVectorAdvancedStyle = useCallback((panel: 'stroke' | 'properties') => {
    if (!controller.isVectorEditActive) return;
    setVectorReturn(panel);
    setDockOpen(true);
    if (state.activePanel !== panel) openDockPanel(panel);
  }, [controller, openDockPanel, state.activePanel]);

  const handleReturnToVectorEditor = useCallback(() => {
    setVectorReturn(null);
    dispatch({ type: 'CLOSE_PANEL' });
    setDockOpen(true);
  }, [dispatch]);

  // The return target only lives while its sub-view is open over a live edit session.
  useEffect(() => {
    if (vectorReturn && (!vectorEditActive || state.activePanel !== vectorReturn)) setVectorReturn(null);
  }, [vectorReturn, vectorEditActive, state.activePanel]);

  // Opens (never toggles shut) the Background Remover from the mobile Photo hub
  // or the desktop Image menu, leaving any canvas-owning tool first.
  const openBackgroundRemover = useCallback(() => {
    if (penActive) handlePenCancel();
    if (brushActive) handleBrushDone();
    if (vectorEditActive) handleVectorEditEnd();
    setDockOpen(true);
    dispatch({ type: 'SET_TOOL', payload: 'select' });
    if (state.activePanel !== 'backgroundRemover') {
      dispatch({ type: 'TOGGLE_PANEL', payload: 'backgroundRemover' });
    }
  }, [
    brushActive, dispatch, handleBrushDone, handlePenCancel, handleVectorEditEnd,
    penActive, state.activePanel, vectorEditActive,
  ]);

  const dockContextValue = useMemo(
    () => ({ docked: isDesktop && dockHost !== null, container: dockHost }),
    [isDesktop, dockHost],
  );

  /** G tool group: pick a tool, or (from the keyboard) cycle while it is open. */
  const selectFillTool = (kind?: FillKind) => {
    const open = state.activePanel === 'fill';
    const current = fillTool.settings.kind;
    const next = kind ?? (open ? (current === 'gradient' ? 'bucket' : 'gradient') : current);
    fillTool.update({ kind: next });
    if (penActive) handlePenCancel();
    dispatch({ type: 'SET_TOOL', payload: 'select' });
    if (isDesktop) setDockOpen(true);
    if (!open) dispatch({ type: 'TOGGLE_PANEL', payload: 'fill' });
  };

  // A save the user asked for on the PC is confirmed there and on the paired phone.
  const saveAndNotify = useCallback(async () => {
    const report = (ok: boolean) => {
      const message = ok ? 'Project saved' : 'Save failed';
      toast({ title: message, variant: ok ? undefined : 'destructive' });
      void sendLinkMessage('remote', 'ack', { ok, message, kind: 'save' });
    };
    try { await saveCurrentProject(); report(true); } catch { report(false); }
  }, [saveCurrentProject, toast]);

  useKeyboardShortcuts({
    onFillTool: () => selectFillTool(),
    controller,
    activeTool: state.activeTool,
    setTool: setActiveTool,
    toggleGrid: toggleGridStudio,
    onSave: saveAndNotify,
    onNewProject: handleNewProject,
    onOpenProject: requestProjectManager,
    onQuickExport: handleQuickExport,
    onEyedropper: handleKeyboardEyedropper,
    onShowHelp: openShortcutsDialog,
    onNudge: handleNudgeElement,
    desktopMenuShortcuts: isDesktop,
  });

  useEffect(() => {
    if (contextMenu) closeContextMenu();
  // The menu state intentionally stays out of this dependency list: opening
  // the menu must not immediately trigger the dismissal effect itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectedObjectIds, state.activePanel, state.activeTool, controller.zoom, vpX, vpY, closeContextMenu]);

  const exportSelection = useCallback(() => {
    const selected = controller.getCanvas()?.getActiveObject() as
      | (import('fabric').FabricObject & { toCanvasElement?: (options?: Record<string, unknown>) => HTMLCanvasElement; toSVG?: () => string })
      | undefined;
    if (!selected) return;
    const filenameBase = (state.projectName || 'untitled').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const exportCanvas = selected.toCanvasElement?.({ multiplier: 2 });
    if (!exportCanvas) return;
    const link = document.createElement('a');
    link.href = exportCanvas.toDataURL('image/png');
    link.download = `${filenameBase}_selection.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [controller, state.projectName]);

  const saveReusableComponent = useCallback(() => {
    const selected = controller.getCanvas()?.getActiveObject();
    if (!selected) return;
    try {
      const components = JSON.parse(localStorage.getItem('cyber_studio_components') || '[]') as object[];
      components.push({
        name: `${state.projectName || 'Untitled'} component`,
        object: (selected as import('fabric').FabricObject & { toObject: (propertiesToInclude?: string[]) => object }).toObject(),
        savedAt: Date.now(),
      });
      localStorage.setItem('cyber_studio_components', JSON.stringify(components.slice(-50)));
      toast({ title: 'Reusable component saved', description: 'The selected object is available in this browser.' });
    } catch {
      toast({ title: 'Component save failed', description: 'This selection could not be stored locally.', variant: 'destructive' });
    }
  }, [controller, state.projectName, toast]);

  const contextMenuActions: ContextMenuActions = {
    onPaste: () => controller.pasteSelected(24),
    onPasteInPlace: () => controller.pasteSelected(0),
    onSelectAll: controller.selectAll,
    onClearSelection: controller.clearSelection,
    onResetZoom: () => controller.setZoomLevel(100),
    onFitCanvas: controller.resetZoom,
    onToggleGrid: () => dispatch({ type: 'TOGGLE_GRID' }),
    onToggleGuides: () => dispatch({ type: 'TOGGLE_GUIDES' }),
    onToggleSnap: () => dispatch({ type: 'TOGGLE_SNAP' }),
    onToggleRulers: () => dispatch({ type: 'TOGGLE_RULERS' }),
    onBackground: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasBg' }),
    onToggleTransparency: () => {
      const nextBackground = state.canvasBg.type === 'transparent'
        ? { ...state.canvasBg, type: 'solid' as const, color: '#ffffff' }
        : { ...state.canvasBg, type: 'transparent' as const };
      dispatch({ type: 'SET_CANVAS_BG', payload: nextBackground });
      controller.setCanvasBackground(nextBackground);
    },
    // Desktop opens Canvas Size as a modal that leaves the right dock untouched; mobile keeps its panel flow.
    onCanvasDimensions: () => dispatch(isDesktop ? { type: 'OPEN_CANVAS_SIZE' } : { type: 'TOGGLE_PANEL', payload: 'canvasSize' }),
    onImportAsset: handleImportImages,
    onExportCanvas: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'export' }),
    onCut: () => { controller.copySelected(); controller.deleteSelected(); },
    onCopy: controller.copySelected,
    onCopyStyle: controller.copyStyle,
    onPasteStyle: controller.pasteStyle,
    onDuplicate: () => controller.duplicateSelected(15),
    onDelete: controller.deleteSelected,
    onCenterHorizontal: () => controller.alignObjects('centerH'),
    onCenterVertical: () => controller.alignObjects('centerV'),
    onCenterBoth: () => { controller.alignObjects('centerH'); controller.alignObjects('centerV'); },
    onAlignLeft: () => controller.alignObjects('left'),
    onAlignCenter: () => controller.alignObjects('centerH'),
    onAlignRight: () => controller.alignObjects('right'),
    onAlignTop: () => controller.alignObjects('top'),
    onAlignMiddle: () => controller.alignObjects('centerV'),
    onAlignBottom: () => controller.alignObjects('bottom'),
    onDistributeHorizontal: () => controller.distributeObjects('horizontal'),
    onDistributeVertical: () => controller.distributeObjects('vertical'),
    onBringForward: () => { const object = controller.getCanvas()?.getActiveObject(); if (object) controller.bringForward(object); },
    onSendBackward: () => { const object = controller.getCanvas()?.getActiveObject(); if (object) controller.sendBackward(object); },
    onBringToFront: () => { const object = controller.getCanvas()?.getActiveObject(); if (object) controller.bringToFront(object); },
    onSendToBack: () => { const object = controller.getCanvas()?.getActiveObject(); if (object) controller.sendToBack(object); },
    onGroup: controller.groupSelected,
    onUngroup: controller.ungroupSelected,
    onToggleLock: () => { const object = controller.getCanvas()?.getActiveObject(); if (object) controller.toggleLock(object); },
    onFlipHorizontal: controller.flipHorizontal,
    onFlipVertical: controller.flipVertical,
    onResetRotation: controller.resetRotation,
    onResetScale: controller.resetScale,
    onQuickColor: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'colorStudio' }),
    onToggleShadow: () => {
      const object = controller.getCanvas()?.getActiveObject();
      if (!object) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const currentShadow = (object as any)._innerShadow;
      controller.applyInnerShadow(object, currentShadow?.enabled
        ? { ...currentShadow, enabled: false }
        : { enabled: true, color: '#000000', blur: 12, offsetX: 4, offsetY: 4, opacity: 0.35 });
    },
    onMask: controller.applyMaskFromSelection,
    onUnmask: controller.releaseMask,
    onExportSelection: exportSelection,
    onSaveComponent: saveReusableComponent,
  };


  /* ── Quick-tray: fill opacity + corner radius ── */
  const [quickFillOpacity, setQuickFillOpacity] = useState(100);
  const [quickCornerRadius, setQuickCornerRadius] = useState(0);
  const [quickCornerRadiusMax, setQuickCornerRadiusMax] = useState(50);
  const radiusRestoreValueRef = useRef(8);

  useEffect(() => {
    const obj = styleTarget;
    if (!obj) { setQuickFillOpacity(100); setQuickCornerRadius(0); return; }
    setQuickFillOpacity(Math.round(controller.getFillOpacity(obj) * 100));
    if (obj.type === 'rect') {
      const currentRadius = getCornerRadiusForTarget(getRectCornerRadii(obj), radiusTarget);
      const radiusMax = Math.max(4, Math.min(
        Math.round(obj.getScaledWidth() / 2),
        Math.round(obj.getScaledHeight() / 2),
      ));
      setQuickCornerRadius(currentRadius);
      radiusRestoreValueRef.current = currentRadius || Math.min(8, radiusMax);
      // Recompute max from the object's *current* scaled dimensions so the
      // Slider always reflects the live geometry — important when the panel
      // is (re-)opened after the object has been resized.
      setQuickCornerRadiusMax(radiusMax);
    } else {
      setQuickCornerRadius(0);
    }
  // Include activePanel so re-opening the radius tray always re-syncs the
  // max from live object dimensions (fixes the stale-max / two-step bug).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleTarget, radiusTarget, state.activePanel]);

  const handleFillOpacityChange = useCallback((v: number) => {
    setQuickFillOpacity(v);
    const obj = controller.selectedObject
      ?? (controller.isVectorEditActive ? controller.getVectorEditObject() : null);
    if (!obj) return;
    const activeObjects = controller.getCanvas()?.getActiveObjects() ?? [];
    const selectionContainsImage = activeObjects.some((candidate) => {
      if (candidate.type === 'image') return true;
      const children = (candidate as import('fabric').FabricObject & {
        getObjects?: () => import('fabric').FabricObject[];
      }).getObjects?.() ?? [];
      return children.some((child) => child.type === 'image');
    }) || obj.type === 'image';

    // Shapes retain the editor's decoupled fill-opacity behavior so their
    // strokes are not unintentionally dimmed. Raster selections use Fabric's
    // object opacity directly and force their image caches dirty.
    if (selectionContainsImage) {
      controller.applyObjectOpacity(obj, v / 100);
    } else {
      controller.applyFillOpacity(obj, v / 100);
    }
  }, [controller]);

  const handleCornerRadiusChange = useCallback((v: number) => {
    const obj = controller.selectedObject;
    if (!obj || obj.type !== 'rect') return;
    const scaleX = Number.isFinite(obj.scaleX) && obj.scaleX !== 0 ? Math.abs(obj.scaleX!) : 1;
    const scaleY = Number.isFinite(obj.scaleY) && obj.scaleY !== 0 ? Math.abs(obj.scaleY!) : 1;
    // Recompute the true geometric max from the live object dimensions so that
    // even if the Slider's `max` prop was stale (and emitted a clamped value),
    // we detect the user is at 100% of the rail and apply the real maximum.
    // Formula: max screen-space radius = min(scaledW, scaledH) / 2
    const liveMax = Math.max(4, Math.min(
      Math.round(obj.getScaledWidth() / 2),
      Math.round(obj.getScaledHeight() / 2),
    ));
    // If the incoming v equals the slider's (potentially stale) max, treat it
    // as a request for full rounding and promote it to the live max.
    const resolvedV = Math.max(0, (quickCornerRadiusMax > 0 && v === quickCornerRadiusMax) ? liveMax : Math.min(v, liveMax));
    setQuickCornerRadius(resolvedV);
    if (resolvedV > 0) radiusRestoreValueRef.current = resolvedV;
    // Keep slider max in sync with live geometry for subsequent drags.
    if (liveMax !== quickCornerRadiusMax) setQuickCornerRadiusMax(liveMax);
    // Store radii in canvas-space pixels; the Fabric renderer converts these
    // values back to local radii without changing the other selected corners.
    const cornerRadii = updateCornerRadiusForTarget(getRectCornerRadii(obj), radiusTarget, resolvedV);
    const updates: Record<string, unknown> = { cornerRadii };
    if (radiusTarget === 'all') {
      const localW = (obj as import('fabric').FabricObject & { width?: number }).width ?? 0;
      const localH = (obj as import('fabric').FabricObject & { height?: number }).height ?? 0;
      updates.rx = Math.min(resolvedV / scaleX, localW / 2);
      updates.ry = Math.min(resolvedV / scaleY, localH / 2);
    }
    // Mark dirty explicitly so Fabric 6 re-draws rounded corners immediately
    // on the very first slider interaction (without dirty=true the cached
    // texture is reused and the change is invisible).
    obj.set(updates as Record<string, unknown>);
    obj.dirty = true;
    controller.getCanvas()?.requestRenderAll();
    controller.commitChange();
  }, [controller, quickCornerRadiusMax, radiusTarget]);

  // Shared by the mobile Radius tray switch and the desktop Style panel switch.
  const handleCornerRadiusToggle = useCallback((enabled: boolean) => {
    if (enabled) {
      handleCornerRadiusChange(radiusRestoreValueRef.current || Math.min(8, quickCornerRadiusMax));
    } else {
      if (quickCornerRadius > 0) radiusRestoreValueRef.current = quickCornerRadius;
      handleCornerRadiusChange(0);
    }
  }, [handleCornerRadiusChange, quickCornerRadius, quickCornerRadiusMax]);

  /* ── Image toolbar actions ── */
  const handleImportImageFiles = useCallback(async (files: FileList) => {
    for (const file of Array.from(files)) {
      await controller.addImageFromFile(file);
    }
  }, [controller]);

  const handleFillWithImage = useCallback(() => { fillWithImageRef.current?.click(); }, []);

  /* Fill-with-image: store target + file, open CropModal in fill mode */
  const handleFillImageFile = useCallback((file: File) => {
    const obj = controller.selectedObject;
    if (!obj) return;
    pendingFillTargetRef.current = obj;
    setPendingFillFile(file);
    openCropModal('fill');
  }, [controller, openCropModal]);

  /* ── Universal crop handler ── */
  const handleCropImage = useCallback(() => {
    const obj = controller.selectedObject;
    if (!obj) {
      toast({
        title: 'Select an object first',
        description: 'Choose an image, shape, vector, or text object to crop.',
      });
      return;
    }

    if (obj.type === 'image') {
      // Fabric-native crop via cropX/cropY
      const image = obj as import('fabric').FabricImage;
      const element = image.getElement?.() as HTMLImageElement | undefined;
      const sourceW = element?.naturalWidth || element?.width || obj.width || 1;
      const sourceH = element?.naturalHeight || element?.height || obj.height || 1;
      rasterObjRef.current = obj;
      rasterDesignLeft.current = obj.left ?? 0;
      rasterDesignTop.current = obj.top ?? 0;
      rasterScaleX.current = (obj.getScaledWidth() || sourceW) / sourceW;
      rasterScaleY.current = (obj.getScaledHeight() || sourceH) / sourceH;
      openCropModal('image');
      return;
    }

    // Any other object (vector, text, group…) → render the object itself.
    // Fabric's object renderer handles gradients, patterns, clip paths,
    // grouped children, text, pen paths, and custom shapes without bringing
    // the canvas background or viewport transform into the crop source.
    try {
      const renderObject = (obj as import('fabric').FabricObject & {
        toCanvasElement?: (options?: Record<string, unknown>) => HTMLCanvasElement;
      }).toCanvasElement;
      if (!renderObject) throw new Error('Object renderer unavailable');
      const offscreen = renderObject.call(obj, {
        multiplier: RASTER_MULT,
        enableRetinaScaling: false,
      });
      if (!offscreen?.width || !offscreen.height) throw new Error('Object renderer returned an empty canvas');

      rasterObjRef.current     = obj;
      rasterDesignLeft.current = obj.left ?? 0;
      rasterDesignTop.current  = obj.top ?? 0;
      rasterScaleX.current     = (obj.getScaledWidth() || offscreen.width / RASTER_MULT) / offscreen.width;
      rasterScaleY.current     = (obj.getScaledHeight() || offscreen.height / RASTER_MULT) / offscreen.height;
      setRasterDataUrl(offscreen.toDataURL('image/png'));
      setRasterSrcW(offscreen.width);
      setRasterSrcH(offscreen.height);
      openCropModal('raster');
    } catch {
      toast({ title: 'Cannot prepare selection', description: 'This object could not be rendered for cropping', variant: 'destructive' });
    }
  }, [controller, openCropModal, toast]);

  /* ── Crop apply callbacks ── */
  const handleApplyImage = useCallback((
    cropX: number, cropY: number, cropW: number, cropH: number, circular: boolean,
  ) => {
    const obj = controller.selectedObject;
    if (!obj) return;
    controller.cropImage(obj, cropX, cropY, cropW, cropH);
    if (circular) controller.applyCircularCrop(obj);
  }, [controller]);

  const handleApplyFill = useCallback((canvas: HTMLCanvasElement) => {
    const obj = pendingFillTargetRef.current;
    if (obj) controller.fillShapeWithImage(obj, canvas);
    setPendingFillFile(null);
    pendingFillTargetRef.current = null;
  }, [controller]);

  const handleApplyRaster = useCallback(async (
    canvas: HTMLCanvasElement,
    circular: boolean,
    cropX = 0,
    cropY = 0,
    cropW = canvas.width,
    cropH = canvas.height,
  ) => {
    const obj = rasterObjRef.current;
    const fabricCanvas = controller.getCanvas();
    if (!obj || !fabricCanvas) return;
    // If circular was requested, clip the output canvas to a circle before adding
    if (circular) {
      const cw = canvas.width, ch = canvas.height;
      const tmp = document.createElement('canvas');
      tmp.width = cw; tmp.height = ch;
      const ctx2d = tmp.getContext('2d')!;
      ctx2d.beginPath();
      ctx2d.ellipse(cw / 2, ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
      ctx2d.clip();
      ctx2d.drawImage(canvas, 0, 0);
      canvas = tmp;
    }

    // Move the replacement by the crop's center offset. The source is in
    // raster pixels, while the refs store the original object's center in
    // Fabric design units. Transformed previews already contain their flip
    // or rotation, so the replacement itself starts at angle zero.
    const offsetX = (cropX + cropW / 2 - rasterSrcW / 2) * rasterScaleX.current;
    const offsetY = (cropY + cropH / 2 - rasterSrcH / 2) * rasterScaleY.current;
    const replacementLeft = rasterDesignLeft.current + offsetX;
    const replacementTop = rasterDesignTop.current + offsetY;

    // Remove original, add the raster crop at the adjusted design position
    fabricCanvas.remove(obj);
    await controller.addRasterLayer(
      canvas,
      replacementLeft,
      replacementTop,
      RASTER_MULT,
      {
        scaleX: rasterScaleX.current,
        scaleY: rasterScaleY.current,
      },
    );
    rasterObjRef.current = null;
  }, [controller, rasterSrcW, rasterSrcH]);

  const closeCrop = useCallback(() => {
    setCropOpen(false);
    setCropTarget(null);
    setPendingFillFile(null);
    pendingFillTargetRef.current = null;
    // Desktop: bring back the dock panel that was open before the session.
    const previous = prevDockPanelRef.current;
    prevDockPanelRef.current = null;
    if (previous && isDesktop && backStateRef.current.activePanel === null) {
      dispatch({ type: 'TOGGLE_PANEL', payload: previous });
    }
  }, [dispatch, isDesktop]);

  /* Tool trays (shadows, 3D, typography, stroke, zoom, nudge, brush, ...).
     Mobile draws them floating above the bottom toolbar; the desktop layout
     draws the very same elements inside the right dock. */
  const toolOverlays = (
    <>
          <ShadowsPanel controller={controller} />
          <ThreeDPanel controller={controller} />
          <AnimationErrorBoundary scope="Animation Studio" variant="tray" visible={state.activePanel === 'animate'}>
            <AnimationPanel controller={controller} />
          </AnimationErrorBoundary>
          <EffectsPanel controller={controller} />
          <TypographyPanel controller={controller} />
          <AdjustPanel controller={controller} />
          <FiltersPanel controller={controller} />
          <TransformPanel controller={controller} />
          <PerspectiveErrorBoundary
            key={state.activePanel === 'perspective' ? 'perspective-open' : 'perspective-closed'}
            onError={() => perspectiveTool.fail('Perspective hit a problem and was closed. Your design is unchanged.')}
            onDismiss={() => dispatch({ type: 'CLOSE_PANEL' })}
          >
            <PerspectivePanel tool={perspectiveTool} />
          </PerspectiveErrorBoundary>
          <ColorEraserPanel tool={colorEraserTool} />
          <RetouchPanel tool={retouchTool} />
          <FillPanel tool={fillTool} />
          <BlurPanel tool={blurTool} />
          <CutoutPanel controller={controller} />
          <BackgroundRemoverPanel tool={backgroundRemoverTool} />
          <BrushPanel open={brushActive} onColorChange={handleBrushColorChange} />

          {/* The general alignment/nudge sheet is hidden while editing vector nodes. */}
          {!vectorEditActive && state.activePanel === 'nudge' && (
            <NudgePanel
              onNudge={handleNudgeElement}
              onAlign={controller.alignObjects}
              onDistribute={controller.distributeObjects}
            />
          )}

          {/* Vector Node Panel — replaces nudge/zoom trays when in vector edit mode */}
          {/* The panel root is a DockableTray, so it positions itself (floating on
              mobile, in-flow inside the right dock) like the 3D tray: no wrapper. */}
          {vectorEditActive && !(vectorReturn && state.activePanel === vectorReturn) && (
            <VectorNodePanel
              vectorAnchors={controller.vectorAnchors}
              selectedAnchorIdx={controller.selectedVectorAnchorIdx}
              onSelectAnchor={controller.setSelectedVectorAnchorIdx}
              onAddNode={controller.addVectorNodeAfter}
              onDeleteNode={controller.deleteSelectedVectorNode}
              onNudgeNode={controller.nudgeSelectedVectorNode}
              onReverseDirection={controller.reverseVectorDirection}
              onSplitAtPoint={controller.splitVectorAtSelectedNode}
              splitKind={controller.vectorSplitKind}
              onSetNodePosition={controller.setSelectedVectorNodePosition}
              onSetCurveType={controller.setSelectedVectorNodeCurveType}
              smoothInfo={controller.selectedVectorNodeSmooth}
              onSmoothChange={controller.setSelectedVectorNodeSmoothness}
              onSmoothCommit={controller.commitSelectedVectorNodeSmoothness}
              mirroredNodes={controller.vectorMirroredNodes}
              onSetNodeMirrored={controller.setSelectedVectorNodeMirrored}
              onReactivatePen={handleReactivatePen}
              onFinish={handleVectorEditEnd}
              styleSlot={(
                <VectorStyleControls
                  controller={controller}
                  target={vectorEditObject}
                  onAdvanced={handleVectorAdvancedStyle}
                />
              )}
            />
          )}

          <ZoomPanel controller={controller} />
          <TrueScaleHost controller={controller} />

          {/* Mockup frame controls — only for a selected mockup frame and no other tray open */}
          {selectedIsMockup && !brushActive && !penActive && !vectorEditActive
            && (state.activePanel === null
              || (isDesktop && (state.activePanel === 'layers' || state.activePanel === 'properties'))) && (
            <MockupFrameControls controller={controller} />
          )}

          {/* Opacity quick-strip — single-value capsule matching the 3D quick-strip */}
          {state.activePanel === 'opacity-tool' && hasSelection && !brushActive && !penActive && !vectorEditActive && (
            <OpacityQuickStrip value={quickFillOpacity} onChange={handleFillOpacityChange} />
          )}

          {/* Texture quick-strip + studio — standalone tool (replaces the old Style-panel sub-menu) */}
          {state.activePanel === 'texture-tool' && !brushActive && !penActive && !vectorEditActive && (
            <TexturePanel controller={controller} />
          )}

          {/* Corner Radius Tool overlay — compact micro-panel, only shown for rect objects */}
          {state.activePanel === 'radius-tool' && hasSelection && selectedType === 'rect' && !brushActive && !penActive && !vectorEditActive && (
            <div className={`dock-reset ${MINI_TRAY_FLOATING}`}>
              <div
                className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
                style={{
                  background: '#11141A',
                  borderColor: 'rgba(0,245,255,0.3)',
                  boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
                }}
              >
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary hover:bg-primary/10"
                        aria-label={`Choose radius corner, currently ${radiusTarget}`}
                        title="Corner radius"
                      >
                        <SquareRoundCorner size={14} aria-hidden="true" />
                        <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" sideOffset={8} className="w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
                      <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">
                        Radius corner
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuRadioGroup
                        value={radiusTarget}
                        onValueChange={(value) => setRadiusTarget(value as CornerRadiusTarget)}
                      >
                        <DropdownMenuRadioItem value="all" className="gap-2 text-xs data-[state=checked]:text-primary">All Corners</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="top-left" className="gap-2 text-xs data-[state=checked]:text-primary">Top Left</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="top-right" className="gap-2 text-xs data-[state=checked]:text-primary">Top Right</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="bottom-left" className="gap-2 text-xs data-[state=checked]:text-primary">Bottom Left</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="bottom-right" className="gap-2 text-xs data-[state=checked]:text-primary">Bottom Right</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <div className="min-w-0 w-full flex-1">
                    <Slider
                      min={0} max={quickCornerRadiusMax} step={1}
                      value={[quickCornerRadius]}
                      onValueChange={([v]) => handleCornerRadiusChange(v)}
                      className="w-full"
                      aria-label={`${radiusTarget} corner radius`}
                    />
                  </div>
                  <span className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary">
                    {quickCornerRadius}px
                  </span>
                  <Switch
                    checked={quickCornerRadius > 0}
                    onCheckedChange={handleCornerRadiusToggle}
                    disabled={!controller.selectedObject}
                    aria-label="Toggle corner radius"
                  />
              </div>
            </div>
          )}

          <StrokePanel
            controller={controller}
            onReturnToVectorEditor={vectorReturn === 'stroke' && vectorEditActive ? handleReturnToVectorEditor : undefined}
          />
    </>
  );

  /* Tool panels and the toolbar must not remain mounted under blocking dialogs. */
  const bottomToolbarProps = {
    hasSelection,
    penActive,
    drawTool: controller.drawTool,
    brushActive,
    panActive,
    selectedIsPath: selectedType === 'path',
    selectedIsText,
    selectedIsImage: selectedType === 'image',
    isRect: selectedType === 'rect',
    vectorEditActive,
    onPenCancel: handlePenCancel,
    onBrushDone: handleBrushDone,
    onVectorEditStart: handleVectorEditStart,
    onVectorEditEnd: handleVectorEditEnd,
    onImportImages: handleImportImages,
    onFillWithImage: handleFillWithImage,
    onRemoveBackground: openBackgroundRemover,
    onCropImage: handleCropImage,
  };

  const brushControls = penActive && controller.drawTool === 'freehand'
    ? <FreehandBrushControls value={controller.brushSettings} onChange={controller.updateBrushSettings} />
    : null;

  const mobileBottom = !blockingModalOpen ? (
    <div
      ref={overlayAnchorRef}
      className="relative flex-shrink-0"
      data-testid="toolbar-overlays"
      data-layout={mobileLandscape ? 'landscape' : 'portrait'}
    >
      {toolOverlays}
      {brushControls && (
        <div
          className="overflow-y-auto px-4 py-1.5"
          style={{ maxHeight: '38vh', background: 'rgba(17,20,26,0.96)', borderTop: '1px solid rgba(0,245,255,0.2)', touchAction: 'pan-y' }}
        >
          {brushControls}
        </div>
      )}
      <BottomToolbar {...bottomToolbarProps} variant={mobileLandscape ? 'strip' : 'bottom'} />
    </div>
  ) : null;

  // Mobile landscape: the main tool grid docks on the right edge.
  const mobileSideDock = mobileLandscape && !blockingModalOpen
    ? <BottomToolbar {...bottomToolbarProps} variant="side" />
    : null;

  return (
    <PageManagerContext.Provider value={pageManager.api}>
    <AnimationContext.Provider value={animationApi}>
    <RemoteBridge
      controller={controller}
      workspaceRef={containerRef}
      onSave={saveCurrentProject}
      onTool={(tool) => {
        if (penActive) handlePenCancel();
        if (tool === 'crop') { handleCropImage(); return controller.selectedObject ? undefined : 'Select an object to crop first'; }
        if (tool === 'eyedropper') { handleKeyboardEyedropper(); return undefined; }
        if (tool === 'pan' || tool === 'zoom') { dispatch({ type: 'CLOSE_PANEL' }); setActiveTool(tool); return undefined; }
        if (tool === 'gradient') { if (state.activePanel !== 'fill') selectFillTool('gradient'); return undefined; }
        setActiveTool(tool === 'brush' ? 'brush' : 'select');
        if (tool === 'brush' && isDesktop) setDockOpen(true);
        const panel = tool === 'text' ? 'text' : tool === 'shape' ? 'add' : tool === 'eraser' || tool === 'retouch' ? tool : null;
        if (!panel) dispatch({ type: 'CLOSE_PANEL' });
        else if (state.activePanel !== panel) dispatch({ type: 'TOGGLE_PANEL', payload: panel });
        return undefined;
      }}
      onTimeline={() => {
        // Narrow windows have no docked timeline; theirs lives in the Animate tab.
        if (isDesktop) animationApi.toggleTimeline();
        else if (state.activePanel !== 'animate') dispatch({ type: 'TOGGLE_PANEL', payload: 'animate' });
        else dispatch({ type: 'CLOSE_PANEL' });
      }}
      onPanel={(panel) => {
        if (penActive) handlePenCancel();
        // Brush Studio is the brush tool's own panel.
        if (panel === 'brushStudio') { setActiveTool('brush'); if (isDesktop) setDockOpen(true); return; }
        if (brushActive) handleBrushDone();
        if (state.activePanel === panel) { if (isDesktop) setDockOpen(true); return; }
        if (isDesktop) openDockPanel(panel);
        else dispatch({ type: 'TOGGLE_PANEL', payload: panel });
      }}
    />
    <div
      className="flex flex-col w-full overflow-hidden select-none"
      style={{
        background: '#0B0C10',
        touchAction: 'none',
        // Layout viewport height tracked through rotation (falls back to dvh).
        height: 'var(--app-height, 100dvh)',
        // Landscape notch / cutout safety for the mobile layout only.
        paddingLeft: isDesktop ? undefined : 'env(safe-area-inset-left, 0px)',
        paddingRight: isDesktop ? undefined : 'env(safe-area-inset-right, 0px)',
      }}
      data-testid="design-editor"
    >
      <WorkspaceLayout
        isDesktop={isDesktop}
        mobileTopBar={
          <TopBar
                  onUndo={controller.undo}
                  onRedo={controller.redo}
                  onCopy={controller.copySelected}
                  onPaste={() => controller.pasteSelected(24)}
                  onOpenProjects={requestProjectManager}
                  onGoHome={onExitToHome ? () => { void handleExitToHome(); } : undefined}
                  gridSettingsOpen={state.activePanel === 'grid'}
                  onGridSettingsOpenChange={handleGridSettingsOpenChange}
                />
        }
        desktopMenuBar={
          <DesktopMenuBar
            controller={controller}
            hasSelection={hasSelection}
            selectedIsText={selectedIsText}
            selectedIsImage={selectedType === 'image'}
            onNewProject={handleNewProject}
            onOpenProjects={requestProjectManager}
            onGoHome={onExitToHome ? () => { void handleExitToHome(); } : undefined}
            onSaveProject={saveAndNotify}
            onImportImages={handleImportImages}
            onImportSpx={handleImportSpx}
            onExportSpx={() => { void exportSpx(); }}
            onSendToPhone={window.spiexelDesktop?.startHandoff ? () => setHandoffDialog('send') : undefined}
            onReceiveFromPhone={window.spiexelDesktop?.startHandoffReceive ? () => setHandoffDialog('receive') : undefined}
            onSendToPc={canReceiveFromPc() ? () => openSendToPc(serializeCanvas) : undefined}
            onReceiveFromPc={canReceiveFromPc() ? openReceiveFromPc : undefined}
            onQuickExport={handleQuickExport}
            onExportSelection={exportSelection}
            onCropImage={handleCropImage}
            onFillWithImage={handleFillWithImage}
            onRemoveBackground={openBackgroundRemover}
            onShowShortcuts={openShortcutsDialog}
            onShowQuickGuides={openQuickGuidesDialog}
            onResetWorkspace={handleResetWorkspace}
            onShowWhatsNew={openWhatsNewDialog}
            onShowAbout={openAboutDialog}
            onGridSettingsOpenChange={(open) => {
              if (!open) handleGridSettingsOpenChange(false);
              else if (state.activePanel === 'grid') setDockOpen(true);
              else openDockPanel('grid');
            }}
            dockOpen={dockOpen}
            onToggleDock={() => setDockOpen((open) => !open)}
            toolRailOpen={toolRailOpen}
            onToggleToolRail={() => setToolRailOpen((open) => !open)}
            onSelectPanel={openDockPanel}
          />
        }
        desktopSecondaryToolbar={
          <DesktopSecondaryToolbar
            controller={controller}
            onFocusPanel={(panel) => {
              if (state.activePanel === panel) setDockOpen(true);
              else openDockPanel(panel as DockTabId);
            }}
            onCrop={handleCropImage}
            cornerRadius={quickCornerRadius}
            cornerRadiusMax={quickCornerRadiusMax}
            onCornerRadiusChange={handleCornerRadiusChange}
          />
        }
        desktopDocumentTabs={
          <DocumentTabBar
            tabs={documentTabs.tabs}
            activeId={documentTabs.activeId}
            busy={documentTabs.busy}
            canAddTab={documentTabs.canAddTab}
            onSelect={(id) => { void documentTabs.switchTo(id); }}
            onClose={(id) => { void documentTabs.closeTab(id); }}
            onNew={() => { void documentTabs.newTab(); }}
          />
        }
        desktopPageStrip={(
          <>
            <TimelinePanel controller={controller} />
            <PageStrip />
          </>
        )}
        desktopToolPalette={
          toolRailOpen ? <DesktopToolPalette
            fillKind={fillTool.settings.kind}
            onFillTool={selectFillTool}
            penActive={penActive}
            brushActive={brushActive}
            panActive={panActive}
            eyedropperActive={controller.eyedropperActive}
            onPenCancel={handlePenCancel}
            onEyedropper={handleKeyboardEyedropper}
            onCrop={handleCropImage}
            hasSelection={hasSelection}
            selectedIsText={selectedIsText}
            onSelectPanel={openDockPanel}
          /> : null
        }
        desktopRightDock={
          <DesktopRightDock
            open={dockOpen}
            onOpenChange={setDockOpen}
            hasSelection={hasSelection || vectorEditActive}
            selectedIsText={selectedIsText}
            vectorEditActive={vectorEditActive}
            penActive={penActive}
            drawTool={controller.drawTool}
            brushControls={brushControls}
            panActive={panActive}
            onPenCancel={handlePenCancel}
            onToolDone={() => setActiveTool('select')}
            onSelectPanel={openDockPanel}
            onHostReady={setDockHost}
            cropActive={isDesktop && cropOpen && cropMode !== 'fill'}
            onCropHostReady={setCropHost}
          >
            <DockContext.Provider value={dockContextValue}>
              {blockingModalOpen ? null : toolOverlays}
            </DockContext.Provider>
          </DesktopRightDock>
        }
        mobileBottom={mobileBottom}
        mobileSideDock={mobileSideDock}
        canvas={
          <CanvasWorkspace
                  canvasRef={canvasRef}
                  containerRef={containerRef}
                  gridEnabled={state.gridEnabled}
                  showGuides={state.showGuides}
                  showRulers={state.showRulers}
                  gridSize={state.gridSize}
                  transparentBg={state.canvasBg.type === 'transparent'}
                  penPoints={controller.penPoints}
                  penActive={penActive}
                  drawTool={controller.drawTool}
                  drawPreview={controller.drawPreview}
                  onPenClose={controller.closePenPath}
                  zoom={controller.zoom}
                  vpX={vpX}
                  vpY={vpY}
                  dragInfo={controller.dragInfo}
                  smartGuides={controller.smartGuides}
                  brushActive={brushActive}
                  eyedropperActive={controller.eyedropperActive}
                  canvasWidth={state.canvasSize.width}
                  canvasHeight={state.canvasSize.height}
                  canvasUnit={state.canvasUnit}
                  canvasDpi={state.canvasDpi}
                  vectorAnchors={controller.vectorAnchors}
                  onVectorAnchorDragStart={controller.vectorAnchorDragStart}
                  onVectorAnchorDragMove={controller.vectorAnchorDragMove}
                  onVectorAnchorDragEnd={controller.vectorAnchorDragEnd}
                  onEyedropperSample={controller.sampleEyedropperAt}
                  onEyedropperFinish={controller.finishEyedropper}
                  guides={state.guides}
                  gridLocked={state.gridLocked}
                  guidesLocked={isDesktop ? state.guidesLocked : undefined}
                  onGuideMove={handleGuideMove}
                  gridColumns={state.gridColumns}
                  gridRows={state.gridRows}
                  gridColumnGap={state.gridColumnGap}
                  gridRowGap={state.gridRowGap}
                  gridGapUnit={state.gridGapUnit}
                  gridColor={state.gridColor}
                  gridOpacity={state.gridOpacity}
                  gridLineWeight={state.gridLineWeight}
                  gridSlanted={state.gridSlanted}
                  gridSlantAngle={state.gridSlantAngle}
                  gridColumnPositions={state.gridColumnPositions}
                  gridRowPositions={state.gridRowPositions}
                  onGridPositionMove={handleGridPositionMove}
                  panActive={panActive}
                  penLiveHandle={controller.penLiveHandle}
                  selectedAnchorIdx={controller.selectedVectorAnchorIdx}
                  onContextMenu={handleCanvasContextMenu}
                  // Holding still while drawing must not open the context menu.
                  onLongPressContextMenu={controller.drawTool ? undefined : handleCanvasLongPress}
                />
        }
      />

      {isDesktop ? <DesktopDropOverlay intent={dropIntent} /> : null}

      {/* Hidden file inputs */}
      <input
        ref={importSpxRef}
        type="file"
        accept={spxFileAccept(isDesktop)}
        className="hidden"
        data-testid="input-import-spx"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          // Contents are validated by readSpx, whatever the picker calls the file.
          if (file) file.arrayBuffer().then(importSpx).catch(reportImportError);
        }}
      />
      <input
        ref={importImagesRef}
        type="file" accept="image/*" multiple className="hidden"
        onChange={(e) => { if (e.target.files?.length) { handleImportImageFiles(e.target.files); e.target.value = ''; } }}
      />
      <input
        ref={fillWithImageRef}
        type="file" accept="image/*" className="hidden"
        onChange={(e) => { if (e.target.files?.[0]) { handleFillImageFile(e.target.files[0]); e.target.value = ''; } }}
      />


      {/* ── Unified Crop Modal — handles image, fill, and any-object (raster) modes ── */}
      <CropModal
        open={cropOpen}
        onClose={closeCrop}
        mode={cropMode}
        fabricObj={cropMode === 'image' ? controller.selectedObject : null}
        file={cropMode === 'fill' ? pendingFillFile : null}
        dataUrl={cropMode === 'raster' ? rasterDataUrl : undefined}
        sourceW={cropMode === 'raster' ? rasterSrcW : undefined}
        sourceH={cropMode === 'raster' ? rasterSrcH : undefined}
        onApplyImage={handleApplyImage}
        onApplyFill={handleApplyFill}
        onApplyRaster={handleApplyRaster}
         onFlipH={cropMode === 'fill' ? undefined : () => controller.flipHorizontal()}
         onFlipV={cropMode === 'fill' ? undefined : () => controller.flipVertical()}
         onRotate90={cropMode === 'fill' ? undefined : () => controller.rotate90()}
        targetObj={cropMode === 'fill' ? null : cropTarget}
        dockHost={cropHost}
        rasterScale={{ x: rasterScaleX.current, y: rasterScaleY.current }}
      />

      {/* Panels & Dialogs */}
      {/* Sheet-style panels. On desktop the context below docks them into the
          right inspector (non-modal); on mobile they stay bottom sheets. */}
      <DockContext.Provider value={dockContextValue}>
        <LayersPanel controller={controller} />
        <PropertiesPanel
          controller={controller}
          onReturnToVectorEditor={vectorReturn === 'properties' && vectorEditActive ? handleReturnToVectorEditor : undefined}
          appearance={{
            opacity: quickFillOpacity,
            onOpacityChange: handleFillOpacityChange,
            radiusAvailable: selectedType === 'rect',
            cornerRadius: quickCornerRadius,
            cornerRadiusMax: quickCornerRadiusMax,
            radiusTarget,
            onRadiusTargetChange: setRadiusTarget,
            onCornerRadiusChange: handleCornerRadiusChange,
            onCornerRadiusToggle: handleCornerRadiusToggle,
          }}
        />
        <ColorStudioPanel
          controller={controller}
          eyedropperActive={controller.eyedropperActive}
          onEyedropper={handleColorStudioEyedropper}
          sampledColor={sampledColor}
          sampledColorCommitted={sampledColorCommitted}
        />
        <AddElementSheet controller={controller} />
        <QrCodeStudio controller={controller} />
        <AlignmentPanel controller={controller} />
        <CanvasBgDialog
          controller={controller}
          eyedropperActive={controller.eyedropperActive}
          onEyedropper={handleBackgroundEyedropper}
          sampledColor={sampledColor}
          sampledColorCommitted={sampledColorCommitted}
        />
        <TextPanel controller={controller} />
        <ShapeModifiersPanel controller={controller} />
        <VectorsPanel controller={controller} onPenStart={handleVectorsPenStart} onEditVector={handleEditVector} />
        <GridSettingsSheet open={state.activePanel === 'grid'} onOpenChange={handleGridSettingsOpenChange} />
      </DockContext.Provider>
      <ExportDialog controller={controller} />
      {handoffDialog && (
        <SendToPhoneDialog
          key={handoffDialog}
          serialize={handoffDialog === 'send' ? serializeCanvas : undefined}
          onClose={() => setHandoffDialog(null)}
        />
      )}
      <CanvasSizeDialog controller={controller} />
      {isDesktop ? (
        <ProjectManager
          controller={controller}
          currentProjectId={currentProjectId}
          onProjectSaved={(id) => {
            currentProjectIdRef.current = id;
            setCurrentProjectId(id);
          }}
          onRequestNavigation={requestProjectNavigation}
          onImportSpx={isDesktop ? undefined : handleImportSpx}
          onExportSpx={isDesktop ? undefined : () => { void exportSpx(); }}
          onSendToPc={canReceiveFromPc() ? () => { dispatch({ type: 'CLOSE_PANEL' }); openSendToPc(serializeCanvas); } : undefined}
        />
      ) : (
        <MobileEditorDrawer
          getProjectId={() => currentProjectIdRef.current}
          getCanvasData={() => controller.getJSON()}
          onSave={async () => {
            try {
              await saveCurrentProject();
              toast({ title: 'Saved' });
            } catch {
              toast({ title: 'Save failed', variant: 'destructive' });
            }
          }}
          onDuplicate={async () => {
            try {
              await saveCurrentProject();
              const id = currentProjectIdRef.current;
              const current = id ? await loadProjectById(id) : null;
              if (!current) throw new Error('missing');
              const copy = await duplicateProject(current);
              toast({ title: 'Project duplicated', description: `“${copy.name}” is in Projects.` });
            } catch {
              toast({ title: 'Duplicate failed', variant: 'destructive' });
            }
          }}
          onExportSpx={() => { void exportSpx(); }}
          onSendToPc={canReceiveFromPc() ? () => openSendToPc(serializeCanvas) : undefined}
          onExit={onExitToHome ? () => { void handleExitToHome('recents'); } : undefined}
        />
      )}
      {isDesktop && (
        <ProjectBrowserModal
          open={projectBrowserOpen}
          onOpenChange={setProjectBrowserOpen}
          activeProjectId={currentProjectId}
          openProjectIds={documentTabs.tabs.map((tab) => tab.id)}
          canAddTab={documentTabs.canAddTab}
          onFlushActive={flushActiveProject}
          onOpenInNewTab={browserOpenInNewTab}
          onReplaceCurrent={browserReplaceCurrent}
          onExportSpx={browserExportSpx}
          onImportSpx={handleImportSpx}
          onActiveRenamed={(name) => dispatch({ type: 'SET_PROJECT_NAME', payload: name })}
        />
      )}
      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <QuickGuidesDialog open={quickGuidesOpen} onOpenChange={setQuickGuidesOpen} />
      <WhatsNewDialog open={whatsNewOpen} onOpenChange={setWhatsNewOpen} />
      <AboutSpiexelDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <ContextMenu
        open={contextMenu !== null}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        hasSelection={state.selectedObjectIds.length > 0}
        selectionCount={state.selectedObjectIds.length}
        selectedIsGroup={controller.selectedObject?.type === 'group'}
        canPaste={controller.hasClipboard()}
        canPasteStyle={controller.hasStyleClipboard()}
        onClose={closeContextMenu}
        menuRef={menuRef}
        actions={contextMenuActions}
      />

      <AlertDialog
        open={exitDialogOpen}
        onOpenChange={(open) => {
          if (!open && !exitBusy) {
            pendingProjectActionRef.current = null;
            setExitDialogOpen(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Exit Project?</AlertDialogTitle>
            <AlertDialogDescription>
              Do you want to exit without saving your changes?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={exitBusy}>Cancel</AlertDialogCancel>
            <button
              type="button"
              disabled={exitBusy}
              onClick={() => void handleExitChoice(false)}
              className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50"
            >
              Exit Without Saving
            </button>
            <button
              type="button"
              disabled={exitBusy}
              onClick={() => void handleExitChoice(true)}
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground ring-offset-background transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              Save &amp; Exit
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </AnimationContext.Provider>
    </PageManagerContext.Provider>
  );
}
