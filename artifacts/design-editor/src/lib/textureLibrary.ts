/**
 * Texture library — 100% offline.
 *
 * Preset textures are generated procedurally into offscreen <canvas> tiles (no
 * network, no CDN, no bundled binary assets). Custom textures are user images
 * converted locally to data URLs via FileReader, so they survive undo/redo,
 * project saves and Capacitor/APK builds.
 *
 * Preset tiles are RGBA "detail maps": transparent where the texture is neutral,
 * black where it darkens and white where it lightens. That lets one tile behave
 * sensibly under every blend mode (Multiply only shows the dark detail, Screen
 * only the light detail, Overlay / Soft Light show both). Uploaded photos are
 * opaque and blend the classic way.
 */

export type TextureBlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'hard-light';

export const TEXTURE_BLEND_MODES: ReadonlyArray<{
  value: TextureBlendMode;
  label: string;
  /** Canvas 2D globalCompositeOperation value. */
  op: GlobalCompositeOperation;
}> = [
  { value: 'normal', label: 'Normal', op: 'source-over' },
  { value: 'multiply', label: 'Multiply', op: 'multiply' },
  { value: 'screen', label: 'Screen', op: 'screen' },
  { value: 'overlay', label: 'Overlay', op: 'overlay' },
  { value: 'soft-light', label: 'Soft Light', op: 'soft-light' },
  { value: 'hard-light', label: 'Hard Light', op: 'hard-light' },
];

export function blendModeToCompositeOp(mode: TextureBlendMode | undefined): GlobalCompositeOperation {
  return TEXTURE_BLEND_MODES.find((m) => m.value === mode)?.op ?? 'multiply';
}

/** Serialized onto Fabric objects as `_texture`. */
export interface ObjectTexture {
  /** Preset key (see TEXTURE_PRESETS) or 'custom' for an uploaded image. */
  key: string;
  /** Data URL — only present for key === 'custom'. Presets are regenerated from `key`. */
  source?: string;
  /** Blend strength, 0–100. */
  strength: number;
  blend: TextureBlendMode;
  /** Tile scale in percent (100 = natural tile size). */
  scale: number;
}

export const DEFAULT_TEXTURE_STRENGTH = 60;
export const DEFAULT_TEXTURE_BLEND: TextureBlendMode = 'multiply';
export const DEFAULT_TEXTURE_SCALE = 100;

export const TEXTURE_PRESETS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'grit', label: 'Grit' },
  { key: 'canvas', label: 'Canvas' },
  { key: 'halftone', label: 'Halftone' },
  { key: 'noise', label: 'Noise' },
  { key: 'paper', label: 'Paper' },
  { key: 'lines', label: 'Lines' },
  { key: 'dots', label: 'Dots' },
  { key: 'crosshatch', label: 'Crosshatch' },
  { key: 'grid', label: 'Grid' },
];

const TILE = 256;

/* ── Deterministic RNG so a preset looks identical on every device/session ── */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Seamless (wrapping) value noise on a `cells` × `cells` lattice, sampled at x,y in [0, TILE). */
function makeValueNoise(cells: number, rand: () => number) {
  const lattice = new Float32Array(cells * cells);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  return (x: number, y: number) => {
    const gx = (x / TILE) * cells;
    const gy = (y / TILE) * cells;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const xa = ((x0 % cells) + cells) % cells;
    const ya = ((y0 % cells) + cells) % cells;
    const xb = (xa + 1) % cells;
    const yb = (ya + 1) % cells;
    const v00 = lattice[ya * cells + xa];
    const v10 = lattice[ya * cells + xb];
    const v01 = lattice[yb * cells + xa];
    const v11 = lattice[yb * cells + xb];
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  };
}

/** Detail function: returns -1 (darken) … 0 (neutral) … +1 (lighten). */
type DetailFn = (x: number, y: number) => number;

