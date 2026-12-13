import { createElement, useCallback, useRef, type MutableRefObject } from 'react';
import localforage from 'localforage';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { createProject, deleteProjectById, setActiveProjectId } from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import { ToastAction, type ToastActionElement } from '@/components/ui/toast';
import { FONTS_STORE_KEY, type StoredFont } from '@/components/editor/FontUploader';
import { prepareSpxDesign, type PreparedDesign } from '@/lib/incomingProject';
import { buildSpx, sanitizeSpxName } from '@/utils/spxProject';
import { saveSpxFile } from '@/utils/spxPlatform';
import { getCreatorAuthor } from '@/lib/creatorProfile';

interface UseSpxProjectParams {
  controller: CanvasController;
  isDesktop: boolean;
  currentProjectIdRef: MutableRefObject<string | null>;
  setCurrentProjectId: (id: string | null) => void;
  saveCurrentProject: () => Promise<void>;
  cancelAutoSave: () => void;
  /** Leave pen / brush / vector editing and close panels before swapping documents. */
  resetTools: () => void;
  /** Desktop document tabs: open a stored project in its own tab. */
  openInTab: (id: string, canvasBg: CanvasBgConfig | null) => Promise<boolean>;
}

/**
 * The editor's background config can lag behind what is actually painted (a
 * gradient design reopened from Home), so the serialized canvas wins when the
 * two disagree. Returns null when no config can describe the canvas.
 */
function resolveBackground(config: CanvasBgConfig, painted: unknown): CanvasBgConfig | null {
  if (typeof painted === 'string') {
    return painted ? { ...config, type: 'solid', color: painted } : { ...config, type: 'transparent' };
  }
  if (painted == null) return { ...config, type: 'transparent' };
  if (config.type === 'gradient') return config;
  const g = painted as {
    type?: string;
    coords?: { x1: number; y1: number; x2: number; y2: number; r2?: number };
    colorStops?: { offset: number; color: string }[];
  };
  if ((g.type !== 'linear' && g.type !== 'radial') || !g.coords || !g.colorStops) return null;
  const { x1, y1, x2, y2, r2 } = g.coords;
  return {
    ...config,
    type: 'gradient',
    gradientType: g.type,
    gradientStops: g.colorStops.map(({ offset, color }) => ({ offset, color })),
    gradientAngle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
    radialRadius: r2 ?? config.radialRadius,
  };
}

export function useSpxProject(params: UseSpxProjectParams) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const stateRef = useRef(state);
  stateRef.current = state;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const busyRef = useRef(false);

  const fail = useCallback((title: string, error: unknown) => {
    toast({
      title,
      description: error instanceof Error ? error.message : 'Something went wrong.',
      variant: 'destructive',
    });
  }, [toast]);

  const exportSpx = useCallback(async () => {
    const { controller, resetTools } = paramsRef.current;
    const canvas = controller.getCanvas();
    if (!canvas || busyRef.current) return;
    busyRef.current = true;
    try {
      resetTools();
      // Commit in-progress text editing before serializing.
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      const { projectName, canvasSize, canvasBg } = stateRef.current;
      const canvasData = controller.getJSON();
      const bytes = await buildSpx({
        name: projectName,
        width: canvasSize.width,
        height: canvasSize.height,
        background: resolveBackground(canvasBg, (canvasData as { background?: unknown }).background),
        canvasData,
        previewDataUrl: controller.exportCanvas('png', 1, Math.min(1, 512 / Math.max(canvasSize.width, canvasSize.height))),
        fonts: (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [],
        author: getCreatorAuthor(),
      });
      const result = await saveSpxFile(bytes, sanitizeSpxName(projectName));
      const share = result.share;
      toast({
        title: 'Project exported',
        description: result.message,
        action: share
          ? createElement(
              ToastAction,
              { altText: 'Share project', onClick: () => { void share().catch(() => undefined); } },
              'Share',
            ) as unknown as ToastActionElement
          : undefined,
      });
    } catch (error) {
      fail('Export failed', error);
    } finally {
      busyRef.current = false;
    }
  }, [fail, toast]);

  /**
   * Store a prepared design as a new project and open it, keeping the current one.
   * Resolves false, having done nothing, when the editor is busy. Throws on failure.
   */
  const openPreparedDesign = useCallback(async (design: PreparedDesign): Promise<boolean> => {
    const {
      controller, isDesktop, currentProjectIdRef, setCurrentProjectId,
      saveCurrentProject, cancelAutoSave, resetTools, openInTab,
    } = paramsRef.current;
    if (!controller.getCanvas() || busyRef.current) return false;
    busyRef.current = true;
    try {
      design.fonts.forEach((name) => dispatch({ type: 'ADD_CUSTOM_FONT', payload: name }));
      const { canvasJSON } = design;
      const canvasBg = design.canvasBg ? { ...stateRef.current.canvasBg, ...design.canvasBg } : null;

      // 1. Keep the design that is open right now.
      resetTools();
      const canvas = controller.getCanvas()!;
      canvas.discardActiveObject();
      if (stateRef.current.isDirty || (!currentProjectIdRef.current && canvas.getObjects().length > 0)) {
        await saveCurrentProject();
      }
      cancelAutoSave();
      const previousId = currentProjectIdRef.current;

      // 2. Register it as a new project.
      const record = await createProject({
        name: design.name,
        canvasJSON,
        thumbnail: design.thumbnail,
        canvasWidth: design.width,
        canvasHeight: design.height,
      });

      // 3. Open it (loading a document starts with an empty Undo/Redo history).
      try {
        if (isDesktop) {
          if (!(await openInTab(record.id, canvasBg))) throw new Error('The editor is busy. Please try again.');
        } else {
          currentProjectIdRef.current = null; // no auto-save while the canvas is swapping
          await controller.loadFromJSON(canvasJSON);
          controller.setCanvasSize(design.width, design.height);
          currentProjectIdRef.current = record.id;
          setCurrentProjectId(record.id);
          dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: design.width, height: design.height } });
          dispatch({ type: 'SET_PROJECT_NAME', payload: design.name });
          if (canvasBg) dispatch({ type: 'SET_CANVAS_BG', payload: canvasBg });
          dispatch({ type: 'SET_GUIDES', payload: { h: [], v: [] } });
          dispatch({ type: 'SET_SELECTED', payload: [] });
          dispatch({ type: 'SET_UNDO_REDO', payload: { canUndo: false, canRedo: false } });
          dispatch({ type: 'SET_DIRTY', payload: false });
        }
      } catch (error) {
        // Roll back: the previous design is still on the canvas.
        currentProjectIdRef.current = previousId;
        await deleteProjectById(record.id).catch(() => undefined);
        await setActiveProjectId(previousId).catch(() => undefined);
        throw error;
      }
      return true;
    } finally {
      busyRef.current = false;
    }
  }, [dispatch]);

  const importSpx = useCallback(async (bytes: ArrayBuffer | Uint8Array) => {
    if (!paramsRef.current.controller.getCanvas() || busyRef.current) return;
    try {
      // Validate everything before touching the editor or storage.
      const design = await prepareSpxDesign(bytes);
      if (await openPreparedDesign(design)) {
        toast({ title: 'Project imported', description: `"${design.name}" is ready to edit.` });
      }
    } catch (error) {
      fail('Import failed', error);
    }
  }, [fail, openPreparedDesign, toast]);

  return { exportSpx, importSpx, openPreparedDesign, reportImportError: (error: unknown) => fail('Import failed', error) };
}
