import type { Canvas } from 'fabric';

/**
 * Project preview thumbnails.
 *
 * Older builds saved `canvas.toDataURL()` at 200px / quality 0.3 of whatever the
 * editor viewport showed, which was soft on retina screens and could include
 * the pasteboard around the artboard. Thumbnails are now rendered from the
 * artboard rectangle only, flattened on white, at a higher pixel size.
 */

/** Longest side (px) of a saved project thumbnail. Never upscales small canvases. */
export const THUMB_LONG_SIDE = 640;
export const THUMB_QUALITY = 0.86;
/** Bump to re-render stored thumbnails the next time the Home screen opens. */
export const THUMB_VERSION = 2;

/** Render exactly the artboard (whatever the pan / zoom) into a crisp JPEG data URL. */
export function captureArtboardThumbnail(canvas: Canvas, width: number, height: number): string {
  try {
    const zoom = canvas.getZoom() || 1;
    const vp = canvas.viewportTransform ?? [zoom, 0, 0, zoom, 0, 0];
    const target = Math.min(1, THUMB_LONG_SIDE / Math.max(width, height));
    const element = canvas.toCanvasElement(target / zoom, {
      left: vp[4], top: vp[5], width: width * zoom, height: height * zoom,
    });
    const flat = document.createElement('canvas');
    flat.width = element.width;
    flat.height = element.height;
    const ctx = flat.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(element, 0, 0);
    return flat.toDataURL('image/jpeg', THUMB_QUALITY);
  } catch {
    // Last resort: the previous behaviour, but at a usable size.
    return canvas.toDataURL({
      format: 'jpeg',
      quality: THUMB_QUALITY,
      multiplier: Math.min(THUMB_LONG_SIDE / width, THUMB_LONG_SIDE / height),
    });
  }
}
