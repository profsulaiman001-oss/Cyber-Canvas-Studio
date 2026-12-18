import type { FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';

/**
 * Shared object-style writers.
 *
 * Style & Fill, Stroke and the Vector Node Editor's inline Fill / Stroke
 * controls all go through these helpers, so there is exactly one code path that
 * mutates an object's fill / stroke and records the Undo / Redo entry.
 */

/** Set plain Fabric props (e.g. `{ fill }`, `{ angle }`), repaint and record history. */
export function writeObjectProps(
  controller: CanvasController,
  obj: FabricObject,
  props: Record<string, unknown>,
) {
  obj.set(props);
  obj.dirty = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (obj as any).setDirty?.(true);
  const canvas = controller.getCanvas();
  canvas?.renderAll();
  canvas?.requestRenderAll();
  controller.commitChange();
}

export interface StrokeStyleProps {
  /** Final stroke color string (alpha already merged in), or undefined when the stroke is off. */
  stroke: string | undefined;
  strokeWidth: number;
  strokeDashArray: number[] | null;
  strokeLineCap: 'butt' | 'round' | 'square';
  strokeLineJoin: 'miter' | 'round' | 'bevel';
}

/** Write a complete stroke style, repaint and record history. */
export function writeStrokeStyle(
  controller: CanvasController,
  obj: FabricObject,
  style: StrokeStyleProps,
) {
  obj.set({ ...style });
  obj.setCoords();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (obj as any).setDirty?.(true);
  controller.getCanvas()?.requestRenderAll();
  controller.commitChange();
}

/** Any CSS color -> opaque `#rrggbb` (what the color picker consumes). */
export function colorToHex(cssColor: string): string {
  const value = cssColor.trim();
  const hexMatch = value.match(/^#([0-9a-f]{3,8})$/i);
  if (hexMatch) {
    const raw = hexMatch[1];
    const rgbPart = raw.length === 4 || raw.length === 8 ? raw.slice(0, raw.length === 4 ? 3 : 6) : raw;
    const expanded = rgbPart.length === 3
      ? rgbPart.split('').map((channel) => channel + channel).join('')
      : rgbPart;
    return `#${expanded.slice(0, 6).toLowerCase()}`;
  }

  const rgbMatch = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgbMatch) {
    const channels = rgbMatch.slice(1, 4).map((channel) => (
      Math.max(0, Math.min(255, Math.round(Number(channel))))
    ));
    return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  }

  return '#000000';
}

export interface FillState {
  mode: 'solid' | 'linear' | 'radial';
  /** Last solid color (kept when the object currently has a gradient / pattern). */
  solid: string;
  stop1: string;
  stop2: string;
}

/** Read the fill the way Style & Fill shows it. */
export function readFillState(
  obj: FabricObject,
  previous: Pick<FillState, 'solid' | 'stop1' | 'stop2'>,
): FillState {
  const fill = obj.fill as unknown;
  if (fill && typeof fill === 'object') {
    const gradient = fill as { type?: string; colorStops?: { offset: number; color: string }[] };
    if (gradient.type === 'linear' || gradient.type === 'radial') {
      const stops = gradient.colorStops ?? [];
      return {
        mode: gradient.type,
        solid: previous.solid,
        stop1: stops.length >= 2 ? stops[0].color : previous.stop1,
        stop2: stops.length >= 2 ? stops[stops.length - 1].color : previous.stop2,
      };
    }
    return { mode: 'solid', ...previous };
  }
  return {
    mode: 'solid',
    solid: typeof fill === 'string' && fill ? fill : previous.solid,
    stop1: previous.stop1,
    stop2: previous.stop2,
  };
}
