import { normalizeTransition } from '@/lib/transitions';
/**
 * `.spx` — Spiexel's portable project format (a ZIP container).
 *
 *   project.json   manifest + Fabric canvas state (`canvasData` for a single
 *                  page, `pages` + `activePageIndex` for multi-page designs;
 *                  older single-page files are wrapped into one page on read)
 *   preview.png    thumbnail
 *   assets/        every embedded image / mask / texture as a binary file
 *   assets/audio/  the project's optional audio track (only when one is attached;
 *                  its name / volume / startOffset / muted / duration are in the
 *                  manifest's `audio` entry, absent for projects without audio)
 *   fonts/         custom (user-uploaded) fonts the design uses
 *
 * This module only packs and unpacks bytes. It never touches the editor,
 * storage or the file system (see spxPlatform.ts and useSpxProject.ts).
 */

import {
  MAX_PAGES,
  autoPageName,
  isBgConfig,
  newPageId,
  readStoredPages,
  stripStoredPages,
  PAGES_KEY,
  type DesignPage,
} from '@/lib/pages';
import {
  DEFAULT_DPI,
  DEFAULT_UNIT,
  attachStoredUnits,
  isCanvasUnit,
  normalizeDpi,
  readStoredUnits,
  stripStoredUnits,
  type CanvasUnit,
} from '@/lib/units';
import type JSZipInstance from 'jszip';
import { normalizePageDuration } from '@/lib/animation';
import {
  AUDIO_MAX_BYTES,
  attachStoredAudio,
  audioExtensionForMime,
  audioMimeFor,
  clampOffset,
  clampVolume,
  readStoredAudio,
  stripStoredAudio,
  type StoredAudio,
} from '@/lib/audioStored';

export const SPX_APP = 'spiexel';
/** Highest schema this build can read. Single-page projects are still written as 1. */
export const SPX_SCHEMA_VERSION = 2;


const ASSET_REF = 'spx-asset:';
const MAX_SIDE = 20000;
/** Strings under these keys are user content, never asset references. */
const TEXT_KEYS = new Set(['text', 'typographyOriginalText', 'name', '_name']);
/** Keys whose non-data URLs (blob:, http:, relative) must be pulled into the archive. */
const URL_KEYS = new Set(['src', 'source']);
const DATA_URL = /^data:([\w.+-]+\/[\w.+-]+)?((?:;[^;,]*)*),/;
const EXTERNAL_URL = /^(blob:|https?:|file:|\.{0,2}\/)/i;

export interface SpxFont {
  name: string;
  data: ArrayBuffer;
  ext?: string;
}

export interface SpxLayerMeta {
  id: string | null;
  name: string | null;
  type: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  children?: SpxLayerMeta[];
}

export interface SpxBuildInput {
  name: string;
  width: number;
  height: number;
  /**
   * Document display unit + DPI (layer geometry stays in px). Optional: when
   * omitted they are read from the canvas JSON's `spxUnits` block.
   */
  unit?: CanvasUnit;
  dpi?: number;
  /** Editor background configuration (solid / gradient / transparent). */
  background: unknown;
  /**
   * The active page's canvas. For a multi-page design it carries the extra
   * pages in its `spxPages` block (see lib/pages.ts), or pass `pages` directly.
   */
  canvasData: object;
  pages?: DesignPage[];
  activePageIndex?: number;
  previewDataUrl: string;
  /** All locally stored custom fonts; only the ones the design uses are packed. */
  fonts: SpxFont[];
  notes?: string;
  /** Creator details from Settings → Creator Profile (optional, display only). */
  author?: { name?: string; studio?: string };
}

export interface SpxContents {
  name: string;
  width: number;
  height: number;
  /** Document display unit + DPI (px / 300 for files that predate them). */
  unit: CanvasUnit;
  dpi: number;
  background: unknown;
  /** Active page's canvas; carries `spxPages` (several pages) and `spxUnits` (non-default unit/DPI). */
  canvasData: Record<string, unknown>;
  /** Every page (a legacy single-canvas file yields exactly one). */
  pages: DesignPage[];
  activePageIndex: number;
  previewDataUrl: string;
  fonts: SpxFont[];
  notes?: string;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function loadZip() {
  // Loaded on demand so JSZip stays out of the start-up bundle.
  return (await import('jszip')).default;
}

/** Cross-platform safe file name (without extension). Keeps non-Latin letters. */
export function sanitizeSpxName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.spx$/i, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim();
  if (!cleaned) return 'spiexel-project';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned;
}

