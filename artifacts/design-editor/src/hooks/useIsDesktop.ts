import { useEffect, useState } from 'react';

/** Viewport width (px) at and above which the desktop studio layout is used. */
export const DESKTOP_MIN_WIDTH = 1024;

const DESKTOP_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;

function readDesktopMatch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

/**
 * True on laptop / desktop sized viewports (width >= 1024px).
 *
 * The initial value is read synchronously so the first paint already uses the
 * right layout, and the listener keeps it in sync on window resize, device
 * rotation and Electron window resizing. It is purely presentational — it never
 * touches the canvas or any editor state.
 */
export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(readDesktopMatch);

  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setIsDesktop(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}