function buildDetailFn(key: string): DetailFn | null {
  switch (key) {
    case 'noise': {
      const rand = mulberry32(1337);
      return () => (rand() * 2 - 1) * 0.6;
    }
    case 'grit': {
      const rand = mulberry32(90210);
      const blobs = makeValueNoise(16, mulberry32(7));
      return (x, y) => {
        let d = (rand() * 2 - 1) * 0.28 + (blobs(x, y) - 0.5) * 0.35;
        const r = rand();
        if (r < 0.014) d = -(0.55 + rand() * 0.45);
        else if (r > 0.992) d = 0.5 + rand() * 0.5;
        return d;
      };
    }
    case 'paper': {
      const rand = mulberry32(424242);
      const o1 = makeValueNoise(8, mulberry32(11));
      const o2 = makeValueNoise(32, mulberry32(12));
      const o3 = makeValueNoise(64, mulberry32(13));
      return (x, y) => {
        const fbm = o1(x, y) * 0.5 + o2(x, y) * 0.3 + o3(x, y) * 0.2;
        return (fbm - 0.5) * 1.1 + (rand() * 2 - 1) * 0.1;
      };
    }
    case 'canvas': {
      const rand = mulberry32(555);
      return (x, y) => {
        // Over/under weave on a 4px thread grid (256 is divisible by 8).
        const cx = Math.floor(x / 4);
        const cy = Math.floor(y / 4);
        const vertical = (cx + cy) % 2 === 0;
        const t = vertical ? ((x % 4) + 0.5) / 4 : ((y % 4) + 0.5) / 4;
        const thread = Math.sin(Math.PI * t); // bright centre, dark edges
        return (thread - 0.62) * 0.95 + (rand() * 2 - 1) * 0.08;
      };
    }
    case 'halftone': {
      // Staggered dot grid, period 16, with a slow periodic size modulation.
      return (x, y) => {
        const row = Math.floor(y / 16);
        const ox = (row % 2) * 8;
        const dx = ((x + 16 - ox) % 16) - 8;
        const dy = (y % 16) - 8;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const radius = 3.2 + 2.2 * (0.5 + 0.5 * Math.sin((2 * Math.PI * y) / TILE));
        return -clamp((radius - dist) / 1.2 + 0.5, 0, 1) * 0.85;
      };
    }
    case 'lines':
      return (_x, y) => -clamp(1.6 - Math.abs(((y + 4) % 8) - 4) * 1.2, 0, 1) * 0.7;
    case 'dots':
      return (x, y) => {
        const dx = (x % 16) - 8;
        const dy = (y % 16) - 8;
        return -clamp(2.6 - Math.sqrt(dx * dx + dy * dy), 0, 1) * 0.75;
      };
    case 'crosshatch':
      return (x, y) => {
        const a = Math.abs(((x + y + 4) % 8) - 4);
        const b = Math.abs(((x - y + TILE + 4) % 8) - 4);
        return -clamp(1.5 - Math.min(a, b), 0, 1) * 0.6;
      };
    case 'grid':
      return (x, y) => {
        const gx = Math.abs(((x + 16) % 32) - 16);
        const gy = Math.abs(((y + 16) % 32) - 16);
        return -clamp(1.2 - Math.min(gx, gy), 0, 1) * 0.65;
      };
    default:
      return null;
  }
}

const presetCanvasCache = new Map<string, HTMLCanvasElement>();
const presetDataUrlCache = new Map<string, string>();

