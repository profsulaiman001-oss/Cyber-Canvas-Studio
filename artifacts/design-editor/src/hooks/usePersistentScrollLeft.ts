import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * Durable horizontal-scroll memory for a scroll container that gets unmounted
 * and remounted (e.g. the mobile bottom toolbar, which is removed while a modal
 * panel such as Layers / Style / Export is open, or while pen / vector-edit
 * mode swaps its row out).
 *
 * Why the position is lost without this
 * -------------------------------------
 * A freshly mounted overflow container always starts at scrollLeft 0. Simply
 * restoring once on mount is not enough, because:
 *   1. the container can still be laying out (sheet exit animation, safe-area
 *      insets, body scroll-lock being released), so the first assignment is
 *      clamped to a smaller value;
 *   2. that clamp (or the reflow itself) fires `scroll` events, and a naive
 *      "save on every scroll" handler then overwrites the real position with
 *      the clamped / zero value, losing it for good.
 *
 * How this hook avoids it
 * -----------------------
 *   - The offset lives in a module-level Map, so it survives re-renders,
 *     selection changes and panel mount / unmount cycles.
 *   - It is saved continuously on `scroll` and snapshotted explicitly through
 *     `remember()` right before a panel / tool transition and on detach.
 *   - On attach it is restored synchronously in the commit phase (before
 *     paint) and then re-applied every frame, and whenever the container or its
 *     content resizes, for a short "restore window". While that window is open
 *     programmatic scroll events are NOT saved.
 *   - The window closes immediately the moment the user touches, drags, wheels
 *     or uses the keyboard on the container, so real user scrolling always
 *     wins and is never fought.
 */

const memory = new Map<string, number>();

/** How long after a (re)mount the saved offset is actively re-applied. */
const RESTORE_WINDOW_MS = 900;

export function getSavedScrollLeft(key: string): number {
  return memory.get(key) ?? 0;
}

/**
 * `axis` defaults to 'x' (the horizontal bottom toolbar, unchanged). The mobile
 * landscape side tool column scrolls vertically and passes 'y'.
 */
export function usePersistentScrollLeft<T extends HTMLElement = HTMLDivElement>(
  key: string,
  axis: 'x' | 'y' = 'x',
) {
  const keyRef = useRef(key);
  keyRef.current = key;
  const vertical = axis === 'y';

  const nodeRef = useRef<T | null>(null);
  const teardownRef = useRef<(() => void) | null>(null);
  const restoringRef = useRef(false);
  const applyRef = useRef<(() => void) | null>(null);

  /** Snapshot the current offset (call right before panel / tool transitions). */
  const remember = useCallback(() => {
    const node = nodeRef.current;
    if (!node || !node.isConnected || restoringRef.current) return;
    memory.set(keyRef.current, vertical ? node.scrollTop : node.scrollLeft);
  }, []);

  const ref = useCallback((node: T | null) => {
    if (teardownRef.current) {
      teardownRef.current();
      teardownRef.current = null;
    }
    nodeRef.current = node;
    applyRef.current = null;
    restoringRef.current = false;
    if (!node) return;

    const storageKey = keyRef.current;
    const target = memory.get(storageKey) ?? 0;
    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const apply = () => {
      if (!restoringRef.current) return;
      const max = vertical
        ? node.scrollHeight - node.clientHeight
        : node.scrollWidth - node.clientWidth;
      if (max <= 0) return; // not laid out yet — a later frame / resize retries
      const want = Math.min(target, max);
      const current = vertical ? node.scrollTop : node.scrollLeft;
      if (Math.abs(current - want) > 0.5) {
        if (vertical) node.scrollTop = want;
        else node.scrollLeft = want;
      }
    };

    const stopRestoring = () => {
      restoringRef.current = false;
      applyRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (timerId !== null) clearTimeout(timerId);
      timerId = null;
      resizeObserver?.disconnect();
      resizeObserver = null;
    };

    const onScroll = () => {
      // Programmatic restore scrolls (and the clamps / reflows around them)
      // must never overwrite the remembered position.
      if (restoringRef.current) return;
      memory.set(storageKey, vertical ? node.scrollTop : node.scrollLeft);
    };

    // The user took over: stop restoring and let them scroll freely.
    const onUserInput = () => {
      if (!restoringRef.current) return;
      apply(); // land on the remembered spot first so the user continues from it
      stopRestoring();
    };

    node.addEventListener('scroll', onScroll, { passive: true });
    node.addEventListener('pointerdown', onUserInput, { passive: true });
    node.addEventListener('touchstart', onUserInput, { passive: true });
    node.addEventListener('wheel', onUserInput, { passive: true });
    node.addEventListener('keydown', onUserInput);

    if (target > 0) {
      restoringRef.current = true;
      applyRef.current = apply;

      // 1) Synchronously, in the commit phase, before the first paint.
      apply();

      // 2) Keep re-applying across frames while layout settles.
      const started = performance.now();
      const tick = () => {
        rafId = 0;
        if (!restoringRef.current) return;
        apply();
        if (performance.now() - started < RESTORE_WINDOW_MS) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);

      // 3) Re-apply when the container or its row resizes (insets, fonts, ...).
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(apply);
        resizeObserver.observe(node);
        if (node.firstElementChild) resizeObserver.observe(node.firstElementChild);
      }

      // 4) Close the window; after this, scroll events are saved again.
      timerId = setTimeout(() => {
        timerId = null;
        if (restoringRef.current) {
          // One last application, then hand control back to normal tracking.
          apply();
          stopRestoring();
        }
      }, RESTORE_WINDOW_MS + 50);
    }

    teardownRef.current = () => {
      // Snapshot only from a live, user-driven position; never from a node that
      // is already detached (it would read 0) or one still being restored.
      if (!restoringRef.current && node.isConnected) {
        memory.set(storageKey, vertical ? node.scrollTop : node.scrollLeft);
      }
      stopRestoring();
      node.removeEventListener('scroll', onScroll);
      node.removeEventListener('pointerdown', onUserInput);
      node.removeEventListener('touchstart', onUserInput);
      node.removeEventListener('wheel', onUserInput);
      node.removeEventListener('keydown', onUserInput);
    };
  }, []);

  // After every render, if a restore is still in progress, re-apply before paint
  // (covers re-renders triggered by selection / tool changes mid-restore).
  useLayoutEffect(() => {
    applyRef.current?.();
  });

  return { ref, remember };
}
