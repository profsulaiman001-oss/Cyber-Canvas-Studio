import { useEffect, useState } from 'react';

/** Viewport width (px) at and above which the desktop studio layout is used. */
export const DESKTOP_MIN_WIDTH = 1024;
/**
 * A touch device whose viewport is shorter than this is a phone in landscape,
 * never a desktop, even when its CSS width crosses DESKTOP_MIN_WIDTH.
 */
export const DESKTOP_MIN_HEIGHT_TOUCH = 560;
/** Viewports shorter than this get the compact "short landscape" treatment. */
export const SHORT_VIEWPORT_MAX_HEIGHT = 520;
/** Second look after a rotation, because WebViews report transitional sizes. */
export const VIEWPORT_SETTLE_MS = 120;

export interface ViewportMetrics {
  /** Layout viewport size (window.innerWidth / innerHeight). */
  width: number;
  height: number;
  /** Visual viewport height (shrinks with the on-screen keyboard / browser UI). */
  visualHeight: number;
  isLandscape: boolean;
  /** Landscape and short: bottom sheets / panels need height constraints. */
  isShortLandscape: boolean;
  isCoarsePointer: boolean;
  /** True on a genuine laptop / desktop viewport. */
  isDesktop: boolean;
}

function readMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      width: 0,
      height: 0,
      visualHeight: 0,
      isLandscape: false,
      isShortLandscape: false,
      isCoarsePointer: false,
      isDesktop: false,
    };
  }
  const vv = window.visualViewport;
  const width = Math.round(window.innerWidth);
  const height = Math.round(window.innerHeight);
  const visualHeight = Math.round(vv?.height ?? height);
  const isLandscape = width > height;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const wideEnough = width >= DESKTOP_MIN_WIDTH;
  // A short touch viewport is a rotated phone, not a desktop.
  const isDesktop = wideEnough && !(isCoarsePointer && height < DESKTOP_MIN_HEIGHT_TOUCH);
  return {
    width,
    height,
    visualHeight,
    isLandscape,
    isShortLandscape: isLandscape && height <= SHORT_VIEWPORT_MAX_HEIGHT,
    isCoarsePointer,
    isDesktop,
  };
}

function sameMetrics(a: ViewportMetrics, b: ViewportMetrics): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.visualHeight === b.visualHeight &&
    a.isLandscape === b.isLandscape &&
    a.isShortLandscape === b.isShortLandscape &&
    a.isCoarsePointer === b.isCoarsePointer &&
    a.isDesktop === b.isDesktop
  );
}

/** Publish the live viewport size as CSS variables for sheets / panels. */
function publishCssVars(m: ViewportMetrics) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--app-height', `${m.height}px`);
  root.setProperty('--vv-height', `${m.visualHeight}px`);
  root.setProperty('--app-width', `${m.width}px`);
  document.documentElement.dataset.orientation = m.isLandscape ? 'landscape' : 'portrait';
  document.documentElement.dataset.shortViewport = m.isShortLandscape ? 'true' : 'false';
}

/**
 * Reliable viewport / orientation tracking.
 *
 * Listens to window `resize`, `orientationchange` and `visualViewport`
 * `resize` / `scroll`. Mobile browsers and the Capacitor Android WebView can
 * report transitional dimensions right as a rotation starts, so every event
 * schedules a recalculation on the next animation frame AND a second look after
 * ~120ms, once the new size has settled. All listeners, frames and timers are
 * cleaned up on unmount. State only changes when a value actually changed, so
 * redundant events never cause re-renders.
 */
export function useViewportMetrics(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => {
    const initial = readMetrics();
    publishCssVars(initial);
    return initial;
  });

  useEffect(() => {
    let frame: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const measure = () => {
      const next = readMetrics();
      publishCssVars(next);
      setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
    };

    const schedule = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        measure();
      }, VIEWPORT_SETTLE_MS);
    };

    const vv = window.visualViewport;
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    const orientation = window.screen?.orientation;
    orientation?.addEventListener?.('change', schedule);

    schedule();

    return () => {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      orientation?.removeEventListener?.('change', schedule);
      if (frame !== null) cancelAnimationFrame(frame);
      if (settleTimer !== null) clearTimeout(settleTimer);
    };
  }, []);

  return metrics;
}
