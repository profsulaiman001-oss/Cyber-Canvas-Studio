import { DESKTOP_MIN_WIDTH, useViewportMetrics } from './useViewportMetrics';

/** Viewport width (px) at and above which the desktop studio layout is used. */
export { DESKTOP_MIN_WIDTH };

/**
 * True on laptop / desktop sized viewports (width >= 1024px).
 *
 * Backed by useViewportMetrics, which reads the initial value synchronously
 * (first paint already uses the right layout) and re-checks on window resize,
 * orientationchange and visualViewport changes with a short settle re-check, so
 * Capacitor / mobile WebView rotation transients do not flip the layout. A
 * touch device with a short viewport (a phone rotated to landscape) stays in
 * the mobile layout. Purely presentational: it never touches the canvas or any
 * editor state.
 */
export function useIsDesktop(): boolean {
  return useViewportMetrics().isDesktop;
}
