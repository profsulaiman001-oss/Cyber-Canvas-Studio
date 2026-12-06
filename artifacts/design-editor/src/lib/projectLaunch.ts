import { blankCanvasJSON, createProject, type Project } from '@/hooks/useProjects';
import {
  blankPreviewDataUrl,
  buildTemplateCanvasJSON,
  templatePreviewDataUrl,
  type StarterTemplate,
} from '@/data/templates';
import { clampCanvasDimension } from '@/lib/appSettings';

/** Create + persist a blank design of the given pixel size. */
export async function createBlankProject(width: number, height: number): Promise<Project> {
  const w = clampCanvasDimension(width);
  const h = clampCanvasDimension(height);
  return createProject({
    name: 'Untitled Design',
    canvasJSON: blankCanvasJSON('#ffffff'),
    thumbnail: blankPreviewDataUrl(w, h, '#ffffff'),
    canvasWidth: w,
    canvasHeight: h,
  });
}

/** Instantiate a template as a new, independent project. The template itself is never modified. */
export async function createProjectFromTemplate(template: StarterTemplate): Promise<Project> {
  return createProject({
    name: template.name,
    canvasJSON: buildTemplateCanvasJSON(template),
    thumbnail: templatePreviewDataUrl(template),
    canvasWidth: template.width,
    canvasHeight: template.height,
  });
}
