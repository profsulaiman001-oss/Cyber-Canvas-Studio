/**
 * Brush tip catalogue shared by the stamp engine and the Brush Studio UI.
 *
 * Kept free of Fabric imports so the preview thumbnails in the panel can use
 * exactly the same sprite builder the canvas uses.
 */

export type BrushTip = 'hard-round' | 'soft-round' | 'airbrush' | 'calligraphy' | 'chalk' | 'splatter';
export type BrushBlend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'soft-light';
export type BrushSymmetry = 'off' | 'horizontal' | 'vertical' | 'quad';
export type TipShape = 'round' | 'spray' | 'chalk' | 'splatter';

export interface BrushTipDefaults {
  /** 0–100 — edge softness (Hardness is its inverse). */
  feather: number;
  /** 1–100 % of the tip diameter. */
  spacing: number;
  /** 10–100 % */
  roundness: number;
  /** 0–360° */
  angle: number;
}

export interface BrushTipDef {
  id: BrushTip;
  label: string;
  shape: TipShape;
  defaults: BrushTipDefaults;
}

export const BRUSH_TIPS: readonly BrushTipDef[] = [
  { id: 'hard-round', label: 'Hard round', shape: 'round', defaults: { feather: 0, spacing: 10, roundness: 100, angle: 0 } },
  { id: 'soft-round', label: 'Soft round', shape: 'round', defaults: { feather: 70, spacing: 10, roundness: 100, angle: 0 } },
  { id: 'airbrush', label: 'Airbrush / spray', shape: 'spray', defaults: { feather: 80, spacing: 8, roundness: 100, angle: 0 } },
  { id: 'calligraphy', label: 'Calligraphy (flat)', shape: 'round', defaults: { feather: 0, spacing: 5, roundness: 25, angle: 45 } },
  { id: 'chalk', label: 'Chalk / dry', shape: 'chalk', defaults: { feather: 15, spacing: 14, roundness: 100, angle: 0 } },
  { id: 'splatter', label: 'Splatter / texture', shape: 'splatter', defaults: { feather: 0, spacing: 45, roundness: 100, angle: 0 } },
];

export const DEFAULT_BRUSH_TIP: BrushTip = 'hard-round';

export function getBrushTip(id: BrushTip): BrushTipDef {
  return BRUSH_TIPS.find((tip) => tip.id === id) ?? BRUSH_TIPS[0];
}

export interface BrushBlendDef {
  id: BrushBlend;
  label: string;
  /** Canvas composite operation baked onto the finished stroke layer. */
  composite: GlobalCompositeOperation;
  /** CSS mix-blend-mode used for the live preview while the stroke is drawn. */
  css: string;
}

export const BRUSH_BLENDS: readonly BrushBlendDef[] = [
  { id: 'normal', label: 'Normal', composite: 'source-over', css: 'normal' },
  { id: 'multiply', label: 'Multiply', composite: 'multiply', css: 'multiply' },
  { id: 'screen', label: 'Screen', composite: 'screen', css: 'screen' },
  { id: 'overlay', label: 'Overlay', composite: 'overlay', css: 'overlay' },
  { id: 'darken', label: 'Darken', composite: 'darken', css: 'darken' },
  { id: 'lighten', label: 'Lighten', composite: 'lighten', css: 'lighten' },
  { id: 'soft-light', label: 'Soft light', composite: 'soft-light', css: 'soft-light' },
];

export function getBrushBlend(id: BrushBlend): BrushBlendDef {
  return BRUSH_BLENDS.find((blend) => blend.id === id) ?? BRUSH_BLENDS[0];
}

export const BRUSH_SYMMETRIES: readonly { id: BrushSymmetry; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'vertical', label: 'Vertical' },
  { id: 'quad', label: 'Quad' },
];

/**
 * Mirror copies for each symmetry mode as [flipX, flipY] pairs.
 * `horizontal` mirrors across the horizontal centerline (top ↔ bottom),
 * `vertical` across the vertical centerline (left ↔ right).
 */
export function symmetryMirrors(mode: BrushSymmetry): ReadonlyArray<readonly [0 | 1, 0 | 1]> {
  switch (mode) {
    case 'horizontal': return [[0, 0], [0, 1]];
    case 'vertical': return [[0, 0], [1, 0]];
    case 'quad': return [[0, 0], [1, 0], [0, 1], [1, 1]];
    default: return [[0, 0]];
  }
}

/* ───────── tip sprites ───────── */

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Tiny seeded PRNG so a given tip variant always looks the same. */
export function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Textured tips cycle through a few seeded variants so stamps do not visibly repeat. */
export function tipVariantCount(shape: TipShape): number {
  return shape === 'round' ? 1 : 6;
}

/** Largest sprite bitmap we build; bigger dabs are drawn scaled up from it. */
const MAX_SPRITE_DIAMETER = 512;

export interface TipSpriteSpec {
  shape: TipShape;
  color: string;
  /** Requested dab diameter in bitmap pixels. */
  diameter: number;
  /** 0 (hard) – 1 (fully soft). */
  softness: number;
  /** 0.1 – 1 */
  roundness: number;
  variant?: number;
}

