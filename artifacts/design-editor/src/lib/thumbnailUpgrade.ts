import { updateProjectThumbnail, type Project } from '@/hooks/useProjects';
import { renderProjectToDataUrl } from '@/lib/renderProjectImage';
import { THUMB_LONG_SIDE, THUMB_QUALITY, THUMB_VERSION } from '@/lib/thumbnails';

/**
 * Projects saved by older builds carry a soft 200px JPEG, and a cleared
 * thumbnail cache leaves an empty preview; both are re-rendered. SVG starters
 * are already crisp.
 */
export function needsThumbnailUpgrade(project: Project): boolean {
  if (!project.thumbnail) return true;
  return project.thumbVersion !== THUMB_VERSION && project.thumbnail.startsWith('data:image/jpeg');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('thumbnail render failed'));
    img.src = src;
  });
}

/** Off-screen render of a stored project into a crisp, white-flattened JPEG. */
export async function renderCrispThumbnail(project: Project): Promise<string> {
  const scale = Math.min(1, THUMB_LONG_SIDE / Math.max(project.canvasWidth, project.canvasHeight));
  // PNG first so transparent artboards flatten on white instead of black.
  const png = await renderProjectToDataUrl(project, 'png', 1, scale);
  const img = await loadImage(png);
  const flat = document.createElement('canvas');
  flat.width = Math.max(1, img.naturalWidth);
  flat.height = Math.max(1, img.naturalHeight);
  const ctx = flat.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, flat.width, flat.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0);
  return flat.toDataURL('image/jpeg', THUMB_QUALITY);
}

const idle = () =>
  new Promise<void>((resolve) => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(() => resolve(), { timeout: 1500 });
    else setTimeout(resolve, 80);
  });

/**
 * Re-renders a few stale thumbnails one at a time while the Home screen is idle.
 * Project content, names and ordering are never modified; a failure just keeps
 * the existing thumbnail. Returns true when at least one thumbnail changed.
 */
export async function upgradeStaleThumbnails(
  projects: Project[],
  attempted: Set<string>,
  isCancelled: () => boolean,
  limit = 8,
): Promise<boolean> {
  const stale = projects.filter((p) => needsThumbnailUpgrade(p) && !attempted.has(p.id)).slice(0, limit);
  let changed = false;
  for (const project of stale) {
    if (isCancelled()) break;
    attempted.add(project.id);
    try {
      await idle();
      if (isCancelled()) break;
      const thumbnail = await renderCrispThumbnail(project);
      if (isCancelled()) break;
      await updateProjectThumbnail(project.id, thumbnail);
      changed = true;
    } catch { /* keep the existing thumbnail */ }
  }
  return changed;
}
