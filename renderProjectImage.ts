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
