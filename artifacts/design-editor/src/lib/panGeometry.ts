/**
 * Shared geometry for the scroll-based workspace.
 *
 * The artboard lives inside an `overflow: auto` container. "Pan" is the
 * container's scrollLeft / scrollTop, and "zoom" resizes the artboard
 * (design size × zoom). The artboard is inset by a margin on each side so the
 * user can pan past its edges.
 *
 * Canvas.tsx (layout) and useFabricCanvas.ts (zoom / fit / center math) must
 * agree on that margin, so both import it from here.
 */

/** Minimum scroll room on each side of the artboard. */
export const PAN_MARGIN = 600;

/** Zoom bounds shared by the slider, buttons, presets, shortcuts and wheel. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2;

/**
 * Margin on one axis. When the artboard is smaller than the viewport (zoomed
 * out) the margin grows so the scroll area is always large enough to center
 * the artboard — otherwise it would sit in the top-left corner with no
 * scroll range to move it.
 */
export function getPanMargin(viewportSize: number, surfaceSize: number): number {
  const v = Number.isFinite(viewportSize) ? viewportSize : 0;
  const s = Number.isFinite(surfaceSize) ? surfaceSize : 0;
  return Math.max(PAN_MARGIN, Math.ceil((v - s) / 2) + 200);
}

/** scrollLeft / scrollTop that centers the artboard in the viewport. */
export function getCenteredScroll(
  viewportW: number, viewportH: number, surfaceW: number, surfaceH: number,
): { left: number; top: number } {
  const mx = getPanMargin(viewportW, surfaceW);
  const my = getPanMargin(viewportH, surfaceH);
  return {
    left: mx - (viewportW - surfaceW) / 2,
    top: my - (viewportH - surfaceH) / 2,
  };
}

/**
 * Normalises a WheelEvent delta to pixels across mice (deltaMode 0), Firefox
 * line-scrolling (1) and page-scrolling (2).
 */
export function normalizeWheelDelta(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, pageHeight: number): number {
  let dy = e.deltaY;
  if (!Number.isFinite(dy)) return 0;
  if (e.deltaMode === 1) dy *= 16;
  else if (e.deltaMode === 2) dy *= Math.max(pageHeight, 1);
  return dy;
}

/**
 * Multiplicative zoom factor for one wheel event. One mouse notch (~100px) is
 * about 8%; the per-event change is capped at ±10% so a single event can never
 * slam the zoom to its limit. Scroll up (deltaY < 0) zooms in. Trackpad pinch
 * (ctrlKey) sends tiny deltas, so it uses a higher sensitivity.
 */
export function wheelZoomFactor(dyPixels: number, isPinch: boolean): number {
  const sensitivity = isPinch ? 0.01 : 0.0008;
  const step = Math.max(-0.1, Math.min(0.1, -dyPixels * sensitivity));
  return Math.exp(step);
}
