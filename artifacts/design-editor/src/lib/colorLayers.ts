/**
 * Color Eraser & Replacer for shapes, vectors, text and groups.
 *
 * These layers are not flattened: matching colours are rewritten in the layer's
 * own paint values (fill, stroke, gradients, patterns, per-character styles,
 * effects), so geometry, transforms and text editing are preserved. Colour
 * matching, feather, shade preservation and strength all come from the same
 * pixel engine the image path uses.
 */
import { Color, Shadow, type Canvas, type FabricObject, type TMat2D } from 'fabric';
import { MAX_COLOR_TOOL_PIXELS, applyColorOp, type ColorOpParams } from '@/lib/colorReplace';

type Rgb = [number, number, number];
type Source = HTMLImageElement | HTMLCanvasElement;
/* eslint-disable @typescript-eslint/no-explicit-any */
type Node = any;

export interface LayerSample {
  rgb: Rgb;
  /** The exact part that was hit (a child for groups, otherwise the layer). */
  node: FabricObject;
}

export interface LayerColorSession {
  root: FabricObject;
  retarget: (sample: LayerSample) => void;
  /** Previews the edit from the original colours. Returns the number of changed values. */
  render: (params: ColorOpParams) => number;
  /** Shows the original colours again; the session stays usable. */
  suspend: () => void;
  /** Ends the session with the original colours. */
  restore: () => void;
  /** Keeps the previewed colours as the layer's real values. */
  commit: () => void;
}

const EFFECT_KEYS = ['_depth3d', '_innerShadow', '_glow', '_contactShadow', '_castShadow'];
const GRADIENT_STEP = 1 / 32;

const childrenOf = (node: Node): Node[] => (typeof node.getObjects === 'function' ? node.getObjects() : []);

/* ───────────────────────────── sampling ───────────────────────────── */

/**
 * Renders one layer on its own, exactly as it appears on screen, and reads the
 * colour under the pointer. `radius` (CSS px) lets thin glyphs and strokes be hit.
 */
export function sampleLayer(
  canvas: Canvas,
  root: FabricObject,
  scene: { x: number; y: number },
  radius: number,
): LayerSample | null {
  const ratio = canvas.getRetinaScaling();
  const vpt = canvas.viewportTransform;
  const x = Math.round((scene.x * vpt[0] + scene.y * vpt[2] + vpt[4]) * ratio);
  const y = Math.round((scene.x * vpt[1] + scene.y * vpt[3] + vpt[5]) * ratio);
  const reach = Math.round(radius * ratio);

  const off = document.createElement('canvas');
  off.width = canvas.lowerCanvasEl.width;
  off.height = canvas.lowerCanvasEl.height;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx || x < 0 || y < 0 || x >= off.width || y >= off.height) return null;

  const read = (node: Node, parent?: TMat2D): Rgb | null => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, off.width, off.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.transform(...(vpt as [number, number, number, number, number, number]));
    if (parent) ctx.transform(...(parent as [number, number, number, number, number, number]));
    node.render(ctx);
    const size = reach * 2 + 1;
    const data = ctx.getImageData(x - reach, y - reach, size, size).data;
    let best: Rgb | null = null;
    let bestDistance = Infinity;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const i = (row * size + col) * 4;
        const d = Math.hypot(col - reach, row - reach);
        // Prefer solid pixels over faint antialiased edges.
        const score = d + (data[i + 3] < 128 ? size : 0);
        if (data[i + 3] <= 8 || d > reach || score >= bestDistance) continue;
        bestDistance = score;
        best = [data[i], data[i + 1], data[i + 2]];
      }
    }
    return best;
  };

  try {
    const rgb = read(root);
    if (!rgb) return null;
    let node: Node = root;
    // Walk down to the top-most child under the pointer (used by "Contiguous").
    for (let depth = 0; depth < 8; depth++) {
      const parent = node.calcTransformMatrix() as TMat2D;
      const hit = [...childrenOf(node)].reverse().find((child) => child.visible !== false && read(child, parent));
      if (!hit) break;
      node = hit;
    }
    return { rgb, node: node as FabricObject };
  } catch {
    return null; // tainted source
  }
}

/* ───────────────────────────── editing ───────────────────────────── */

interface Slot {
  node: Node;
  key: string;
  before: any;
  after: any;
}

