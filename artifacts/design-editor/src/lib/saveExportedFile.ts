import { Capacitor } from '@capacitor/core';
import { recordExport } from './activity';

export type SaveFileResult = 'download' | 'share';

function triggerDownload(href: string, filename: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/**
 * Saves a non-gallery export (WEBP, SVG, PDF) fully offline.
 * - Web / PWA / Electron: a normal browser download from a Blob URL.
 * - Capacitor Android: writes to the app cache with Filesystem and opens the
 *   native share sheet so the file can be saved to Files/Drive or sent on.
 */
export async function saveExportedFile(
  data: Uint8Array | string,
  filename: string,
  mime: string,
): Promise<SaveFileResult> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;

  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const path = `exports/${filename}`;
    await Filesystem.writeFile({
      path,
      data: bytesToBase64(bytes),
      directory: Directory.Cache,
      recursive: true,
    });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title: filename, files: [uri], dialogTitle: 'Save or share export' });
    recordExport();
    return 'share';
  }

  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    triggerDownload(url, filename);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  recordExport();
  return 'download';
}
