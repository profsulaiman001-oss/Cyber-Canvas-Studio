/**
 * Platform file I/O for `.spx` projects.
 *  - Electron: IPC → Documents/Spiexel/
 *  - Android (Capacitor): Filesystem → Documents/Spiexel/
 *  - Browser / PWA: Blob download
 */
import { Capacitor } from '@capacitor/core';
import { recordExport } from '@/lib/activity';

export const SPX_FOLDER = 'Spiexel';

export interface HandoffSession {
  id: string;
  port: number;
  token: string;
  /** LAN IPv4 addresses, best guess first. */
  addresses: string[];
  expiresAt: number;
}

export interface HandoffStatus {
  id: string;
  state: 'waiting' | 'sending' | 'sent' | 'stopped' | 'expired';
}

export interface SpiexelDesktopBridge {
  saveProject: (fileName: string, bytes: Uint8Array) => Promise<{ path: string; fileName: string }>;
  /** Optional: absent in desktop builds made before the native Save dialog. */
  saveProjectAs?: (
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<{ canceled: true } | { canceled: false; path: string; fileName: string }>;
  openProject: () => Promise<{ fileName: string; data: Uint8Array } | null>;
  /** Optional: absent in desktop builds made before OS file opening. */
  takePendingFiles?: () => Promise<{ fileName: string; data?: Uint8Array; error?: string }[]>;
  onPendingFiles?: (callback: () => void) => () => void;
  /** Optional: absent in desktop builds made before "Send to Phone". */
  startHandoff?: (fileName: string, bytes: Uint8Array) => Promise<HandoffSession>;
  stopHandoff?: () => Promise<void>;
  startHandoffReceive?: () => Promise<HandoffSession>;
  onHandoffStatus?: (callback: (status: HandoffStatus) => void) => () => void;
}

declare global {
  interface Window {
    spiexelDesktop?: SpiexelDesktopBridge;
  }
}

export interface SpxSaveResult {
  /** Desktop: the user dismissed the Save dialog. Nothing was written. */
  canceled?: boolean;
  /** Toast text describing where the file went. */
  message: string;
  /** Present on Android: opens the native share sheet for the saved file. */
  share?: () => Promise<void>;
}

/** `accept` for the fallback <input type="file">. Android greys out unknown extensions. */
export function spxFileAccept(isDesktopLayout: boolean): string {
  const android = Capacitor.isNativePlatform() || /android/i.test(navigator.userAgent);
  return isDesktopLayout && !android ? '.spx,.zip,application/octet-stream,application/zip' : '*/*';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Written in pieces so large projects don't exhaust the WebView bridge. */
const CHUNK = 512 * 1024;

async function saveToAndroid(bytes: Uint8Array, baseName: string): Promise<SpxSaveResult> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const directory = Directory.Documents;

  // Never overwrite: pick "name.spx", "name (2).spx", …
  let fileName = `${baseName}.spx`;
  for (let n = 2; n < 1000; n += 1) {
    try {
      await Filesystem.stat({ path: `${SPX_FOLDER}/${fileName}`, directory });
    } catch {
      break; // does not exist
    }
    fileName = `${baseName} (${n}).spx`;
  }

  const path = `${SPX_FOLDER}/${fileName}`;
  await Filesystem.writeFile({
    path,
    directory,
    recursive: true,
    data: bytesToBase64(bytes.subarray(0, CHUNK)),
  });
  for (let offset = CHUNK; offset < bytes.length; offset += CHUNK) {
    await Filesystem.appendFile({ path, directory, data: bytesToBase64(bytes.subarray(offset, offset + CHUNK)) });
  }
  const { uri } = await Filesystem.getUri({ path, directory });

  return {
    message: `Saved to Documents/${path}`,
    share: async () => {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: fileName, files: [uri], dialogTitle: 'Share Spiexel project' });
    },
  };
}

export async function saveSpxFile(bytes: Uint8Array, baseName: string): Promise<SpxSaveResult> {
  const desktop = window.spiexelDesktop;
  if (desktop?.saveProjectAs) {
    const saved = await desktop.saveProjectAs(`${baseName}.spx`, bytes);
    if (saved.canceled) return { canceled: true, message: '' };
    recordExport();
    return { message: `Saved to ${saved.path}` };
  }
  if (desktop) {
    const saved = await desktop.saveProject(`${baseName}.spx`, bytes);
    recordExport();
    return { message: `Saved to Documents/${SPX_FOLDER}/${saved.fileName}` };
  }
  if (Capacitor.isNativePlatform()) {
    const result = await saveToAndroid(bytes, baseName);
    recordExport();
    return result;
  }

  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.spx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  recordExport();
  return { message: `Downloaded ${baseName}.spx` };
}
