/**
 * `.spx` — Spiexel's portable project format (a ZIP container).
 *
 *   project.json   manifest + Fabric canvas state
 *   preview.png    thumbnail
 *   assets/        every embedded image / mask / texture as a binary file
 *   fonts/         custom (user-uploaded) fonts the design uses
 *
 * This module only packs and unpacks bytes. It never touches the editor,
 * storage or the file system (see spxPlatform.ts and useSpxProject.ts).
 */

export const SPX_APP = 'spiexel';
export const SPX_SCHEMA_VERSION = 1;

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
  /** Editor background configuration (solid / gradient / transparent). */
  background: unknown;
  canvasData: object;
  previewDataUrl: string;
  /** All locally stored custom fonts; only the ones the design uses are packed. */
  fonts: SpxFont[];
}

export interface SpxContents {
  name: string;
  width: number;
  height: number;
  background: unknown;
  canvasData: Record<string, unknown>;
  previewDataUrl: string;
  fonts: SpxFont[];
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

  const canvasData = (await mapStrings(input.canvasData, extract)) as Json;
  const background = await mapStrings(input.background, extract);

  const used = usedFontFamilies(input.canvasData);
  const fonts = input.fonts
    .filter((font) => used.has(font.name))
    .map((font, index) => {
      const ext = /^(ttf|otf|woff2?)$/i.test(font.ext ?? '') ? font.ext!.toLowerCase() : 'ttf';
      const file = `fonts/font-${index + 1}.${ext}`;
      zip.file(file, new Uint8Array(font.data));
      return { name: font.name, file, ext };
    });

  const preview = DATA_URL.exec(input.previewDataUrl);
  if (preview) zip.file('preview.png', input.previewDataUrl.slice(preview[0].length), { base64: true });

  zip.file(
    'project.json',
    JSON.stringify({
      app: SPX_APP,
      schemaVersion: SPX_SCHEMA_VERSION,
      name: input.name,
      width: input.width,
      height: input.height,
      background,
      canvasData,
      layerMetadata: layerMetadata((input.canvasData as Json).objects),
      exportedAt: new Date().toISOString(),
      assets,
      fonts,
    }),
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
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
  const { width, height, canvasData } = manifest;
  const validSide = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= MAX_SIDE;
  if (!validSide(width) || !validSide(height)) throw invalid('the canvas size is invalid.');
  if (!isRecord(canvasData) || !Array.isArray(canvasData.objects)) throw invalid('the canvas data is missing.');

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

  const preview = zip.file('preview.png');
  return {
    name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim().slice(0, 200) : 'Imported Design',
    width: Math.round(width),
    height: Math.round(height),
    background: await mapStrings(manifest.background, restore),
    canvasData: (await mapStrings(canvasData, restore)) as Json,
    previewDataUrl: preview ? `data:image/png;base64,${await preview.async('base64')}` : '',
    fonts,
  };
}