function extensionFor(mime: string): string {
  const sub = mime.split('/')[1] || 'bin';
  if (sub === 'jpeg') return 'jpg';
  if (sub === 'svg+xml') return 'svg';
  return sub.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
}

async function mapStrings(
  value: unknown,
  fn: (text: string, key: string) => Promise<string>,
  key = '',
): Promise<unknown> {
  if (typeof value === 'string') return fn(value, key);
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) out.push(await mapStrings(item, fn, key));
    return out;
  }
  if (isRecord(value)) {
    const out: Json = {};
    for (const [k, v] of Object.entries(value)) out[k] = await mapStrings(v, fn, k);
    return out;
  }
  return value;
}

async function urlToDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

function layerMetadata(objects: unknown): SpxLayerMeta[] {
  if (!Array.isArray(objects)) return [];
  return objects.filter(isRecord).map((o) => {
    const id = o._uid ?? o.id;
    const name = o._name ?? o.name;
    const meta: SpxLayerMeta = {
      id: typeof id === 'string' ? id : null,
      name: typeof name === 'string' ? name : null,
      type: String(o.type ?? 'object'),
      visible: o.visible !== false,
      locked: o.lockMovementX === true,
      opacity: typeof o.opacity === 'number' ? o.opacity : 1,
    };
    if (Array.isArray(o.objects)) meta.children = layerMetadata(o.objects);
    return meta;
  });
}

function usedFontFamilies(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => usedFontFamilies(v, found));
  else if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'fontFamily' && typeof v === 'string') found.add(v);
      else usedFontFamilies(v, found);
    }
  }
  return found;
}

/** Strip characters that could break out of the generated @font-face rule. */
export function safeFontName(name: string): string {
  return name.replace(/['"\\{};<>\r\n]/g, '').trim().slice(0, 100) || 'Custom Font';
}

/** Rewrite fontFamily values (used when an imported font name collides). */
export function renameFontFamilies(value: unknown, renames: Map<string, string>): unknown {
  if (Array.isArray(value)) return value.map((v) => renameFontFamilies(v, renames));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === 'fontFamily' && typeof v === 'string' ? (renames.get(v) ?? v) : renameFontFamilies(v, renames),
    ]),
  );
}

