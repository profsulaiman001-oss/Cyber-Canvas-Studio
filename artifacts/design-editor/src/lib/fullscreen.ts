/**
 * Document fullscreen helpers (standard Fullscreen API with the WebKit
 * fallback). Electron's renderer supports the same API, so the desktop app
 * needs no extra bridge.
 */
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

export async function toggleDocumentFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument;
  try {
    if (isDocumentFullscreen()) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
    } else {
      const root = document.documentElement as FullscreenElement;
      if (root.requestFullscreen) await root.requestFullscreen();
      else await root.webkitRequestFullscreen?.();
    }
  } catch {
    /* Fullscreen can be refused (no user gesture / blocked by policy); nothing to recover. */
  }
}

/** Subscribes to fullscreen changes; returns an unsubscribe function. */
export function subscribeFullscreen(callback: (active: boolean) => void): () => void {
  const handler = () => callback(isDocumentFullscreen());
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
