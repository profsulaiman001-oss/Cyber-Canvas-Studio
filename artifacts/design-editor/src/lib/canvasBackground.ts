import type { CanvasBgConfig } from '@/store/editorStore';

export const TRANSPARENT_CHECKERBOARD_BACKGROUND =
  'repeating-conic-gradient(#e0e0e0 0% 25%, #ffffff 0% 50%) 0 0 / 24px 24px';

export function repaintCanvasSurface(surface: HTMLElement | null): void {
  if (!surface?.isConnected) return;
  const background = surface.style.background;
  if (!background) return;

  // Force the browser to rebuild the CSS background layer after WebView resume.
  try {
    surface.style.background = 'transparent';
    void surface.offsetHeight;
  } finally {
    surface.style.background = background;
  }
}

/* ─── Image / texture backgrounds ─── */


export type CanvasBgFit = 'cover' | 'contain';

/** File types the "Upload / Pick Image From Device" button accepts. */
export const BACKGROUND_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

/** Longest side (px) of an uploaded background; larger photos are downscaled once. */
export const BACKGROUND_IMAGE_MAX_SIDE = 2048;

/** Marker value stored on the artboard image for a device-picked (non-preset) photo. */
export const UPLOADED_BG_ID = 'upload';

export function isSupportedBackgroundFile(file: File): boolean {
  if (/^image\/(jpeg|png|webp)$/i.test(file.type)) return true;
  // Some Android pickers hand back an empty MIME type; fall back to the extension.
  return !file.type && /\.(jpe?g|png|webp)$/i.test(file.name);
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That image could not be opened.'));
    img.src = src;
  });
}

/**
 * Scale + position that make an image of `iw`x`ih` fill (`cover`, cropped) or sit
 * inside (`contain`, letterboxed) an artboard of `w`x`h`, centred.
 */
export function computeBackgroundFit(iw: number, ih: number, w: number, h: number, fit: CanvasBgFit) {
  const sx = w / Math.max(1, iw);
  const sy = h / Math.max(1, ih);
  const scale = fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy);
  return { scale, left: w / 2, top: h / 2 };
}

/** True when the image has any visibly transparent pixel (sampled on a small copy). */
function hasTransparency(img: CanvasImageSource, width: number, height: number): boolean {
  const probe = document.createElement('canvas');
  const k = Math.min(1, 96 / Math.max(width, height));
  probe.width = Math.max(1, Math.round(width * k));
  probe.height = Math.max(1, Math.round(height * k));
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, probe.width, probe.height);
  const data = ctx.getImageData(0, 0, probe.width, probe.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

export interface PreparedBackgroundImage {
  dataUrl: string;
  width: number;
  height: number;
  name: string;
}

/**
 * Decodes a photo / wallpaper picked from the device and returns a data URL no
 * larger than 2048px on its longest side. Opaque photos become JPEG (small, fast
 * to save in `.spx` and undo history); PNG / WebP with real transparency stay PNG.
 */
export async function prepareBackgroundImage(file: File): Promise<PreparedBackgroundImage> {
  if (!isSupportedBackgroundFile(file)) throw new Error('Please choose a JPG, PNG or WebP image.');
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    if (!nw || !nh) throw new Error('That image could not be opened.');
    const k = Math.min(1, BACKGROUND_IMAGE_MAX_SIDE / Math.max(nw, nh));
    const width = Math.max(1, Math.round(nw * k));
    const height = Math.max(1, Math.round(nh * k));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This device could not process the image.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    const mayHaveAlpha = /png|webp/i.test(file.type) || /\.(png|webp)$/i.test(file.name);
    const keepAlpha = mayHaveAlpha && hasTransparency(canvas, width, height);
    const dataUrl = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Photo';
    return { dataUrl, width, height, name };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Serialized artboard image info (Fabric `backgroundImage` + editor markers), if any. */
export function readBackgroundImageMeta(json: unknown): { id: string; fit: CanvasBgFit } | null {
  if (typeof json !== 'object' || json === null) return null;
  const image = (json as { backgroundImage?: unknown }).backgroundImage;
  if (typeof image !== 'object' || image === null) return null;
  const meta = image as { _bgImageId?: unknown; _bgFit?: unknown };
  return {
    id: typeof meta._bgImageId === 'string' && meta._bgImageId ? meta._bgImageId : UPLOADED_BG_ID,
    fit: meta._bgFit === 'contain' ? 'contain' : 'cover',
  };
}

/**
 * Brings an editor background config in line with what a serialized canvas
 * really paints. An artboard image always wins: the colour / gradient fields
 * of `config` are kept so switching back to Solid or Gradient restores them.
 * Returns null when the canvas paints something `config` cannot describe.
 */
export function resolveCanvasBackground(config: CanvasBgConfig, canvasJson: unknown): CanvasBgConfig | null {
  const painted = typeof canvasJson === 'object' && canvasJson !== null
    ? (canvasJson as { background?: unknown }).background
    : undefined;
  const image = readBackgroundImageMeta(canvasJson);
  if (image) {
    return {
      ...config,
      type: 'image',
      color: typeof painted === 'string' && painted ? painted : config.color,
      imageId: image.id,
      imageFit: image.fit,
    };
  }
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