/** Synchronous, cached procedural tile for a preset key. Returns null for unknown keys / no DOM. */
export function getPresetCanvas(key: string): HTMLCanvasElement | null {
  const cached = presetCanvasCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const detail = buildDetailFn(key);
  if (!detail) return null;

  const canvas = document.createElement('canvas');
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(TILE, TILE);
  const px = image.data;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = clamp(detail(x, y), -1, 1);
      const i = (y * TILE + x) * 4;
      const c = d < 0 ? 0 : 255;
      px[i] = c;
      px[i + 1] = c;
      px[i + 2] = c;
      px[i + 3] = Math.round(Math.abs(d) * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  presetCanvasCache.set(key, canvas);
  return canvas;
}

/** Data URL for a preset tile — used by the Studio thumbnails. */
export function getPresetDataUrl(key: string): string {
  const cached = presetDataUrlCache.get(key);
  if (cached) return cached;
  const canvas = getPresetCanvas(key);
  const url = canvas ? canvas.toDataURL('image/png') : '';
  if (url) presetDataUrlCache.set(key, url);
  return url;
}

/* ── Custom (uploaded) textures ── */
const customImageCache = new Map<string, HTMLImageElement>();
const customImageLoading = new Map<string, Array<() => void>>();

/**
 * Returns a decoded image for a custom texture data URL, or null while it is
 * still decoding (in which case `onReady` fires once it is available). Decoded
 * images are cached by source, so history restores render without flicker.
 */
export function getCustomTextureImage(source: string, onReady?: () => void): HTMLImageElement | null {
  const cached = customImageCache.get(source);
  if (cached) {
    customImageCache.delete(source);
    customImageCache.set(source, cached); // most recently used
    return cached;
  }
  if (typeof Image === 'undefined') return null;

  const waiting = customImageLoading.get(source);
  if (waiting) {
    if (onReady) waiting.push(onReady);
    return null;
  }
  const callbacks: Array<() => void> = onReady ? [onReady] : [];
  customImageLoading.set(source, callbacks);
  const img = new Image();
  img.onload = () => {
    customImageCache.set(source, img);
    // ponytail: fixed LRU cap; raise it if a design uses more than 12 uploaded textures at once.
    while (customImageCache.size > 12) customImageCache.delete(customImageCache.keys().next().value!);
    customImageLoading.delete(source);
    callbacks.forEach((cb) => cb());
  };
  img.onerror = () => {
    customImageLoading.delete(source);
  };
  img.src = source;
  return null;
}

/** Resolve the pixel source to paint for a texture, or null if it is not ready. */
export function resolveTextureSource(texture: ObjectTexture, onReady?: () => void): CanvasImageSource | null {
  if (texture.key === 'custom') {
    return texture.source ? getCustomTextureImage(texture.source, onReady) : null;
  }
  return getPresetCanvas(texture.key);
}

/** Natural pixel width of a texture's tile (used for scale math). */
export function getTextureNaturalWidth(texture: ObjectTexture): number {
  if (texture.key === 'custom') {
    const img = texture.source ? customImageCache.get(texture.source) : undefined;
    return img?.naturalWidth || TILE;
  }
  return TILE;
}

const MAX_CUSTOM_TEXTURE_SIDE = 1024;

/**
 * Read a user-picked image fully offline (FileReader → Image → downscaled
 * canvas → data URL). Works with the Android WebView file picker used by the
 * Capacitor APK, desktop browsers and mobile browsers alike.
 */
export interface LoadedTextureFile {
  dataUrl: string;
  width: number;
  height: number;
}

export function fileToTextureDataUrl(file: File, maxSide = MAX_CUSTOM_TEXTURE_SIDE): Promise<LoadedTextureFile> {
  return new Promise((resolve, reject) => {
    if (file.type && !file.type.startsWith('image/')) {
      reject(new Error('Please choose an image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      if (!raw) {
        reject(new Error('Could not read that file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('That image could not be decoded.'));
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error('That image has no pixels.'));
          return;
        }
        const ratio = Math.min(1, maxSide / Math.max(w, h));
        const outW = Math.max(1, Math.round(w * ratio));
        const outH = Math.max(1, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is not available.'));
          return;
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        // Keep transparency for PNG/WebP/GIF/SVG; use JPEG for photos to keep project files small.
        const keepAlpha = /png|webp|gif|svg/i.test(file.type);
        resolve({
          dataUrl: keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9),
          width: outW,
          height: outH,
        });
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}
