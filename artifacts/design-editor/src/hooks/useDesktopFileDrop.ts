import { useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useToast } from '@/hooks/use-toast';
import { useEditor } from '@/store/editorStore';
import { installFontFiles } from '@/components/editor/FontUploader';

/**
 * Desktop-only drag-and-drop of OS files onto the editor window.
 *
 *   images / .svg -> new layers on the canvas (existing controller.addImageFromFile)
 *   .ttf/.otf/.woff/.woff2 -> installed through the existing font loader
 *   .spx -> opened as a new document tab (existing importSpx)
 *
 * It adds no import logic of its own: it only classifies files, maps the drop
 * point onto the artboard and routes to the handlers the menus already use.
 * Everything is inert unless `enabled` (the desktop layout) is true.
 */

export type DropKind = 'image' | 'font' | 'spx' | 'unsupported';

/** What the drag overlay should announce while files are held over the window. */
export type DragIntent = 'images' | 'fonts' | 'spx' | 'mixed';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
const SPX_EXT = /\.spx$/i;

export function classifyFile(file: { name: string; type: string }): DropKind {
  if (SPX_EXT.test(file.name)) return 'spx';
  if (FONT_EXT.test(file.name)) return 'font';
  if (IMAGE_EXT.test(file.name)) return 'image';
  const type = file.type.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('font/') || /^application\/(x-)?font/.test(type)) return 'font';
  return 'unsupported';
}

/** While dragging only the MIME type is visible (never the name). */
function intentFromTypes(types: string[]): DragIntent | 'none' {
  let images = 0;
  let fonts = 0;
  let unknown = 0; // .spx has no registered MIME type: it arrives as '' / octet-stream / zip
  let other = 0;
  for (const raw of types) {
    const type = raw.toLowerCase();
    if (type.startsWith('image/')) images += 1;
    else if (type.startsWith('font/') || /^application\/(x-)?font/.test(type)) fonts += 1;
    else if (type === '' || type === 'application/octet-stream' || /zip/.test(type)) unknown += 1;
    else other += 1;
  }
  const kinds = [images > 0, fonts > 0, unknown > 0].filter(Boolean).length;
  if (kinds === 0) return other > 0 ? 'none' : 'mixed';
  if (kinds > 1) return 'mixed';
  if (images) return 'images';
  if (fonts) return 'fonts';
  return 'spx';
}

function hasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return !!types && Array.from(types).includes('Files');
}

function readIntent(event: DragEvent): DragIntent | 'none' {
  const items = event.dataTransfer?.items;
  if (!items || items.length === 0) return 'mixed'; // some browsers hide items until drop
  const types: string[] = [];
  for (const item of Array.from(items)) if (item.kind === 'file') types.push(item.type);
  return intentFromTypes(types);
}

interface UseDesktopFileDropParams {
  /** Desktop layout only. When false no listener is attached. */
  enabled: boolean;
  controller: CanvasController;
  canvasSize: { width: number; height: number };
  /** Existing `.spx` opener (opens a new document tab on desktop). */
  importSpx: (bytes: ArrayBuffer | Uint8Array) => Promise<void>;
  /** True while a modal / crop dialog covers the editor, or tabs are switching. */
  isBlocked: () => boolean;
}

