import { useCallback, useEffect, useRef } from 'react';
import { VIEWPORT_SETTLE_MS } from './useViewportMetrics';

/**
 * Publishes the canvas height available to the floating mobile tool panels, as
 * the CSS variable `--overlay-room` (px) on the anchor element: the distance
 * from the top of the canvas area to the top of the bottom toolbar.
 *
 * index.css caps the panels (anchored `bottom-full` above the toolbar) to this
 * value, so they never cover the top bar or the toolbar. Re-measured on element
 * resize, window / visualViewport resize and orientation changes (frame +
 * ~120ms settle re-check).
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

    // The canvas row is the toolbar wrapper's sibling in WorkspaceLayout.
    const canvasArea = node.parentElement?.querySelector(':scope > [data-testid="workspace-body"]') ?? null;

    const measure = () => {
      if (!node.isConnected) return;
      // Room from the top of the canvas area (below the top bar) to the toolbar.
      const canvasTop = canvasArea?.getBoundingClientRect().top ?? 0;
      const room = Math.max(0, Math.floor(node.getBoundingClientRect().top - canvasTop));
      node.style.setProperty('--overlay-room', `${room}px`);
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
    if (canvasArea) ro?.observe(canvasArea);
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
