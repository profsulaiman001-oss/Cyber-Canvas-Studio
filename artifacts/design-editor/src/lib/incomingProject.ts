/**
 * Turns an incoming file (a `.spx` project or a photo) into a design that is
 * ready to be stored and opened. Shared by the Home screen and the editor.
 */
import localforage from 'localforage';
import { FONTS_STORE_KEY, injectFontFace, type StoredFont } from '@/components/editor/FontUploader';
import { clampCanvasDimension } from '@/lib/appSettings';
import type { CanvasBgConfig } from '@/store/editorStore';
import { readSpx, renameFontFamilies, safeFontName, type SpxFont } from '@/utils/spxProject';
import { THUMB_LONG_SIDE, THUMB_QUALITY } from '@/lib/thumbnails';

export interface PreparedDesign {
  name: string;
  width: number;
  height: number;
  canvasJSON: Record<string, unknown>;
  thumbnail: string;
  /** Background settings the JSON cannot describe (gradients), or null. */
  canvasBg: Partial<CanvasBgConfig> | null;
  /** Custom fonts installed while preparing; add them to the font list. */
  fonts: string[];
}

/** Longest side of a photo project; larger photos are scaled down to stay editable. */
const MAX_PHOTO_SIDE = 4096;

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
      const scale = Math.min(1, THUMB_LONG_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve('');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', THUMB_QUALITY));
    };
    img.src = dataUrl;
  });
}

/** Validate and unpack a `.spx` file. Throws before anything is stored if it is invalid. */
export async function prepareSpxDesign(bytes: ArrayBuffer | Uint8Array): Promise<PreparedDesign> {
  const spx = await readSpx(bytes);
  const { renames, installed } = await installFonts(spx.fonts);
  const config = spx.background as CanvasBgConfig | null;
  return {
    name: spx.name,
    width: spx.width,
    height: spx.height,
    canvasJSON: renameFontFamilies(spx.canvasData, renames) as Record<string, unknown>,
    thumbnail: await smallThumbnail(spx.previewDataUrl),
    canvasBg: config && Array.isArray(config.gradientStops) ? config : null,
    fonts: installed,
  };
}

function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image format can’t be opened. Try a JPEG or PNG.'));
    img.src = url;
  });
}

/** A new design the size of the photo, with the photo as its only layer. */
export async function preparePhotoDesign(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): Promise<PreparedDesign> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType || 'image/*' }));
  try {
    const img = await decodeImage(url);
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('This image has no readable size.');

    const shrink = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const pixelWidth = Math.max(1, Math.round(img.naturalWidth * shrink));
    const pixelHeight = Math.max(1, Math.round(img.naturalHeight * shrink));
    const raster = document.createElement('canvas');
    raster.width = pixelWidth;
    raster.height = pixelHeight;
    const ctx = raster.getContext('2d');
    if (!ctx) throw new Error('Not enough memory to open this photo.');
    // Re-encoding bakes in the camera's EXIF rotation.
    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);
    const jpeg = /jpe?g/i.test(mimeType) || /\.jpe?g$/i.test(fileName);
    const src = jpeg ? raster.toDataURL('image/jpeg', 0.95) : raster.toDataURL('image/png');

    // The canvas has size limits, so a tiny or very narrow photo is centred in it.
    const width = clampCanvasDimension(pixelWidth);
    const height = clampCanvasDimension(pixelHeight);
    const fit = Math.min(width / pixelWidth, height / pixelHeight);
    const name = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').trim().slice(0, 200) || 'Photo';

    return {
      name,
      width,
      height,
      canvasJSON: {
        version: '7.3.1',
        background: '#ffffff',
        objects: [{
          type: 'Image',
          version: '7.3.1',
          src,
          originX: 'left',
          originY: 'top',
          left: (width - pixelWidth * fit) / 2,
          top: (height - pixelHeight * fit) / 2,
          width: pixelWidth,
          height: pixelHeight,
          scaleX: fit,
          scaleY: fit,
          filters: [],
          _uid: `obj_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          _name: name,
          _isCustomName: false,
          _sourceName: fileName,
        }],
      },
      thumbnail: await smallThumbnail(src),
      canvasBg: { type: 'solid', color: '#ffffff' },
      fonts: [],
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
