export const TRANSITION_TYPES = ['none', 'fade', 'slide-left', 'slide-right', 'zoom', 'wipe'] as const;
export type TransitionType = (typeof TRANSITION_TYPES)[number];
export interface PageTransition { type: TransitionType; duration: number }

/** Returns undefined for "no transition", so nothing is written to the project. */
export function normalizeTransition(value: unknown): PageTransition | undefined {
  const v = value as Partial<PageTransition> | null | undefined;
  if (!v || v.type === 'none' || !TRANSITION_TYPES.includes(v.type as TransitionType)) return undefined;
  const d = typeof v.duration === 'number' && Number.isFinite(v.duration) ? v.duration : 0.5;
  return { type: v.type as TransitionType, duration: Math.min(1.5, Math.max(0.2, d)) };
}

/** Draws the blend of two page frames at progress p (0..1) onto an opaque canvas. */
export function drawTransition(
  ctx: CanvasRenderingContext2D, from: CanvasImageSource, to: CanvasImageSource,
  type: TransitionType, p: number, w: number, h: number,
) {
  const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
  const paint = (img: CanvasImageSource, x = 0, scale = 1, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x + (w - w * scale) / 2, (h - h * scale) / 2, w * scale, h * scale);
    ctx.globalAlpha = 1;
  };
  if (type === 'slide-left') { paint(from, -w * e); paint(to, w * (1 - e)); }
  else if (type === 'slide-right') { paint(from, w * e); paint(to, -w * (1 - e)); }
  else if (type === 'zoom') { paint(from, 0, 1 + 0.25 * e); paint(to, 0, 0.8 + 0.2 * e, e); }
  else if (type === 'wipe') {
    paint(from);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w * e, h); ctx.clip(); paint(to); ctx.restore();
  } else { paint(from); paint(to, 0, 1, e); }
}