export async function buildSpx(input: SpxBuildInput): Promise<Uint8Array> {
  const JSZip = await loadZip();
  const zip = new JSZip();
  const assets: Record<string, string> = {}; // path -> mime
  const refs = new Map<string, string>(); // data URL -> ref (de-duplicates)

  const extract = async (text: string, key: string): Promise<string> => {
    if (TEXT_KEYS.has(key)) return text;
    let dataUrl = text;
    if (URL_KEYS.has(key) && EXTERNAL_URL.test(text)) {
      try {
        dataUrl = await urlToDataUrl(text);
      } catch {
        throw new Error('An image in this design could not be read, so it cannot be packaged.');
      }
    }
    const match = DATA_URL.exec(dataUrl);
    if (!match) return text;
    const known = refs.get(dataUrl);
    if (known) return known;

    const mime = match[1] || 'application/octet-stream';
    const path = `assets/asset-${refs.size + 1}.${extensionFor(mime)}`;
    const payload = dataUrl.slice(match[0].length);
    if (/;base64$/i.test(match[2])) zip.file(path, payload, { base64: true });
    else zip.file(path, decodeURIComponent(payload));
    assets[path] = mime;
    const ref = ASSET_REF + path;
    refs.set(dataUrl, ref);
    return ref;
  };

  // Normalise to an ordered page list (a single canvas is one page).
  const stored = input.pages ? null : readStoredPages(input.canvasData);
  // The audio track rides in the canvas JSON as `spxAudio`; it is packed as its own file below,
  // never as an embedded image asset, so it is removed from every canvas that is written.
  const storedAudio = readStoredAudio(input.canvasData);
  const mainCanvas = stripStoredAudio(stripStoredUnits(stripStoredPages(input.canvasData))) as Json;
  const fromJson = readStoredUnits(input.canvasData);
  const unit: CanvasUnit = input.unit ?? fromJson?.unit ?? DEFAULT_UNIT;
  const dpi = normalizeDpi(input.dpi ?? fromJson?.dpi ?? DEFAULT_DPI);
  let pageList: DesignPage[];
  let activeIndex = 0;
  if (input.pages && input.pages.length > 0) {
    pageList = input.pages.slice(0, MAX_PAGES);
    activeIndex = Math.max(0, Math.min(pageList.length - 1, input.activePageIndex ?? 0));
  } else if (stored && stored.pages.length > 1) {
    activeIndex = stored.activePageIndex;
    pageList = stored.pages.map((page, index) => {
      const data = index === activeIndex ? mainCanvas : page.canvasData;
      if (!data) throw new Error(`Page ${index + 1} has no data, so the project cannot be packaged.`);
      return {
        id: page.id,
        name: page.name,
        background: index === activeIndex ? (isBgConfig(input.background) ? input.background : page.background) : page.background,
        canvasData: data,
        thumbnailUrl: page.thumbnailUrl,
        duration: page.duration,
        transition: page.transition,
      };
    });
  } else {
    pageList = [];
  }
  const multi = pageList.length > 1;

  // Every embedded image of every page goes through the same extractor, so
  // identical images are stored once in assets/ no matter how many pages use them.
  let canvasData: Json | undefined;
  let pages: unknown[] | undefined;
  if (multi) {
    pages = (await mapStrings(
      pageList.map((page) => ({
        id: page.id,
        name: page.name,
        background: page.background,
        thumbnailUrl: page.thumbnailUrl,
        canvasData: stripStoredAudio(stripStoredUnits(stripStoredPages(page.canvasData))),
        ...(page.duration !== undefined ? { duration: page.duration } : {}),
        ...(page.transition ? { transition: page.transition } : {}),
      })),
      extract,
    )) as unknown[];
  } else {
    canvasData = (await mapStrings(stripStoredUnits(pageList[0]?.canvasData ?? mainCanvas), extract)) as Json;
  }
  const background = await mapStrings(input.background, extract);

  const used = usedFontFamilies(multi ? pageList.map((p) => p.canvasData) : (pageList[0]?.canvasData ?? mainCanvas));
  const fonts = input.fonts
    .filter((font) => used.has(font.name))
    .map((font, index) => {
      const ext = /^(ttf|otf|woff2?)$/i.test(font.ext ?? '') ? font.ext!.toLowerCase() : 'ttf';
      const file = `fonts/font-${index + 1}.${ext}`;
      zip.file(file, new Uint8Array(font.data));
      return { name: font.name, file, ext };
    });

  // Optional audio track: stored as-is (already compressed), metadata in the manifest.
  let audioEntry: Json | null = null;
  const audioData = storedAudio ? DATA_URL.exec(storedAudio.data) : null;
  if (storedAudio && audioData) {
    const ext = audioExtensionForMime(storedAudio.mime, storedAudio.name);
    const file = `assets/audio/track.${ext}`;
    zip.file(file, storedAudio.data.slice(audioData[0].length), { base64: true, compression: 'STORE' });
    audioEntry = {
      file,
      name: storedAudio.name,
      mime: storedAudio.mime,
      volume: storedAudio.volume,
      startOffset: storedAudio.startOffset,
      muted: storedAudio.muted,
      duration: storedAudio.duration,
    };
  }

  const preview = DATA_URL.exec(input.previewDataUrl);
  if (preview) zip.file('preview.png', input.previewDataUrl.slice(preview[0].length), { base64: true });

  zip.file(
    'project.json',
    JSON.stringify({
      app: SPX_APP,
      // Single-page files stay readable by older Spiexel builds.
      schemaVersion: multi ? 2 : 1,
      name: input.name,
      width: input.width,
      height: input.height,
      unit,
      dpi,
      background,
      ...(multi ? { pages, activePageIndex: activeIndex } : { canvasData }),
      layerMetadata: layerMetadata((pageList[activeIndex]?.canvasData ?? mainCanvas).objects),
      exportedAt: new Date().toISOString(),
      ...(input.notes ? { notes: input.notes } : {}),
      ...(input.author && (input.author.name || input.author.studio)
        ? { author: { ...(input.author.name ? { name: input.author.name.slice(0, 80) } : {}), ...(input.author.studio ? { studio: input.author.studio.slice(0, 80) } : {}) } }
        : {}),
      assets,
      fonts,
      ...(audioEntry ? { audio: audioEntry } : {}),
    }),
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

/**
 * Reads the optional `audio` manifest entry. A project whose audio is missing or
 * unreadable still opens: it simply has no audio, so older / hand-edited files never fail.
 */
async function readAudioEntry(zip: JSZipInstance, entry: unknown): Promise<StoredAudio | null> {
  if (!isRecord(entry) || typeof entry.file !== 'string') return null;
  if (!/^assets\/audio\/[\w.-]+$/.test(entry.file) || entry.file.includes('..')) return null;
  const file = zip.file(entry.file);
  if (!file) return null;
  try {
    const base64 = await file.async('base64');
    // base64 is ~4/3 of the byte size
    if (base64.length > Math.ceil((AUDIO_MAX_BYTES * 4) / 3) + 16) return null;
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 200) : 'Audio';
    const mime = typeof entry.mime === 'string' && /^audio\/[\w.+-]+$/i.test(entry.mime)
      ? entry.mime.toLowerCase()
      : audioMimeFor(entry.file);
    const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
    return {
      v: 1,
      name,
      mime,
      volume: clampVolume(num(entry.volume, 1)),
      startOffset: clampOffset(num(entry.startOffset, 0)),
      muted: entry.muted === true,
      duration: Math.max(0, num(entry.duration, 0)),
      data: `data:${mime};base64,${base64}`,
    };
  } catch {
    return null;
  }
}

/** Validate and unpack a `.spx` file. Throws a user-readable Error; changes nothing. */
export async function readSpx(bytes: ArrayBuffer | Uint8Array): Promise<SpxContents> {
  const JSZip = await loadZip();
  const invalid = (why: string) => new Error(`Not a valid Spiexel project: ${why}`);

  const zip = await JSZip.loadAsync(bytes).catch(() => {
    throw invalid('the file is not a .spx archive or is damaged.');
  });
  const manifestFile = zip.file('project.json');
  if (!manifestFile) throw invalid('project.json is missing.');

  let manifest: unknown;
  try {
    manifest = JSON.parse(await manifestFile.async('string'));
  } catch {
    throw invalid('project.json is unreadable.');
  }
  if (!isRecord(manifest) || manifest.app !== SPX_APP) throw invalid('it was not created by Spiexel.');
  const version = manifest.schemaVersion;
  if (typeof version !== 'number' || version < 1) throw invalid('the schema version is missing.');
  if (version > SPX_SCHEMA_VERSION) {
    throw new Error('This project was made with a newer version of Spiexel. Please update the app.');
  }
  const { width, height } = manifest;
  const validSide = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= MAX_SIDE;
  if (!validSide(width) || !validSide(height)) throw invalid('the canvas size is invalid.');
  const rawPages = Array.isArray(manifest.pages) ? manifest.pages : null;
  if (rawPages) {
    if (rawPages.length === 0 || !rawPages.every((p) => isRecord(p) && isRecord(p.canvasData) && Array.isArray(p.canvasData.objects))) {
      throw invalid('the page data is missing.');
    }
  } else if (!isRecord(manifest.canvasData) || !Array.isArray(manifest.canvasData.objects)) {
    throw invalid('the canvas data is missing.');
  }

  const assets = isRecord(manifest.assets) ? manifest.assets : {};
  const restored = new Map<string, string>();
  const restore = async (text: string, key: string): Promise<string> => {
    if (TEXT_KEYS.has(key) || !text.startsWith(ASSET_REF)) return text;
    const path = text.slice(ASSET_REF.length);
    let dataUrl = restored.get(path);
    if (!dataUrl) {
      const file = path.startsWith('assets/') ? zip.file(path) : null;
      const mime = assets[path];
      if (!file || typeof mime !== 'string') throw invalid(`an asset is missing (${path}).`);
      dataUrl = `data:${mime};base64,${await file.async('base64')}`;
      restored.set(path, dataUrl);
    }
    return dataUrl;
  };

  const fonts: SpxFont[] = [];
  for (const entry of Array.isArray(manifest.fonts) ? manifest.fonts : []) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.file !== 'string') continue;
    const file = entry.file.startsWith('fonts/') ? zip.file(entry.file) : null;
    if (!file) throw invalid(`a font is missing (${entry.name}).`);
    fonts.push({
      name: entry.name,
      data: await file.async('arraybuffer'),
      ext: typeof entry.ext === 'string' ? entry.ext : 'ttf',
    });
  }

  // Older single-canvas files become a one-page project.
  const legacyBackground = await mapStrings(manifest.background, restore);
  const restoredPages: DesignPage[] = [];
  const source = rawPages ?? [{ canvasData: manifest.canvasData, background: manifest.background }];
  const seenIds = new Set<string>();
  for (const [index, entry] of source.slice(0, MAX_PAGES).entries()) {
    const page = entry as Json;
    let id = typeof page.id === 'string' && page.id ? page.id : newPageId();
    if (seenIds.has(id)) id = newPageId();
    seenIds.add(id);
    const bg = await mapStrings(page.background, restore);
    restoredPages.push({
      id,
      name: typeof page.name === 'string' && page.name.trim() ? page.name.trim().slice(0, 80) : autoPageName(index),
      background: isBgConfig(bg) ? bg : null,
      canvasData: (await mapStrings(page.canvasData, restore)) as Json,
      thumbnailUrl: typeof page.thumbnailUrl === 'string' && page.thumbnailUrl
        ? (await restore(page.thumbnailUrl, 'thumbnailUrl'))
        : undefined,
      // Optional playback length (Animation Studio); files without it use the 3.0s default.
      duration: typeof page.duration === 'number' ? normalizePageDuration(page.duration) : undefined,
      transition: normalizeTransition(page.transition),
    });
  }
  const activeRaw = typeof manifest.activePageIndex === 'number' ? Math.round(manifest.activePageIndex) : 0;
  const activePageIndex = Math.max(0, Math.min(restoredPages.length - 1, activeRaw));
  const active = restoredPages[activePageIndex];
  const activeCanvas = stripStoredPages(active.canvasData) as Json;
  const canvasData = restoredPages.length > 1
    ? {
        ...activeCanvas,
        [PAGES_KEY]: {
          v: 1,
          activePageIndex,
          pages: restoredPages.map((page, index) => ({
            id: page.id,
            name: page.name,
            background: page.background,
            thumbnailUrl: page.thumbnailUrl,
            canvasData: index === activePageIndex ? null : stripStoredPages(page.canvasData),
            ...(page.duration !== undefined ? { duration: page.duration } : {}),
            ...(page.transition ? { transition: page.transition } : {}),
          })),
        },
      }
    : activeCanvas;

  // Optional, additive manifest fields: files that predate them open as px.
  const unit: CanvasUnit = isCanvasUnit(manifest.unit) ? manifest.unit : DEFAULT_UNIT;
  const dpi = normalizeDpi(manifest.dpi ?? DEFAULT_DPI);

  const audio = await readAudioEntry(zip, manifest.audio);

  const preview = zip.file('preview.png');
  return {
    name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim().slice(0, 200) : 'Imported Design',
    width: Math.round(width),
    height: Math.round(height),
    unit,
    dpi,
    background: restoredPages.length > 1 && active.background ? active.background : legacyBackground,
    // Carried inside the canvas JSON so every open/save path restores it (see lib/units.ts).
    // The audio track (if any) rides along the same way, so every open / save path restores it.
    canvasData: attachStoredAudio(attachStoredUnits(canvasData, { unit, dpi }), audio),
    pages: restoredPages,
    activePageIndex,
    ...(typeof manifest.notes === 'string' && manifest.notes ? { notes: manifest.notes.slice(0, 5000) } : {}),
    previewDataUrl: preview ? `data:image/png;base64,${await preview.async('base64')}` : '',
    fonts,
  };
}
