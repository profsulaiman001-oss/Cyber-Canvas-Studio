/**
 * Files handed to Spiexel by the operating system.
 *  - Android: "Open with" / "Share" / "Edit" intents (IncomingFilePlugin.java)
 *  - Electron: double-click, "Open with", command line (electron-main.js)
 * Both keep a queue that is pulled from here, so nothing is lost on cold start.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type IncomingFile =
  | { kind: 'spx' | 'image'; name: string; mimeType: string; read: () => Promise<Uint8Array> }
  | { kind: 'error'; error: string };

interface NativeEntry {
  id: string;
  kind: 'spx' | 'image' | 'error';
  name: string;
  mimeType?: string;
  path?: string;
  error?: string;
}

interface IncomingFilePlugin {
  getPending: () => Promise<{ files: NativeEntry[] }>;
  release: (options: { id: string }) => Promise<void>;
  addListener: (event: 'incoming', callback: () => void) => Promise<PluginListenerHandle>;
}

const IncomingFileNative = registerPlugin<IncomingFilePlugin>('IncomingFile');

function fromAndroid(entry: NativeEntry): IncomingFile {
  const { id, kind, path } = entry;
  if (kind === 'error' || !path) return { kind: 'error', error: entry.error ?? 'That file could not be read.' };
  return {
    kind,
    name: entry.name,
    mimeType: entry.mimeType ?? '',
    // Read through the WebView's local file server (no base64 over the bridge).
    read: async () => {
      try {
        const response = await fetch(Capacitor.convertFileSrc(path));
        if (!response.ok) throw new Error('That file could not be read.');
        return new Uint8Array(await response.arrayBuffer());
      } finally {
        await IncomingFileNative.release({ id }).catch(() => undefined);
      }
    },
  };
}

/** Deliver every incoming file, now and for as long as the app runs. */
export function subscribeIncomingFiles(onFiles: (files: IncomingFile[]) => void): () => void {
  const desktop = window.spiexelDesktop;
  if (desktop?.takePendingFiles && desktop.onPendingFiles) {
    const pull = () => {
      desktop.takePendingFiles!()
        .then((files) => onFiles(files.map((file): IncomingFile => {
          const { data } = file;
          return data
            ? { kind: 'spx', name: file.fileName, mimeType: '', read: async () => data }
            : { kind: 'error', error: file.error ?? 'That file could not be read.' };
        })))
        .catch((error) => console.warn('Could not receive files', error));
    };
    const unsubscribe = desktop.onPendingFiles(pull);
    pull();
    return unsubscribe;
  }

  // isPluginAvailable: an over-the-air web update may run on an older APK.
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('IncomingFile')) {
    return () => undefined;
  }
  let disposed = false;
  let handle: PluginListenerHandle | null = null;
  const pull = () => {
    IncomingFileNative.getPending()
      .then(({ files }) => { if (files.length) onFiles(files.map(fromAndroid)); })
      .catch((error) => console.warn('Could not receive files', error));
  };
  IncomingFileNative.addListener('incoming', pull)
    .then((h) => {
      if (disposed) void h.remove(); else handle = h;
      pull();
    })
    .catch((error) => console.warn('Could not listen for files', error));
  return () => {
    disposed = true;
    void handle?.remove();
  };
}
