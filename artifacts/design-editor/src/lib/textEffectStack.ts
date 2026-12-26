import { Shadow } from 'fabric';

export type FxType = 'backing-box' | 'hard-shadow' | 'extrude-3d' | 'outline' | 'fill' | 'neon';
export interface TextEffectItem { id: string; type: FxType; enabled: boolean; opacity: number; [k: string]: any }
export interface TextEffects { stack: TextEffectItem[]; presetId?: string }

export const FX_DEFAULTS: Record<FxType, Record<string, any>> = {
  'backing-box': { color: '#111827', paddingX: 14, paddingY: 4, radius: 16, tightWrap: true },
  'hard-shadow': { color: '#000000', angle: 45, distance: 10, doubleStep: false },
  'extrude-3d': { color: '#334155', angle: 45, depth: 16, steps: 16 },
  outline: { color: '#000000', width: 4, join: 'round', knockout: false },
  fill: { color: '', knockout: false },
  neon: { color: '#22d3ee', coreColor: '#ffffff', spread: 32, intensity: 1, passes: 4, flickerSafe: true },
};

export const makeFx = (type: FxType, over: Record<string, any> = {}): TextEffectItem =>
  ({ id: Math.random().toString(36).slice(2, 9), type, enabled: true, opacity: 1, ...FX_DEFAULTS[type], ...over });

export const FX_PRESETS: Record<string, () => TextEffectItem[]> = {
  'Comic Pop': () => [makeFx('hard-shadow'), makeFx('outline', { width: 6 }), makeFx('fill', { color: '#fde047' })],
  '3D Slab': () => [makeFx('hard-shadow', { distance: 24, color: '#020617' }), makeFx('extrude-3d'), makeFx('fill', { color: '#f8fafc' })],
  'Hollow Cut': () => [makeFx('outline', { width: 3, color: '#22d3ee', knockout: true }), makeFx('fill', { knockout: true })],
  'Neon Sign': () => [makeFx('neon', { color: '#d946ef', spread: 48 }), makeFx('neon')],
  'Editorial Pill': () => [makeFx('backing-box', { color: '#f8fafc', radius: 40 }), makeFx('fill', { color: '#0f172a' })],
};

const active = (o: any): TextEffectItem[] => (o.textEffects?.stack ?? []).filter((i: TextEffectItem) => i.enabled);

/** Extra room the effects need around the layer (used by the kinetic-text scratch canvas). */
export const fxPad = (o: any) => active(o).reduce((m, i) =>
  Math.max(m, (i.spread ?? 0) * 2, (i.distance ?? 0) * 2, i.depth ?? 0, i.width ?? 0, i.paddingX ?? 0), 0);

const KEYS = ['fill', 'stroke', 'strokeWidth', 'strokeLineJoin', 'paintFirst', 'shadow', 'opacity', 'styles', 'objectCaching'];
const CLEAR = 'rgba(0,0,0,0)';

function backing(o: any, ctx: CanvasRenderingContext2D, i: TextEffectItem) {
  ctx.save();
  if (o.group) ctx.transform(...(o.calcOwnMatrix() as [number, number, number, number, number, number]));
  else ctx.transform(...(o.calcTransformMatrix() as [number, number, number, number, number, number]));
  ctx.globalAlpha *= i.opacity * (o.opacity ?? 1);
  ctx.fillStyle = i.color;
  const box = (x: number, y: number, w: number, h: number) => {
    ctx.beginPath();
    ctx.roundRect(x - i.paddingX, y - i.paddingY, w + i.paddingX * 2, h + i.paddingY * 2, i.radius);
    ctx.fill();
  };
  if (i.tightWrap && !o.path && o._textLines) {
    let y = -o.height / 2;
    o._textLines.forEach((_: unknown, n: number) => {
      const h = o.getHeightOfLine(n);
      const w = o.getLineWidth(n);
      if (w) box(-o.width / 2 + o._getLineLeftOffset(n), y, w, h / (o.lineHeight || 1));
      y += h;
    });
  } else box(-o.width / 2, -o.height / 2, o.width, o.height);
  ctx.restore();
}

