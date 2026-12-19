import { Capacitor } from '@capacitor/core';
import { recordExport } from './activity';

/**
 * - gallery:  Android photo gallery (Spiexel album)
 * - saved:    written to Documents/Spiexel on Android
 * - share:    handed to the native / browser share sheet
 * - download: normal browser / Electron download
 */
export type ExportOutcome = 'gallery' | 'saved' | 'share' | 'download';

export interface SavedImage {
  outcome: ExportOutcome;
  /** Human-readable destination, e.g. "Documents/Spiexel/design.png". */
  location?: string;
}

const FOLDER = 'Spiexel';
/** Multiple of 3 so every chunk is a clean base64 block. */
const CHUNK_BYTES = 3 * 256 * 1024;
/** Keep the blob URL alive long enough for slow mobile browsers to start the download. */
const REVOKE_DELAY_MS = 60_000;

export function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === 'string' && message) return message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function abortError(message: string): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('The image could not be read'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/** Decodes a base64 data URL without fetch(), which large data: URLs break on some WebViews. */
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) throw new Error('The rendered image was empty');
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'image/png';
  const binary = atob(dataUrl.slice(comma + 1));
  if (!binary.length) throw new Error('The rendered image was empty');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes as BlobPart], { type: mime });
}

function isElectron(): boolean {
  return typeof window !== 'undefined' && Boolean((window as { spiexelDesktop?: unknown }).spiexelDesktop);
}

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Remove the node right away, but only free the blob once the browser has started the download.
  setTimeout(() => link.remove(), 0);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** Web Share with a real File. Returns false when unsupported / not allowed so callers can fall back. */
async function tryWebShare(blob: Blob, filename: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  let file: File;
  try {
    file = new File([blob], filename, { type: blob.type });
  } catch {
    return false;
  }
  if (!navigator.canShare({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title: filename });
    return true;
  } catch (error) {
    // Dismissing the sheet is a choice, not a failure: let the caller stay quiet.
    if ((error as { name?: string })?.name === 'AbortError') throw error;
    // NotAllowedError (the tap's activation expired while rendering) etc: use the download fallback.
    console.warn('[export] navigator.share failed, falling back to download', error);
    return false;
  }
}

type FsModule = typeof import('@capacitor/filesystem');

type FsDirectory = import('@capacitor/filesystem').Directory;

async function writeBlobChunked(fs: FsModule, blob: Blob, path: string, directory: FsDirectory) {
  const { Filesystem } = fs;
  for (let offset = 0, first = true; offset < blob.size || first; offset += CHUNK_BYTES, first = false) {
    const data = await blobToBase64(blob.slice(offset, offset + CHUNK_BYTES));
    if (first) await Filesystem.writeFile({ path, directory, data, recursive: true });
    else await Filesystem.appendFile({ path, directory, data });
  }
}

async function uniqueDocumentsName(fs: FsModule, filename: string): Promise<string> {
  const { Filesystem, Directory } = fs;
  const dot = filename.lastIndexOf('.');
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  let candidate = filename;
  for (let n = 2; n < 1000; n += 1) {
    try {
      await Filesystem.stat({ path: `${FOLDER}/${candidate}`, directory: Directory.Documents });
    } catch {
      return candidate; // does not exist yet
    }
    candidate = `${base} (${n})${ext}`;
  }
  return candidate;
}

async function saveToGallery(uri: string, filename: string) {
  const { Media } = await import('@capacitor-community/media');
  const albumName = FOLDER;
  let albums = (await Media.getAlbums()).albums;
  let album = albums.find((candidate) => candidate.name === albumName);
  if (!album) {
    try {
      await Media.createAlbum({ name: albumName });
    } catch {
      // Concurrent creation; resolved from the refreshed list below.
    }
    albums = (await Media.getAlbums()).albums;
    album = albums.find((candidate) => candidate.name === albumName);
  }
  if (!album?.identifier) throw new Error('The Spiexel album could not be created');
  // A file:// URI is the documented input; huge data: URLs are not reliable on Android.
  await Media.savePhoto({
    path: uri,
    albumIdentifier: album.identifier,
    fileName: filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_'),
  });
}

async function saveNative(blob: Blob, filename: string): Promise<SavedImage> {
  const fs = await import('@capacitor/filesystem');
  const { Filesystem, Directory } = fs;
  const failures: string[] = [];
  const note = (step: string, error: unknown) => {
    const message = describeError(error);
    console.warn(`[export] ${step} failed:`, error);
    failures.push(`${step}: ${message}`);
  };

  try {
    await Filesystem.requestPermissions();
  } catch (error) {
    // Android 10+ needs no storage permission for app-written files; keep going.
    console.warn('[export] storage permission request failed', error);
  }

  // Step 1: always stage the file in the app cache. This works without any permission
  // and gives the gallery / share sheet a real file URI instead of a giant data URL.
  const cachePath = `exports/${filename}`;
  let cacheUri: string | null = null;
  try {
    await writeBlobChunked(fs, blob, cachePath, Directory.Cache);
    cacheUri = (await Filesystem.getUri({ path: cachePath, directory: Directory.Cache })).uri;
  } catch (error) {
    note('Writing to app cache', error);
  }

  // Step 2: photo gallery (PNG / JPEG only; WEBP is not reliably accepted by the media plugin).
  if (cacheUri && /\.(png|jpe?g)$/i.test(filename)) {
    try {
      await saveToGallery(cacheUri, filename);
      Filesystem.deleteFile({ path: cachePath, directory: Directory.Cache }).catch(() => undefined);
      recordExport();
      return { outcome: 'gallery', location: `Gallery › ${FOLDER}` };
    } catch (error) {
      note('Saving to Gallery', error);
    }
  }

  // Step 3: Documents/Spiexel.
  try {
    const finalName = await uniqueDocumentsName(fs, filename);
    await writeBlobChunked(fs, blob, `${FOLDER}/${finalName}`, Directory.Documents);
    recordExport();
    return { outcome: 'saved', location: `Documents/${FOLDER}/${finalName}` };
  } catch (error) {
    note('Saving to Documents', error);
  }

  // Step 4: native share sheet from the cached file.
  if (cacheUri) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: filename, files: [cacheUri], dialogTitle: 'Save or share export' });
      recordExport();
      return { outcome: 'share' };
    } catch (error) {
      if (/cancel/i.test(describeError(error))) throw abortError('Share canceled');
      note('Sharing', error);
    }
  }

  throw new Error(`The image could not be saved. ${failures.join(' · ')}`);
}

/**
 * Saves an exported raster image from a Blob.
 * - Capacitor Android: cache file → Gallery, else Documents/Spiexel, else the share sheet.
 * - Mobile browsers: share sheet with a File when supported, else a blob URL download.
 * - Desktop browsers / Electron: blob URL download (Electron keeps its own save dialog).
 */
export async function saveExportedBlob(blob: Blob, filename: string): Promise<SavedImage> {
  if (!blob || blob.size === 0) throw new Error('The rendered image was empty');

  if (Capacitor.isNativePlatform()) return saveNative(blob, filename);

  if (!isElectron() && isMobileBrowser() && (await tryWebShare(blob, filename))) {
    recordExport();
    return { outcome: 'share' };
  }

  triggerBlobDownload(blob, filename);
  recordExport();
  return { outcome: 'download', location: filename };
}

/** Data-URL entry point kept for callers that still render to a data URL. */
export async function saveExportedImage(dataUrl: string, filename: string): Promise<ExportOutcome> {
  const { outcome } = await saveExportedBlob(dataUrlToBlob(dataUrl), filename);
  return outcome;
}
