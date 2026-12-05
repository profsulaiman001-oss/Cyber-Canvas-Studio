import { useCallback, useEffect, useRef } from 'react';
import { VIEWPORT_SETTLE_MS } from './useViewportMetrics';

/**
 * Publishes how much vertical room floating tool panels have above the mobile
 * bottom toolbar, as the CSS variable `--overlay-top` (the toolbar wrapper's
 * distance from the top of the viewport, in px) on the anchor element.
 *
 * Panels are anchored with `bottom-full` above the toolbar; index.css caps
 * their height with `calc(var(--overlay-top) - safe-area-top - gap)` so, in a
 * short landscape viewport, they scroll internally instead of clipping at the
 * top of the screen. Re-measured on element resize, window / visualViewport
 * resize and orientation changes (frame + ~120ms settle re-check).
 *
 * Attach the returned callback ref to the element wrapping the overlays and
 * the toolbar. `layoutKey` should change whenever the viewport changes size.
 */
export function useOverlayAnchor(layoutKey: string | number) {
  const nodeRef = useRef<HTMLElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const measureRef = useRef<() => void>(() => {});

  const ref = useCallback((node: HTMLElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    nodeRef.current = node;
    measureRef.current = () => {};
    if (!node) return;

    let frame: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const measure = () => {
      if (!node.isConnected) return;
      const top = Math.max(0, Math.round(node.getBoundingClientRect().top));
      node.style.setProperty('--overlay-top', `${top}px`);
    };
    const schedule = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        measure();
      }, VIEWPORT_SETTLE_MS);
    };
    measureRef.current = schedule;

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(node);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);

    cleanupRef.current = () => {
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    measureRef.current();
  }, [layoutKey]);

  useEffect(() => () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  return ref;
}