export function useDesktopFileDrop(params: UseDesktopFileDropParams): { intent: DragIntent | null } {
  const { enabled } = params;
  const { dispatch } = useEditor();
  const { toast } = useToast();
  const [intent, setIntent] = useState<DragIntent | null>(null);

  const paramsRef = useRef(params);
  paramsRef.current = params;
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  /** Nested elements fire enter/leave pairs; only 0 means the drag really left. */
  const dragCounterRef = useRef(0);
  const intentRef = useRef<DragIntent | null>(null);
  const importingRef = useRef(false);

  const showIntent = useCallback((next: DragIntent | null) => {
    if (intentRef.current === next) return;
    intentRef.current = next;
    setIntent(next);
  }, []);

  const addImages = useCallback(async (files: File[], event: DragEvent) => {
    const { controller, canvasSize } = paramsRef.current;
    const canvas = controller.getCanvas();
    if (!canvas) return;

    // Map the drop point to artboard coordinates. Outside the canvas element or
    // the artboard there is no meaningful point, so the viewport centre is used.
    let anchor: { x: number; y: number } | null = null;
    const rect = canvas.upperCanvasEl?.getBoundingClientRect();
    if (rect
      && event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom) {
      const point = canvas.getScenePoint(event);
      if (point.x >= 0 && point.y >= 0 && point.x <= canvasSize.width && point.y <= canvasSize.height) {
        anchor = { x: point.x, y: point.y };
      }
    }

    // Several photos cascade so none hides exactly behind another.
    const step = Math.min(64, Math.max(24, Math.round(Math.min(canvasSize.width, canvasSize.height) * 0.04)));
    let failed = 0;
    for (let i = 0; i < files.length; i += 1) {
      try {
        await controller.addImageFromFile(files[i]);
        const added = canvas.getActiveObject();
        if (!added) { failed += 1; continue; }
        added.setCoords();
        const bounds = added.getBoundingRect();
        const center = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
        const target = anchor ?? center;
        added.set({
          left: (added.left ?? 0) + target.x + i * step - center.x,
          top: (added.top ?? 0) + target.y + i * step - center.y,
        });
        added.setCoords();
        canvas.requestRenderAll();
        // One Undo step per image, recorded at its final position.
        controller.pushUndoNow();
      } catch {
        failed += 1;
      }
    }
    if (failed > 0) {
      toastRef.current({
        title: 'Image error',
        description: `${failed} image${failed > 1 ? 's' : ''} could not be added`,
        variant: 'destructive',
      });
    }
  }, []);

  const handleDrop = useCallback(async (event: DragEvent) => {
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;
    if (paramsRef.current.isBlocked()) return;
    if (importingRef.current) {
      toastRef.current({ title: 'Still importing', description: 'Wait for the current drop to finish.' });
      return;
    }

    const images: File[] = [];
    const fonts: File[] = [];
    const projects: File[] = [];
    let unsupported = 0;
    for (const file of dropped) {
      const kind = classifyFile(file);
      if (kind === 'image') images.push(file);
      else if (kind === 'font') fonts.push(file);
      else if (kind === 'spx') projects.push(file);
      else unsupported += 1;
    }

    if (unsupported > 0) {
      toastRef.current({
        title: 'Unsupported file',
        description: images.length + fonts.length + projects.length > 0
          ? `${unsupported} file${unsupported > 1 ? 's were' : ' was'} skipped.`
          : 'Drop images, .svg, fonts (.ttf .otf .woff2) or .spx projects.',
        variant: 'destructive',
      });
    }

    importingRef.current = true;
    try {
      // Fonts first, images onto the design they were dropped on, and .spx last
      // because opening a project switches to its tab.
      if (fonts.length) await installFontFiles(fonts, dispatchRef.current, toastRef.current);
      if (images.length) await addImages(images, event);
      for (const file of projects) {
        try {
          await paramsRef.current.importSpx(await file.arrayBuffer());
        } catch (error) {
          toastRef.current({
            title: 'Import failed',
            description: error instanceof Error ? error.message : 'Something went wrong.',
            variant: 'destructive',
          });
        }
      }
    } finally {
      importingRef.current = false;
    }
  }, [addImages]);

  useEffect(() => {
    if (!enabled) {
      dragCounterRef.current = 0;
      showIntent(null);
      return undefined;
    }

    const reset = () => {
      dragCounterRef.current = 0;
      showIntent(null);
    };

    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return; // in-app drags (layers, sliders…) are untouched
      event.preventDefault();
      dragCounterRef.current += 1;
      const next = readIntent(event);
      showIntent(next === 'none' || paramsRef.current.isBlocked() ? null : next);
    };

    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // required for the drop event to fire
      const next = readIntent(event);
      const blocked = next === 'none' || paramsRef.current.isBlocked();
      if (event.dataTransfer) event.dataTransfer.dropEffect = blocked ? 'none' : 'copy';
      showIntent(blocked ? null : next);
    };

    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) showIntent(null);
    };

    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Never let the browser / Electron navigate to the dropped file.
      event.preventDefault();
      reset();
      void handleDrop(event);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', reset);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', reset);
      reset();
    };
  }, [enabled, handleDrop, showIntent]);

  return { intent: enabled ? intent : null };
}