export interface TipSprite {
  canvas: HTMLCanvasElement;
  /** Bitmap side length in pixels (diameter + 2px of padding). */
  side: number;
  /** Diameter, in bitmap pixels, that this sprite actually represents. */
  diameter: number;
}

export function buildTipSprite(spec: TipSpriteSpec): TipSprite {
  const diameter = clamp(spec.diameter, 1, MAX_SPRITE_DIAMETER);
  const side = Math.max(2, Math.ceil(diameter) + 2);
  const roundness = clamp(spec.roundness, 0.1, 1);
  const softness = clamp(spec.softness, 0, 1);
  const r = Math.max(0.5, diameter / 2);
  const c = side / 2;

  const mask = document.createElement('canvas');
  mask.width = side;
  mask.height = side;
  const m = mask.getContext('2d');
  if (!m) return { canvas: mask, side, diameter };

  // Everything is drawn in a circle space that is squashed by `roundness` on y.
  m.translate(c, c);
  m.scale(1, roundness);

  const rand = mulberry32(0x9e3779b1 + (spec.variant ?? 0) * 7919);

  /** A disc that is crisp at softness 0 and has a smoothstep falloff above. */
  const disc = (x: number, y: number, radius: number, alpha: number, soft = softness) => {
    m.globalAlpha = alpha;
    if (soft <= 0.001) {
      m.beginPath();
      m.arc(x, y, Math.max(0.3, radius), 0, Math.PI * 2);
      m.fill();
      return;
    }
    const hard = clamp(1 - soft, 0, 0.98);
    const g = m.createRadialGradient(x, y, 0, x, y, Math.max(0.3, radius));
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(hard, 'rgba(0,0,0,1)');
    const steps = 6;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      g.addColorStop(hard + (1 - hard) * t, `rgba(0,0,0,${(1 - t * t * (3 - 2 * t)).toFixed(3)})`);
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    const prev = m.fillStyle;
    m.fillStyle = g;
    m.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    m.fillStyle = prev;
  };

  m.fillStyle = '#000';

  switch (spec.shape) {
    case 'round':
      disc(0, 0, r, 1);
      break;

    case 'spray': {
      // Soft haze plus a speckle cloud that thins out towards the edge.
      disc(0, 0, r, 0.3, Math.max(0.6, softness));
      const count = clamp(Math.round(r * r * 0.9), 60, 2600);
      const sigma = 0.3 + 0.25 * softness;
      for (let i = 0; i < count; i++) {
        const u = Math.max(1e-6, rand());
        const gauss = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
        const dist = Math.min(1, Math.abs(gauss) * sigma) * r;
        const a = rand() * Math.PI * 2;
        const dot = Math.max(0.35, r * 0.022 * (0.6 + rand() * 0.9));
        m.globalAlpha = 0.45 + rand() * 0.55;
        m.beginPath();
        m.arc(Math.cos(a) * dist, Math.sin(a) * dist, dot, 0, Math.PI * 2);
        m.fill();
      }
      break;
    }

    case 'chalk': {
      // Body of the tip, then erase a dry grain out of it.
      disc(0, 0, r, 1, Math.max(0.1, softness));
      m.globalCompositeOperation = 'destination-out';
      const count = clamp(Math.round(r * r * 1.7), 80, 3600);
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * r * 1.05;
        const dot = Math.max(0.45, r * 0.045 * (0.5 + rand()));
        m.globalAlpha = 0.35 + rand() * 0.65;
        m.beginPath();
        m.arc(Math.cos(a) * dist, Math.sin(a) * dist, dot, 0, Math.PI * 2);
        m.fill();
      }
      m.globalCompositeOperation = 'source-over';
      break;
    }

    case 'splatter': {
      const core = r * (0.3 + rand() * 0.08);
      disc((rand() - 0.5) * r * 0.12, (rand() - 0.5) * r * 0.12, core, 1);
      const blobs = 8 + Math.floor(rand() * 7);
      for (let i = 0; i < blobs; i++) {
        const rad = r * (0.05 + rand() * 0.15);
        const dist = r * (0.3 + rand() * 0.55);
        const a = rand() * Math.PI * 2;
        disc(Math.cos(a) * Math.min(dist, r - rad), Math.sin(a) * Math.min(dist, r - rad), rad, 0.9 + rand() * 0.1);
      }
      const drops = 14 + Math.floor(rand() * 12);
      for (let i = 0; i < drops; i++) {
        const rad = Math.max(0.5, r * (0.018 + rand() * 0.04));
        const dist = Math.min(r - rad, r * (0.35 + rand() * 0.65));
        const a = rand() * Math.PI * 2;
        disc(Math.cos(a) * dist, Math.sin(a) * dist, rad, 0.85 + rand() * 0.15);
      }
      break;
    }
  }

  const sprite = document.createElement('canvas');
  sprite.width = side;
  sprite.height = side;
  const s = sprite.getContext('2d');
  if (!s) return { canvas: mask, side, diameter };
  s.drawImage(mask, 0, 0);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = spec.color;
  s.fillRect(0, 0, side, side);
  return { canvas: sprite, side, diameter };
}
