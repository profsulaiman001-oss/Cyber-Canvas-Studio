/**
 * Custom font persistence. One record per font, so every write stays small.
 * localforage (IndexedDB) backs web, Electron and Capacitor alike.
 */
import localforage from 'localforage';

/** Old single-array key; read once and split into per-font records. */
const LEGACY_KEY = 'spiexel_custom_fonts';
const PREFIX = 'spiexel_font:';

export interface StoredFont {
  name: string;
  data: ArrayBuffer;
  ext?: string;
}

let queue: Promise<unknown> = Promise.resolve();
/** Serialise operations that read the library and then change it. */
export function withFontLock<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

let migration: Promise<void> | null = null;
function migrate(): Promise<void> {
  migration ??= (async () => {
    const legacy = await localforage.getItem<StoredFont[]>(LEGACY_KEY);
    if (!legacy) return;
    for (const font of legacy) {
      if ((await localforage.getItem(PREFIX + font.name)) === null) {
        await localforage.setItem(PREFIX + font.name, font);
      }
    }
    // Only reached once every record is safely written.
    await localforage.removeItem(LEGACY_KEY);
  })().catch(() => {
    migration = null; // e.g. storage full: keep the old array and try again later
  });
  return migration;
}

export async function getStoredFonts(): Promise<StoredFont[]> {
  await migrate();
  const fonts = new Map<string, StoredFont>();
  for (const font of (await localforage.getItem<StoredFont[]>(LEGACY_KEY)) || []) {
    fonts.set(font.name, font);
  }
  for (const key of await localforage.keys()) {
    if (!key.startsWith(PREFIX)) continue;
    const font = await localforage.getItem<StoredFont>(key);
    if (font) fonts.set(font.name, font);
  }
  return [...fonts.values()];
}

export async function putStoredFont(font: StoredFont): Promise<void> {
  await localforage.setItem(PREFIX + font.name, font);
}

export async function deleteStoredFont(name: string): Promise<void> {
  await localforage.removeItem(PREFIX + name);
  const legacy = await localforage.getItem<StoredFont[]>(LEGACY_KEY);
  if (legacy) await localforage.setItem(LEGACY_KEY, legacy.filter((f) => f.name !== name));
}
