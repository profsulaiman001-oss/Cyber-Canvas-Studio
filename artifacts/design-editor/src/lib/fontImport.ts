/** Bounded font import queue, validation, naming, deduplication and reporting. */
import { getStoredFonts, putStoredFont, withFontLock } from '@/lib/fontStore';
import { safeFontName } from '@/utils/spxProject';

const isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export const FONT_CONCURRENCY = isTouch ? 3 : 4;

export async function runLimited<T>(items: T[], task: (item: T, index: number) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      await Promise.allSettled([task(items[index], index)]);
    }
  };
  await Promise.allSettled(Array.from({ length: Math.min(FONT_CONCURRENCY, items.length) }, worker));
}

/* ---------- FontFace registry ---------- */

const faces = new Map<string, FontFace>();

export function unregisterFont(name: string) {
  const face = faces.get(name);
  if (face) document.fonts.delete(face);
  faces.delete(name);
}

/** Load (which validates) and register a font. Throws if the browser rejects it. */
export async function registerFont(name: string, data: ArrayBuffer) {
  const face = new FontFace(name, data, { display: 'block' });
  await face.load();
  unregisterFont(name);
  document.fonts.add(face);
  faces.set(name, face);
}

/* ---------- validation and naming ---------- */

const SFNT = ['\x00\x01\x00\x00', 'OTTO', 'true'];
const tag = (view: DataView, at: number) =>
  String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));

/** Why a file can never be a usable font, or null if the browser should try it. */
function headerProblem(data: ArrayBuffer): string | null {
  if (data.byteLength === 0) return 'File is empty (0 bytes)';
  if (data.byteLength < 12) return 'File is too small to be a font';
  const magic = tag(new DataView(data), 0);
  if (magic === 'ttcf') return 'Font collections (.ttc) are not supported';
  if (![...SFNT, 'wOFF', 'wOF2'].includes(magic)) return 'Not a font file (unrecognised header)';
  return null;
}

/** A more specific reason once the browser has rejected a font. */
function rejectionReason(data: ArrayBuffer): string {
  const view = new DataView(data);
  if (SFNT.includes(tag(view, 0))) {
    const count = view.getUint16(4);
    for (let i = 0; i < count; i += 1) {
      const at = 12 + i * 16;
      if (at + 16 > data.byteLength || view.getUint32(at + 8) + view.getUint32(at + 12) > data.byteLength) {
        return 'File is truncated or incomplete';
      }
    }
  }
  return 'Corrupt or unsupported font data';
}

/** Read style (subfamily) and PostScript name from a TTF/OTF `name` table. */
function readNames(data: ArrayBuffer): { style?: string; postScript?: string } {
  try {
    const view = new DataView(data);
    if (!SFNT.includes(tag(view, 0))) return {};
    let table = 0;
    for (let i = 0; i < view.getUint16(4); i += 1) {
      if (tag(view, 12 + i * 16) === 'name') table = view.getUint32(12 + i * 16 + 8);
    }
    if (!table) return {};
    const strings = table + view.getUint16(table + 4);
    const found = new Map<number, string>();
    for (let i = 0; i < view.getUint16(table + 2); i += 1) {
      const at = table + 6 + i * 12;
      const platform = view.getUint16(at);
      const id = view.getUint16(at + 6);
      if (![2, 6, 17].includes(id) || (platform !== 3 && platform !== 1)) continue;
      if (platform === 1 && found.has(id)) continue;
      const bytes = new Uint8Array(data, strings + view.getUint16(at + 10), view.getUint16(at + 8));
      let text = '';
      const wide = platform === 3;
      for (let j = 0; j < bytes.length; j += wide ? 2 : 1) {
        text += String.fromCharCode(wide ? (bytes[j] << 8) | bytes[j + 1] : bytes[j]);
      }
      found.set(id, text);
    }
    return { style: found.get(17) || found.get(2), postScript: found.get(6) };
  } catch {
    return {};
  }
}

