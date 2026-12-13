import { StaticCanvas } from 'fabric';
import { install3DRenderHooks } from '@/hooks/useFabricCanvas';
import type { Project } from '@/hooks/useProjects';

/**
 * Renders a saved project to a data URL on a detached, off-screen canvas.
 * The live editor canvas, selection, viewport and undo history are never touched.
 */
export async function renderProjectToDataUrl(
  project: Pick<Project, 'canvasJSON' | 'canvasWidth' | 'canvasHeight'>,
  format: 'png' | 'jpeg' | 'webp',
  quality: number,
  multiplier: number,
): Promise<string> {
  const width = Math.max(1, Math.round(project.canvasWidth));
  const height = Math.max(1, Math.round(project.canvasHeight));
  const element = document.createElement('canvas');
  const canvas = new StaticCanvas(element, {
    width,
    height,
    enableRetinaScaling: false,
    renderOnAddRemove: false,
  });
  try {
    await canvas.loadFromJSON(project.canvasJSON);
    install3DRenderHooks(canvas.getObjects());
    canvas.renderAll();
    return canvas.toDataURL({ format, quality, multiplier, left: 0, top: 0, width, height });
  } finally {
    await canvas.dispose();
  }
}

export interface RenderPageOptions {
  format: 'png' | 'jpeg' | 'webp';
  quality: number;
  multiplier: number;
  /** Drop the page background (ignored for JPEG, which has no alpha). */
  transparent?: boolean;
}

/**
 * Renders one page's canvas JSON offscreen (multi-page export and page
 * thumbnails). The editor canvas is never touched, so any page can be rendered
 * while another one is open.
 */
export async function renderPageToDataUrl(
  canvasJSON: object,
  width: number,
  height: number,
  options: RenderPageOptions,
): Promise<string> {
  const { spxPages: _pages, ...page } = canvasJSON as Record<string, unknown>;
  void _pages;
  if (options.transparent && options.format !== 'jpeg') {
    page.background = '';
    // The artboard image is part of the background, so a transparent export drops it too.
    delete page.backgroundImage;
  }
  else if (options.format === 'jpeg' && !page.background) page.background = '#ffffff';
  return renderProjectToDataUrl(
    { canvasJSON: page, canvasWidth: width, canvasHeight: height },
    options.format,
    options.quality,
    options.multiplier,
  );
}