export const LAYER_PRESETS: Record<string, () => TextEffectItem[]> = {
  Sticker: () => [makeFx('hard-shadow', { distance: 8, opacity: 0.35 }), makeFx('outline', { width: 8, color: '#ffffff' })],
  'Offset Shadow': () => [makeFx('hard-shadow', { distance: 16 })],
  '3D Slab': () => [makeFx('extrude-3d', { depth: 20, steps: 20 })],
  'Neon Glow': () => [makeFx('neon', { spread: 40 })],
  'Cyan Outline': () => [makeFx('outline', { color: '#22d3ee' })],
  'Backing Card': () => [makeFx('backing-box', { color: '#0f172a', paddingY: 14 }), makeFx('hard-shadow')],
};

const pool: HTMLCanvasElement[] = [];

/** Shapes, vectors, images and groups: effects are built from the layer's own alpha silhouette. */
function paintLayer(o: any, ctx: CanvasRenderingContext2D, stack: TextEffectItem[], inner: (c: CanvasRenderingContext2D) => void) {
  const m = ctx.getTransform();
  const scale = Math.hypot(m.a, m.b);
  const { width, height } = ctx.canvas;
  const dragging = Boolean(o.canvas?._currentTransform);
  const used: HTMLCanvasElement[] = [];
  const layer = () => {
    const c = pool.pop() ?? document.createElement('canvas');
    c.width = width; c.height = height; // also clears
    used.push(c);
    return [c, c.getContext('2d')!] as const;
  };
  const draw = (img: CanvasImageSource, alpha: number, dx = 0, dy = 0) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, dx, dy);
    ctx.restore();
  };
  try {
    const [sil, sctx] = layer();
    sctx.setTransform(m);
    const shadow = o.shadow;
    o.shadow = null;
    try { inner.call(o, sctx); } finally { o.shadow = shadow; }
    const edge = Math.max(0, ...stack.filter((i) => i.type === 'outline').map((i) => i.width));
    const spreadTo = (src: HTMLCanvasElement, r: number) => {
      const [c, x] = layer();
      x.drawImage(src, 0, 0);
      const n = dragging ? 8 : 32;
      if (r > 0) for (let k = 0; k < n; k++) x.drawImage(src, Math.cos((k / n) * 2 * Math.PI) * r * scale, Math.sin((k / n) * 2 * Math.PI) * r * scale);
      return [c, x] as const;
    };
    const tint = (color: string, grow = 0) => {
      const [c, x] = spreadTo(sil, grow);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = color;
      x.fillRect(0, 0, width, height);
      return c;
    };
    let hollow = false;
    const front: TextEffectItem[] = [];
    for (const i of stack) {
      const a = ((i.angle ?? 0) * Math.PI) / 180;
      const x = Math.cos(a) * scale;
      const y = Math.sin(a) * scale;
      if (i.type === 'backing-box') backing(o, ctx, i);
      else if (i.type === 'hard-shadow') {
        const img = tint(i.color, edge);
        for (const k of i.doubleStep ? [2, 1] : [1]) draw(img, i.opacity * (k === 2 ? 0.5 : 1), x * i.distance * k, y * i.distance * k);
      } else if (i.type === 'extrude-3d') {
        const img = tint(i.color, edge);
        const n = Math.max(1, Math.min(dragging ? 6 : 64, i.steps));
        for (let k = n; k > 0; k--) draw(img, i.opacity, (x * i.depth * k) / n, (y * i.depth * k) / n);
      } else if (i.type === 'outline') {
        const img = tint(i.color, i.width);
        if (i.knockout) {
          const c = img.getContext('2d')!;
          c.globalCompositeOperation = 'destination-out';
          c.drawImage(sil, 0, 0);
        }
        draw(img, i.opacity);
      } else if (i.type === 'neon') {
        const img = tint(i.color, edge);
        const n = dragging ? 2 : i.passes;
        for (let r = 0; r < Math.ceil(i.intensity); r++)
          for (let k = n; k > 0; k--) {
            ctx.save();
            ctx.shadowColor = i.color;
            ctx.shadowBlur = (i.spread * scale * k) / n;
            draw(img, i.opacity * Math.min(1, i.intensity - r));
            ctx.restore();
          }
      } else {
        if (i.knockout) hollow = true;
        else if (i.color) front.push(i);
      }
    }
    if (!hollow) inner.call(o, ctx);
    for (const i of front) draw(tint(i.color), i.opacity);
  } finally {
    pool.push(...used);
  }
}