export function normalizeFontName(raw: string): string {
  return safeFontName(
    raw.normalize('NFC').replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_\s\u0000-\u001f]+/g, ' '),
  );
}

/** Names to try, in order, when the file name is already taken by different bytes. */
function* candidates(base: string, data: ArrayBuffer, ext: string): Generator<string> {
  yield base;
  const { style, postScript } = readNames(data);
  if (style && !/^regular$/i.test(style) && !base.toLowerCase().includes(style.toLowerCase())) {
    yield normalizeFontName(`${base} ${style}`);
  }
  if (postScript) yield normalizeFontName(postScript);
  yield `${base} (${ext.toUpperCase()})`;
  for (let n = 2; ; n += 1) yield `${base} ${n}`;
}

function hashBytes(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return `${bytes.length}:${hash >>> 0}`;
}

/* ---------- report store ---------- */

export interface FontOutcome {
  file: File;
  status: 'imported' | 'duplicate' | 'failed';
  name?: string;
  reason?: string;
}

export interface FontImportState {
  progress: { done: number; total: number } | null;
  /** Set only while there are failures to show. */
  report: FontOutcome[] | null;
  retry: (() => void) | null;
}

let state: FontImportState = { progress: null, report: null, retry: null };
const listeners = new Set<() => void>();
export function setFontImportState(patch: Partial<FontImportState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}
export const getFontImportState = () => state;
export function subscribeFontImport(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/* ---------- import ---------- */

function errorReason(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError') return 'Not enough storage space on this device';
  if (name === 'NotReadableError' || name === 'NotFoundError') return 'File could not be read from the device';
  return (error as Error | null)?.message || 'Unknown error';
}

export function importFonts(files: File[], onReady: (name: string) => void): Promise<FontOutcome[]> {
  return withFontLock(async () => {
    // lower-case name -> content hash (CSS family names are case-insensitive)
    const taken = new Map<string, { name: string; hash: string }>();
    for (const f of await getStoredFonts()) {
      taken.set(f.name.toLowerCase(), { name: f.name, hash: hashBytes(f.data) });
    }
    const results: FontOutcome[] = files.map((file) => ({ file, status: 'failed', reason: 'Not processed' }));
    let done = 0;
    setFontImportState({ progress: { done, total: files.length }, report: null, retry: null });

    await runLimited(files, async (file, index) => {
      let reserved: string | null = null;
      let step: 'read' | 'load' | 'save' = 'read';
      let data: ArrayBuffer | null = null;
      try {
        data = await file.arrayBuffer();
        const problem = headerProblem(data);
        if (problem) throw new Error(problem);
        const ext = file.name.match(/\.(ttf|otf|woff2?)$/i)?.[1].toLowerCase() ?? 'ttf';
        const hash = hashBytes(data);

        // Choose and reserve the name with no await in between (workers share `taken`).
        let name = '';
        let duplicate = false;
        for (const candidate of candidates(normalizeFontName(file.name), data, ext)) {
          const hit = taken.get(candidate.toLowerCase());
          if (hit && hit.hash !== hash) continue;
          duplicate = Boolean(hit);
          name = hit?.name ?? candidate;
          break;
        }
        if (!duplicate) {
          reserved = name.toLowerCase();
          taken.set(reserved, { name, hash });
        }

        step = 'load';
        await registerFont(name, data);
        step = 'save';
        if (!duplicate) await putStoredFont({ name, data, ext });
        onReady(name);
        results[index] = { file, name, status: duplicate ? 'duplicate' : 'imported' };
      } catch (error) {
        if (reserved) {
          unregisterFont(taken.get(reserved)!.name);
          taken.delete(reserved);
        }
        const reason = step === 'load' && data ? rejectionReason(data) : errorReason(error);
        results[index] = { file, status: 'failed', reason };
      } finally {
        setFontImportState({ progress: { done: ++done, total: files.length } });
      }
    });

    setFontImportState({ progress: null });
    return results;
  });
}
