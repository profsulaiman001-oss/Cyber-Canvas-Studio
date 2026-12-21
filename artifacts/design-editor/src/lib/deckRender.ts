import { StaticCanvas } from 'fabric';
import { install3DRenderHooks } from '@/hooks/useFabricCanvas';
import { applyAnimationAtTime, isAnimatableLayer, restoreRestStates } from '@/lib/animationPlayer';
import { getAnimationTiming } from '@/lib/animationExport';
import { DEFAULT_PAGE_DURATION } from '@/lib/animation';
import { drawTransition, type PageTransition } from '@/lib/transitions';

export interface DeckPage { json: object; duration?: number; transition?: PageTransition }

export interface Deck {
  duration: number;
  /** A new flattened frame at deck time t; the caller may release it. */
  frame: (t: number) => HTMLCanvasElement;
  pageAt: (t: number) => number;
  dispose: () => void;
}

/** Loads every page into its own offscreen canvas; the editor canvas is never touched. */
export async function createDeck(
  pages: DeckPage[], size: { width: number; height: number }, multiplier: number, signal?: AbortSignal,
): Promise<Deck> {
  const width = Math.round(size.width);
  const height = Math.round(size.height);
  const loaded: { canvas: StaticCanvas; start: number; length: number; pageDuration: number; transition?: PageTransition }[] = [];
  let total = 0;
  const dispose = () => { loaded.forEach((p) => void p.canvas.dispose()); loaded.length = 0; };
  try {
    for (let i = 0; i < pages.length; i++) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const { spxPages: _p, ...json } = pages[i].json as Record<string, unknown>;
      void _p;
      const canvas = new StaticCanvas(document.createElement('canvas'), { width, height, enableRetinaScaling: false, renderOnAddRemove: false });
      const pageDuration = pages[i].duration ?? DEFAULT_PAGE_DURATION;
      const entry = { canvas, start: total, length: 0, pageDuration, transition: i < pages.length - 1 ? pages[i].transition : undefined };
      loaded.push(entry);
      await canvas.loadFromJSON(json);
      install3DRenderHooks(canvas.getObjects());
      // fps only affects the frame count, not the duration.
      entry.length = getAnimationTiming(canvas as never, pageDuration, 30).duration;
      total += entry.length + (entry.transition?.duration ?? 0);
    }
  } catch (error) {
    dispose();
    throw error;
  }

  const render = (i: number, t: number) => {
    const { canvas, pageDuration } = loaded[i];
    const states = applyAnimationAtTime(canvas.getObjects().filter(isAnimatableLayer), t, { width, height, pageDuration });
    try {
      return canvas.toCanvasElement(multiplier, { left: 0, top: 0, width, height });
    } finally {
      restoreRestStates(states);
    }
  };
  const pageAt = (t: number) => {
    let i = loaded.length - 1;
    while (i > 0 && t < loaded[i].start) i--;
    return i;
  };
  return {
    duration: total,
    pageAt,
    dispose,
    frame: (t) => {
      const i = pageAt(t);
      const page = loaded[i];
      const local = t - page.start;
      const out = document.createElement('canvas');
      out.width = Math.round(width * multiplier);
      out.height = Math.round(height * multiplier);
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      const from = render(i, Math.min(local, page.length));
      if (page.transition && local > page.length) {
        const to = render(i + 1, 0);
        drawTransition(ctx, from, to, page.transition.type, Math.min(1, (local - page.length) / page.transition.duration), out.width, out.height);
      } else ctx.drawImage(from, 0, 0, out.width, out.height);
      return out;
    },
  };
}