export function createLayerColorSession(root: FabricObject, first: LayerSample): LayerColorSession {
  let target = first;
  let slots: Slot[] = [];
  const bitmaps = new WeakMap<object, { data: ImageData } | null>();

  /** Runs RGBA values through the shared engine, with the sampled colour as the seed. */
  const remap = (rgba: ArrayLike<number>, params: ColorOpParams): Uint8ClampedArray => {
    const src = new Uint8ClampedArray(rgba.length + 4);
    src.set([...target.rgb, 255]);
    src.set(rgba, 4);
    const out = new Uint8ClampedArray(src.length);
    applyColorOp(src, out, src.length / 4, 1, 0, 0, { ...params, contiguous: false });
    return out.subarray(4);
  };

  /** Returns the input string untouched when the colour does not match. */
  const paintString = (value: string, params: ColorOpParams): string => {
    if (!value || value === 'transparent') return value;
    const [r, g, b, a = 1] = new Color(value).getSource();
    const src = [r, g, b, Math.round(a * 255)];
    const out = remap(src, params);
    if (src.every((v, i) => v === out[i])) return value;
    return `rgba(${out[0]},${out[1]},${out[2]},${+(out[3] / 255).toFixed(3)})`;
  };

  /** Adds in-between stops only where a ramp passes through the target colour. */
  const gradientStops = (stops: any[], params: ColorOpParams): any[] => {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    let changed = false;
    const edit = (stop: any) => {
      const color = paintString(stop.color, params);
      if (color !== stop.color) changed = true;
      return { ...stop, color };
    };
    const result: any[] = [];
    sorted.forEach((stop, i) => {
      result.push(edit(stop));
      const next = sorted[i + 1];
      if (!next || next.color === stop.color || next.offset - stop.offset <= GRADIENT_STEP) return;
      const from = new Color(stop.color).getSource();
      const to = new Color(next.color).getSource();
      const count = Math.ceil((next.offset - stop.offset) / GRADIENT_STEP);
      let hit = false;
      const between = Array.from({ length: count - 1 }, (_, n) => {
        const t = (n + 1) / count;
        const mix = [0, 1, 2, 3].map((c) => (from[c] ?? 1) + ((to[c] ?? 1) - (from[c] ?? 1)) * t);
        const color = `rgba(${Math.round(mix[0])},${Math.round(mix[1])},${Math.round(mix[2])},${+mix[3].toFixed(3)})`;
        const edited = paintString(color, params);
        if (edited !== color) hit = changed = true;
        return { offset: stop.offset + (next.offset - stop.offset) * t, color: edited };
      });
      if (hit) result.push(...between);
    });
    return changed ? result : stops;
  };

  const bitmap = (source: Source, params: ColorOpParams): HTMLCanvasElement | null => {
    let cached = bitmaps.get(source);
    if (cached === undefined) {
      cached = null;
      const width = (source as HTMLImageElement).naturalWidth || source.width;
      const height = (source as HTMLImageElement).naturalHeight || source.height;
      if (width && height && width * height <= MAX_COLOR_TOOL_PIXELS) {
        try {
          const tmp = document.createElement('canvas');
          tmp.width = width;
          tmp.height = height;
          const tctx = tmp.getContext('2d', { willReadFrequently: true })!;
          tctx.drawImage(source, 0, 0);
          cached = { data: tctx.getImageData(0, 0, width, height) };
        } catch { /* cross-origin source: leave it unchanged */ }
      }
      bitmaps.set(source, cached);
    }
    if (!cached) return null;
    const { data } = cached;
    const out = remap(data.data, params);
    if (out.every((v, i) => v === data.data[i])) return null;
    const work = document.createElement('canvas');
    work.width = data.width;
    work.height = data.height;
    work.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out), data.width, data.height), 0, 0);
    return work;
  };

  /** A gradient or pattern copy with new colours; the original object is never mutated. */
  const paint = (value: any, params: ColorOpParams): any => {
    if (typeof value === 'string') return paintString(value, params);
    if (value?.colorStops) {
      const colorStops = gradientStops(value.colorStops, params);
      return colorStops === value.colorStops ? value : Object.assign(Object.create(Object.getPrototypeOf(value)), value, { colorStops });
    }
    if (value?.source) {
      const source = bitmap(value.source, params);
      return source ? Object.assign(Object.create(Object.getPrototypeOf(value)), value, { source }) : value;
    }
    return value;
  };

  const collect = (node: Node, params: ColorOpParams, found: Slot[]) => {
    const add = (key: string, after: any) => {
      if (after !== node[key]) found.push({ node, key, before: node[key], after });
    };
    const children = childrenOf(node);
    const isImage = node.type === 'image';

    // Groups and images carry a default black fill that is never drawn.
    if (!children.length && !isImage) add('fill', paint(node.fill, params));
    if (!children.length && node.strokeWidth > 0) add('stroke', paint(node.stroke, params));
    add('backgroundColor', paint(node.backgroundColor, params));
    if ('textBackgroundColor' in node) add('textBackgroundColor', paint(node.textBackgroundColor, params));

    if (node.shadow?.color) {
      const color = paintString(node.shadow.color, params);
      if (color !== node.shadow.color) add('shadow', new Shadow({ ...node.shadow.toObject(), color }));
    }

    EFFECT_KEYS.forEach((key) => {
      const effect = node[key];
      if (!effect?.color || effect.enabled === false) return;
      const color = paintString(effect.color, params);
      if (color !== effect.color) add(key, { ...effect, color });
    });

    if (node.textEffects?.stack) {
      let changed = false;
      const stack = node.textEffects.stack.map((item: any) => {
        const next = { ...item };
        for (const key of ['color', 'coreColor']) {
          if (!item[key]) continue;
          next[key] = paintString(item[key], params);
          if (next[key] !== item[key]) changed = true;
        }
        return next;
      });
      if (changed) add('textEffects', { ...node.textEffects, stack });
    }

    // Per-character colours (rich text), in both Fabric's map and the editor's spans.
    const editStyle = (style: any, onChange: () => void) => {
      const next = { ...style };
      for (const key of ['fill', 'stroke', 'textBackgroundColor']) {
        if (!style[key]) continue;
        next[key] = paint(style[key], params);
        if (next[key] !== style[key]) onChange();
      }
      return next;
    };
    let styled = false;
    const mark = () => { styled = true; };
    if (node.styles && Object.keys(node.styles).length) {
      const styles = Object.fromEntries(Object.entries(node.styles).map(([line, chars]: [string, any]) => [
        line,
        Object.fromEntries(Object.entries(chars).map(([index, style]) => [index, editStyle(style, mark)])),
      ]));
      if (styled) add('styles', styles);
    }
    if (node.characterSpans?.length) {
      styled = false;
      const spans = node.characterSpans.map((span: any) => editStyle(span, mark));
      if (styled) add('characterSpans', spans);
    }

    // Keeps the Color Studio's editable gradient in step with the fill.
    const config = node._gradientConfig;
    if (config?.stops) {
      const stops = gradientStops(config.stops, params);
      if (stops !== config.stops) add('_gradientConfig', { ...config, stops });
    }

    if (isImage) {
      const element = node._originalElement ?? node.getElement();
      const work = element ? bitmap(element, params) : null;
      if (work) {
        found.push({
          node,
          key: '__element',
          before: { element, size: { width: node.width, height: node.height } },
          after: { element: work, size: { width: node.width, height: node.height } },
        });
      }
    }

    children.forEach((child) => collect(child, params, found));
  };

  const invalidate = (node: Node) => {
    for (let current = node; current; current = current.group) current.dirty = true;
  };

  const write = (side: 'before' | 'after') => {
    slots.forEach((slot) => {
      const value = slot[side];
      if (slot.key === '__element') slot.node.setElement(value.element, value.size);
      else slot.node[slot.key] = value;
      invalidate(slot.node);
    });
  };

  // History, autosave and duplicate must keep seeing the original colours until
  // Apply, so serialisation briefly swaps them back in.
  const host = root as Node;
  const hadOwn = Object.prototype.hasOwnProperty.call(host, 'toObject');
  const serialise = host.toObject;
  let previewing = false;
  host.toObject = function (this: unknown, ...args: unknown[]) {
    const swap = previewing;
    if (swap) write('before');
    try {
      return serialise.apply(this, args);
    } finally {
      if (swap) write('after');
    }
  };
  const release = () => {
    if (hadOwn) host.toObject = serialise;
    else delete host.toObject;
  };

  const revert = () => {
    if (previewing) write('before');
    previewing = false;
  };

  return {
    root,
    retarget: (sample) => { target = sample; },
    render: (params) => {
      revert();
      slots = [];
      collect(params.contiguous ? target.node : root, params, slots);
      write('after');
      previewing = true;
      return slots.length;
    },
    suspend: revert,
    restore: () => {
      revert();
      slots = [];
      release();
    },
    commit: () => {
      previewing = false;
      slots = [];
      release();
    },
  };
}