export function installTextEffectsHook(object: object): void {
  const obj = object as any;
  if (obj.__spxFxHooked) return;
  obj.__spxFxHooked = true;
  const inner = obj.render;
  obj.render = function (this: any, ctx: CanvasRenderingContext2D) {
    const stack = active(this);
    if (!stack.length) return inner.call(this, ctx);
    if (!/text/i.test(String(this.type))) return paintLayer(this, ctx, stack, inner);
    const saved = KEYS.map((k) => this[k]);
    const centre = this.getCenterPoint();
    const dragging = Boolean(this.canvas?._currentTransform);
    const styles = JSON.parse(JSON.stringify(this.styles ?? {}));
    Object.values(styles).forEach((line: any) => Object.values(line).forEach((s: any) => { delete s.fill; delete s.stroke; }));
    const restore = () => KEYS.forEach((k, n) => { this[k] = saved[n]; });
    const pass = (i: TextEffectItem, props: Record<string, any>, dx = 0, dy = 0, alpha = 1) => {
      restore();
      Object.assign(this, { stroke: null, strokeWidth: 0, shadow: null, styles, objectCaching: false }, props);
      this.opacity = saved[KEYS.indexOf('opacity')] * i.opacity * alpha;
      this.dirty = true;
      const moved = this.getCenterPoint();
      ctx.save();
      ctx.translate(centre.x - moved.x + dx, centre.y - moved.y + dy);
      inner.call(this, ctx);
      ctx.restore();
    };
    const solid = (c: string, width = 0) => ({ fill: c, stroke: width ? c : null, strokeWidth: width });
    // A solid slab or shadow follows the outline's width so it does not look thinner than the letters.
    const edge = 2 * Math.max(0, ...stack.filter((i) => i.type === 'outline').map((i) => i.width));
    try {
      for (const i of stack) {
        const a = ((i.angle ?? 0) * Math.PI) / 180;
        const x = Math.cos(a) * (this.scaleX || 1);
        const y = Math.sin(a) * (this.scaleY || 1);
        if (i.type === 'backing-box') backing(this, ctx, i);
        else if (i.type === 'hard-shadow') {
          for (const m of i.doubleStep ? [2, 1] : [1]) pass(i, solid(i.color, edge), x * i.distance * m, y * i.distance * m, m === 2 ? 0.5 : 1);
        } else if (i.type === 'extrude-3d') {
          const n = Math.max(1, Math.min(dragging ? 6 : 64, i.steps));
          for (let s = n; s > 0; s--) pass(i, solid(i.color, edge), (x * i.depth * s) / n, (y * i.depth * s) / n);
        } else if (i.type === 'outline') {
          pass(i, { fill: CLEAR, stroke: i.color, strokeWidth: i.knockout ? i.width : i.width * 2, strokeLineJoin: i.join });
        } else if (i.type === 'fill') {
          if (!i.knockout) pass(i, { fill: i.color || saved[0] });
        } else {
          const n = dragging ? 2 : i.passes;
          const spread = dragging ? Math.min(24, i.spread) : i.spread;
          for (let r = 0; r < Math.ceil(i.intensity); r++)
            for (let s = n; s > 0; s--)
              pass(i, { fill: i.color, shadow: new Shadow({ color: i.color, blur: (spread * s) / n }) }, 0, 0, Math.min(1, i.intensity - r));
          pass(i, { fill: i.coreColor, ...(i.flickerSafe ? { stroke: i.color, strokeWidth: 1 } : {}) });
        }
      }
    } finally {
      restore();
      this.dirty = true;
    }
  };
}
