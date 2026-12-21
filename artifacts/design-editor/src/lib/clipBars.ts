/**
 * Clip-bar geometry for the Timeline (CapCut-style).
 *
 * There is NO separate timing model here. A bar is just a view of the existing
 * `layer.animation` fields the Animation Studio panel edits:
 *   - In  bar:  [in.delay, in.delay + in.duration]
 *   - Out bar:  [page - out.delay - out.duration, page - out.delay]
 *               (`out.delay` is how long before the END of the page the exit finishes)
 *   - Loop bar: [end of the entrance, page end] (read-only; one cycle length stays in the panel)
 * Dragging converts a bar range straight back into `delay` / `duration`.
 */
import {
  ANIM_DELAY_MAX,
  ANIM_DELAY_MIN,
  ANIM_DURATION_MAX,
  ANIM_DURATION_MIN,
  PAGE_DURATION_MAX,
  entranceEnd,
  presetLabel,
  type AnimationSection,
  type LayerAnimation,
} from '@/lib/animation';

export type DraggableSection = 'in' | 'out';
export type ClipDragMode = 'move' | 'resize-start' | 'resize-end';

export interface ClipBar {
  section: AnimationSection;
  start: number;
  end: number;
  label: string;
}

/** Drag / nudge grid in seconds. */
export const CLIP_GRID = 0.05;
/** Gap between layers for the Stagger button. */
export const STAGGER_GAP = 0.15;

const round2 = (v: number) => Math.round(v * 100) / 100;
const quant = (v: number) => round2(Math.round(v / CLIP_GRID) * CLIP_GRID);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The bars a layer shows on its track. Sections set to `none` have no bar. */
export function getClipBars(anim: LayerAnimation, pageDuration: number): ClipBar[] {
  const bars: ClipBar[] = [];
  if (anim.in && anim.in.preset !== 'none') {
    bars.push({
      section: 'in',
      start: round2(anim.in.delay),
      end: round2(anim.in.delay + anim.in.duration),
      label: presetLabel('in', anim.in.preset),
    });
  }
  if (anim.loop && anim.loop.preset !== 'none') {
    const start = round2(entranceEnd(anim));
    if (start < pageDuration) {
      bars.push({ section: 'loop', start, end: pageDuration, label: presetLabel('loop', anim.loop.preset) });
    }
  }
  if (anim.out && anim.out.preset !== 'none') {
    const end = pageDuration - anim.out.delay;
    bars.push({
      section: 'out',
      start: round2(Math.max(0, end - anim.out.duration)),
      end: round2(end),
      label: presetLabel('out', anim.out.preset),
    });
  }
  return bars;
}

/** Converts a bar range back into the exact fields the Animation Studio panel shows. */
export function rangeToTiming(
  section: DraggableSection,
  start: number,
  end: number,
  pageDuration: number,
): { delay: number; duration: number } {
  const duration = round2(clamp(end - start, ANIM_DURATION_MIN, ANIM_DURATION_MAX));
  const delay = section === 'in' ? start : pageDuration - end;
  return { delay: round2(clamp(delay, ANIM_DELAY_MIN, ANIM_DELAY_MAX)), duration };
}

export interface ClipDragInput {
  section: DraggableSection;
  mode: ClipDragMode;
  /** Range when the drag began. */
  start: number;
  end: number;
  /** Horizontal pointer travel in seconds. */
  deltaSec: number;
  pageDuration: number;
  /** Start / end edges of every OTHER bar, plus 0 and the page end. */
  snapTargets: readonly number[];
  /** How close (seconds) an edge must be to a target to latch onto it. */
  snapThreshold: number;
}

export interface ClipDragResult {
  start: number;
  end: number;
  /** The edge time the bar latched onto, for drawing a guide; null on the plain grid. */
  snapped: number | null;
}

function nearestTarget(value: number, targets: readonly number[], threshold: number): number | null {
  let best: number | null = null;
  let bestDist = threshold;
  for (const t of targets) {
    const d = Math.abs(t - value);
    if (d <= bestDist) { best = t; bestDist = d; }
  }
  return best;
}

