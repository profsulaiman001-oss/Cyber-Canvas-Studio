import { createElement, useCallback, useRef, type MutableRefObject } from 'react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { createProject, loadProjectById, deleteProjectById, setActiveProjectId, type Project } from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import { useToast } from '@/hooks/use-toast';
import { ToastAction, type ToastActionElement } from '@/components/ui/toast';
import { getStoredFonts } from '@/lib/fontStore';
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

  /** The live design (all pages, animation, audio, fonts) as .spx bytes. */
  const serializeCanvas = useCallback(async () => {
    const { controller, resetTools } = paramsRef.current;
    const canvas = controller.getCanvas();
    if (!canvas) throw new Error('The canvas is not ready yet.');
    resetTools();
    const currentId = paramsRef.current.currentProjectIdRef.current;
    // Commit in-progress text editing before serializing.
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    const { projectName, canvasSize, canvasBg } = stateRef.current;
    const canvasData = controller.getJSON();
    const bytes = await buildSpx({
      name: projectName,
      width: canvasSize.width,
      height: canvasSize.height,
      background: resolveCanvasBackground(canvasBg, canvasData),
      canvasData,
      previewDataUrl: controller.exportCanvas('png', 1, Math.min(1, 512 / Math.max(canvasSize.width, canvasSize.height))),
      fonts: await getStoredFonts(),
      author: getCreatorAuthor(),
      notes: currentId ? (await loadProjectById(currentId))?.notes : undefined,
    });
    return { bytes, name: projectName };
  }, []);

  const exportSpx = useCallback(async () => {
    if (!paramsRef.current.controller.getCanvas() || busyRef.current) return;
    busyRef.current = true;
    try {
      const { bytes, name: projectName } = await serializeCanvas();
      const result = await saveSpxFile(bytes, sanitizeSpxName(projectName));
      if (result.canceled) return; // Save dialog dismissed: no toast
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
  }, [fail, serializeCanvas, toast]);

  /**
   * Export a STORED project (one that is not the live canvas) as .spx, using the
   * same buildSpx + saveSpxFile path as exportSpx. `canvasBg` is the open tab's
   * remembered background (gradients cannot be rebuilt from stored JSON alone).
   */
  const exportStoredSpx = useCallback(async (project: Project, canvasBg?: CanvasBgConfig | null) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const base = canvasBg ?? stateRef.current.canvasBg;
      const bytes = await buildSpx({
        name: project.name,
        width: project.canvasWidth,
        height: project.canvasHeight,
        background: canvasBg ?? resolveCanvasBackground(base, project.canvasJSON),
        canvasData: project.canvasJSON,
        previewDataUrl: project.thumbnail,
        notes: project.notes,
        fonts: await getStoredFonts(),
        author: getCreatorAuthor(),
      });
      const result = await saveSpxFile(bytes, sanitizeSpxName(project.name));
      if (result.canceled) return;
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
        notes: design.notes,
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

  return { serializeCanvas, exportSpx, exportStoredSpx, importSpx, openPreparedDesign, reportImportError: (error: unknown) => fail('Import failed', error) };
}
