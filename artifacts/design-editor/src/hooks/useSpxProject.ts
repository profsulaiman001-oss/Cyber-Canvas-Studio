import { createElement, useCallback, useRef, type MutableRefObject } from 'react';
import localforage from 'localforage';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { createProject, deleteProjectById, setActiveProjectId } from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import { ToastAction, type ToastActionElement } from '@/components/ui/toast';
import { FONTS_STORE_KEY, injectFontFace, type StoredFont } from '@/components/editor/FontUploader';
import { buildSpx, readSpx, renameFontFamilies, safeFontName, sanitizeSpxName, type SpxFont } from '@/utils/spxProject';
import { saveSpxFile } from '@/utils/spxPlatform';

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

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.every((value, i) => value === y[i]);
}

/**
 * Persist and register the fonts shipped inside a project. A different local
 * font with the same name is left alone; the imported one gets a numbered name.
 */
async function installFonts(fonts: SpxFont[]) {
  const stored = (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [];
  const renames = new Map<string, string>();
  const installed: string[] = [];
  for (const font of fonts) {
    const base = safeFontName(font.name);
    let name = base;
    let existing = stored.find((f) => f.name === name);
    for (let n = 2; existing && !sameBytes(existing.data, font.data); n += 1) {
      name = `${base} ${n}`;
      existing = stored.find((f) => f.name === name);
    }
    try {
      const face = new FontFace(name, font.data);
      await face.load();
      document.fonts.add(face);
      injectFontFace(name, font.data, font.ext || 'ttf');
    } catch {
      continue; // a broken font falls back to the default face
    }
    if (!existing) stored.push({ name, data: font.data, ext: font.ext });
    if (name !== font.name) renames.set(font.name, name);
    installed.push(name);
  }
  if (installed.length) await localforage.setItem(FONTS_STORE_KEY, stored);
  return { renames, installed };
}

function smallThumbnail(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve('');
    const img = new Image();
    img.onerror = () => resolve('');
    img.onload = () => {
      const scale = Math.min(1, 200 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve('');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.src = dataUrl;
  });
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

  const importSpx = useCallback(async (bytes: ArrayBuffer | Uint8Array) => {
    const {
      controller, isDesktop, currentProjectIdRef, setCurrentProjectId,
      saveCurrentProject, cancelAutoSave, resetTools, openInTab,
    } = paramsRef.current;
    if (!controller.getCanvas() || busyRef.current) return;
    busyRef.current = true;
    try {
      // 1. Validate everything before touching the editor or storage.
      const spx = await readSpx(bytes);
      const { renames, installed } = await installFonts(spx.fonts);
      installed.forEach((name) => dispatch({ type: 'ADD_CUSTOM_FONT', payload: name }));
      const canvasData = renameFontFamilies(spx.canvasData, renames) as Record<string, unknown>;
      const config = spx.background as CanvasBgConfig | null;
      const canvasBg = config && Array.isArray(config.gradientStops)
        ? { ...stateRef.current.canvasBg, ...config }
        : null;

      // 2. Keep the design that is open right now.
      resetTools();
      const canvas = controller.getCanvas()!;
      canvas.discardActiveObject();
      if (stateRef.current.isDirty || (!currentProjectIdRef.current && canvas.getObjects().length > 0)) {
        await saveCurrentProject();
      }
      cancelAutoSave();
      const previousId = currentProjectIdRef.current;

      // 3. Register the import as a new project.
      const record = await createProject({
        name: spx.name,
        canvasJSON: canvasData,
        thumbnail: await smallThumbnail(spx.previewDataUrl),
        canvasWidth: spx.width,
        canvasHeight: spx.height,
      });

      // 4. Open it (loading a document starts with an empty Undo/Redo history).
      try {
        if (isDesktop) {
          if (!(await openInTab(record.id, canvasBg))) throw new Error('The editor is busy. Please try again.');
        } else {
          currentProjectIdRef.current = null; // no auto-save while the canvas is swapping
          await controller.loadFromJSON(canvasData);
          controller.setCanvasSize(spx.width, spx.height);
          currentProjectIdRef.current = record.id;
          setCurrentProjectId(record.id);
          dispatch({ type: 'SET_CANVAS_SIZE', payload: { width: spx.width, height: spx.height } });
          dispatch({ type: 'SET_PROJECT_NAME', payload: spx.name });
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
      toast({ title: 'Project imported', description: `"${spx.name}" is ready to edit.` });
    } catch (error) {
      fail('Import failed', error);
    } finally {
      busyRef.current = false;
    }
  }, [dispatch, fail, toast]);

  return { exportSpx, importSpx, reportImportError: (error: unknown) => fail('Import failed', error) };
}