/**
 * Resolves one pointer position into a legal bar range.
 * Move keeps the length; resize-start keeps the END fixed; resize-end keeps the START fixed.
 * Values land on the 0.05s grid, or latch onto a neighbouring bar's edge when close.
 */
export function resolveClipDrag(input: ClipDragInput): ClipDragResult {
  const { section, mode, pageDuration, snapTargets, snapThreshold } = input;
  const len = input.end - input.start;
  let snapped: number | null = null;
  let start = input.start;
  let end = input.end;

  if (mode === 'move') {
    const rawStart = input.start + input.deltaSec;
    const rawEnd = input.end + input.deltaSec;
    const hitStart = nearestTarget(rawStart, snapTargets, snapThreshold);
    const hitEnd = nearestTarget(rawEnd, snapTargets, snapThreshold);
    const dStart = hitStart === null ? Infinity : Math.abs(hitStart - rawStart);
    const dEnd = hitEnd === null ? Infinity : Math.abs(hitEnd - rawEnd);
    if (hitStart !== null && dStart <= dEnd) {
      start = hitStart; end = start + len; snapped = hitStart;
    } else if (hitEnd !== null) {
      end = hitEnd; start = end - len; snapped = hitEnd;
    } else if (section === 'in') {
      start = quant(rawStart); end = start + len;
    } else {
      end = pageDuration - quant(pageDuration - rawEnd); start = end - len;
    }
    // Keep `delay` inside its legal range and the bar on the timeline.
    if (section === 'in') {
      start = clamp(start, ANIM_DELAY_MIN, Math.min(ANIM_DELAY_MAX, PAGE_DURATION_MAX - len));
      end = start + len;
    } else {
      end = clamp(end, Math.max(len, pageDuration - ANIM_DELAY_MAX), pageDuration - ANIM_DELAY_MIN);
      start = end - len;
    }
  } else if (mode === 'resize-start') {
    const raw = input.start + input.deltaSec;
    const hit = nearestTarget(raw, snapTargets, snapThreshold);
    if (hit !== null) { start = hit; snapped = hit; } else if (section === 'in') start = quant(raw);
    else start = end - quant(end - raw);
    start = clamp(start, Math.max(0, end - ANIM_DURATION_MAX), end - ANIM_DURATION_MIN);
    if (section === 'in' && end - start > ANIM_DURATION_MAX) start = end - ANIM_DURATION_MAX;
    // An entrance moved by its left edge must still start inside the legal delay range.
    if (section === 'in') start = Math.min(start, ANIM_DELAY_MAX);
  } else {
    const raw = input.end + input.deltaSec;
    const hit = nearestTarget(raw, snapTargets, snapThreshold);
    if (hit !== null) { end = hit; snapped = hit; } else if (section === 'in') end = quant(raw);
    else end = pageDuration - quant(pageDuration - raw);
    end = clamp(end, start + ANIM_DURATION_MIN, start + ANIM_DURATION_MAX);
    if (section === 'in') end = Math.min(end, PAGE_DURATION_MAX);
    else end = clamp(end, pageDuration - ANIM_DELAY_MAX, pageDuration - ANIM_DELAY_MIN);
    // Out: pulling the right edge changes `delay`; the length follows from the fixed start.
    if (section === 'out' && end - start < ANIM_DURATION_MIN) end = start + ANIM_DURATION_MIN;
  }

  return { start: round2(start), end: round2(end), snapped };
}

/**
 * Start times for a one-after-another cascade. `durations` are given in the order
 * the layers should play. If the cascade would run past the largest legal delay it
 * is compressed (bars overlap slightly) rather than clipped.
 */
export function computeStaggerDelays(durations: readonly number[], gap = STAGGER_GAP): number[] {
  const starts: number[] = [];
  let t = 0;
  for (const d of durations) {
    starts.push(t);
    t += d + gap;
  }
  const last = starts[starts.length - 1] ?? 0;
  const scale = last > ANIM_DELAY_MAX ? ANIM_DELAY_MAX / last : 1;
  return starts.map((s) => round2(s * scale));
}
