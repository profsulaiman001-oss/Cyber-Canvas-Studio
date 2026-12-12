import { Shadow, type FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import type { CanvasTextProperties, TextEffectState } from '@/types/canvas';

/**
 * PSD-style Text Effect presets.
 *
 * A preset is only a recipe: applying one writes the SAME per-object state the
 * Color, Stroke, Shadow and 3D Extrusion studios write (fill / `_gradientConfig`,
 * `stroke`, `shadow`, `_innerShadow`, `_depth3d`), so every value stays fully
 * editable in those studios afterwards. Nothing here renders anything itself.
 */

export type TextEffectCategoryId = 'chrome' | 'sculpted' | 'neon' | 'retro';

export const TEXT_EFFECT_CATEGORIES: Array<{ id: TextEffectCategoryId; label: string }> = [
  { id: 'chrome', label: 'Chrome & Metallic' },
  { id: 'sculpted', label: '3D & Sculpted' },
  { id: 'neon', label: 'Neon & Glow' },
  { id: 'retro', label: 'Retro, Comic & Poster' },
];

type GradientStops = Array<{ offset: number; color: string }>;

export interface TextEffectFill {
  type: 'solid' | 'linear' | 'radial' | 'angular';
  /** Solid colour. */
  color?: string;
  stops?: GradientStops;
  /** Linear: 0 = left→right, 90 = top→bottom. Angular: start angle. */
  angle?: number;
}

export interface TextEffectStroke {
  color: string;
  /** Visible stroke thickness in px. */
  width: number;
  /** 0-100. */
  opacity?: number;
  /** Outer strokes are painted behind the glyph so thin fonts are never eaten. */
  outer?: boolean;
}

export interface TextEffectShadow {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  /** 0-100. */
  opacity: number;
}

export interface TextEffectDepth {
  steps: number;
  color: string;
  depthAngle: number;
  lightAngle: number;
  lighting: 'matte' | 'studio' | 'chrome';
  /** Overrides applied on top of the lighting preset. */
  overrides?: Partial<TextEffectLightingValues>;
}

export interface TextEffectLightingValues {
  lightIntensity: number;
  shadowDepth: number;
  shadowFalloff: number;
  specularHardness: number;
  darkenIntensity: number;
  bevel: boolean;
  bevelTaper: number;
}

/** Same values as the Matte / Studio / Chrome presets in the 3D Extrusion Studio. */
export const TEXT_EFFECT_LIGHTING: Record<'matte' | 'studio' | 'chrome', TextEffectLightingValues> = {
  matte: { lightIntensity: 58, shadowDepth: 62, shadowFalloff: 82, specularHardness: 10, darkenIntensity: 52, bevel: false, bevelTaper: 18 },
  studio: { lightIntensity: 76, shadowDepth: 48, shadowFalloff: 62, specularHardness: 42, darkenIntensity: 40, bevel: true, bevelTaper: 20 },
  chrome: { lightIntensity: 100, shadowDepth: 38, shadowFalloff: 35, specularHardness: 92, darkenIntensity: 44, bevel: true, bevelTaper: 12 },
};

export interface TextEffectPreset {
  id: string;
  label: string;
  category: TextEffectCategoryId;
  description: string;
  /** Tile preview, CSS only. */
  preview: { fill: string; outline?: string; glow?: string };
  fill: TextEffectFill;
  stroke?: TextEffectStroke;
  dropShadow?: TextEffectShadow;
  innerShadow?: TextEffectShadow;
  depth?: TextEffectDepth;
}

export const NO_TEXT_EFFECT_ID = 'none';

export const TEXT_EFFECT_PRESETS: TextEffectPreset[] = [
  /* ── Chrome & Metallic ── */
  {
    id: 'liquid-chrome',
    label: 'Liquid Chrome',
    category: 'chrome',
    description: 'Mirror horizon, hard specular bevel',
    preview: { fill: 'linear-gradient(180deg,#ffffff 0%,#bcd9f5 38%,#2a3d57 52%,#a9cbee 70%,#f4faff 100%)', outline: '#0b1220' },
    fill: {
      type: 'linear', angle: 90,
      stops: [
        { offset: 0, color: '#ffffff' }, { offset: 0.24, color: '#bcd9f5' }, { offset: 0.47, color: '#4f78a3' },
        { offset: 0.52, color: '#1a2740' }, { offset: 0.6, color: '#8fb6dd' }, { offset: 0.82, color: '#eaf5ff' }, { offset: 1, color: '#7b9fc4' },
      ],
    },
    stroke: { color: '#0b1220', width: 2, opacity: 100, outer: true },
    dropShadow: { color: '#000000', blur: 10, offsetX: 12, offsetY: 16, opacity: 55 },
    innerShadow: { color: '#ffffff', blur: 2, offsetX: 2, offsetY: 2, opacity: 75 },
    depth: { steps: 6, color: '#27405f', depthAngle: 45, lightAngle: 315, lighting: 'chrome' },
  },
  {
    id: 'molten-gold',
    label: 'Molten Gold',
    category: 'chrome',
    description: 'Warm amber gradient, studio light',
    preview: { fill: 'linear-gradient(180deg,#fff3b0 0%,#f7c948 32%,#b86a0c 52%,#ffd86b 70%,#8a4a07 100%)', outline: '#5a2a00', glow: '0 3px 8px rgba(120,50,0,.6)' },
    fill: {
      type: 'linear', angle: 90,
      stops: [
        { offset: 0, color: '#fff3b0' }, { offset: 0.3, color: '#f7c948' }, { offset: 0.5, color: '#b86a0c' },
        { offset: 0.64, color: '#ffd86b' }, { offset: 1, color: '#8a4a07' },
      ],
    },
    stroke: { color: '#5a2a00', width: 2, opacity: 100, outer: true },
    dropShadow: { color: '#783200', blur: 14, offsetX: 10, offsetY: 18, opacity: 55 },
    innerShadow: { color: '#fff2b8', blur: 2, offsetX: 2, offsetY: 2, opacity: 80 },
    depth: { steps: 7, color: '#8a4f0a', depthAngle: 45, lightAngle: 315, lighting: 'studio', overrides: { specularHardness: 70 } },
  },
  {
    id: 'gunmetal',
    label: 'Brushed Titanium',
    category: 'chrome',
    description: 'Satin gunmetal, matte bevel',
    preview: { fill: 'linear-gradient(115deg,#e4e8ee 0%,#9aa3ad 30%,#5b636d 52%,#aab2bb 74%,#3c424a 100%)', outline: '#14181d' },
    fill: {
      type: 'linear', angle: 115,
      stops: [
        { offset: 0, color: '#e4e8ee' }, { offset: 0.3, color: '#9aa3ad' }, { offset: 0.52, color: '#5b636d' },
        { offset: 0.74, color: '#aab2bb' }, { offset: 1, color: '#3c424a' },
      ],
    },
    stroke: { color: '#14181d', width: 2, opacity: 100, outer: true },
    dropShadow: { color: '#000000', blur: 9, offsetX: 8, offsetY: 12, opacity: 50 },
    innerShadow: { color: '#ffffff', blur: 1, offsetX: 1, offsetY: 1, opacity: 40 },
    depth: { steps: 5, color: '#3a4048', depthAngle: 45, lightAngle: 300, lighting: 'matte', overrides: { bevel: true, bevelTaper: 14, specularHardness: 22 } },
  },
  {
    id: 'holo-foil',
    label: 'Holographic Foil',
    category: 'chrome',
    description: 'Angular pastel sweep, soft glow',
    preview: { fill: 'conic-gradient(from 20deg,#ff7ad9,#7af7ff,#b9ff7a,#fff27a,#ff9a7a,#c27aff,#ff7ad9)', outline: 'rgba(255,255,255,.7)', glow: '0 0 8px rgba(122,255,255,.6)' },
    fill: {
      type: 'angular', angle: 20,
      stops: [
        { offset: 0, color: '#ff7ad9' }, { offset: 0.17, color: '#7af7ff' }, { offset: 0.34, color: '#b9ff7a' },
        { offset: 0.5, color: '#fff27a' }, { offset: 0.67, color: '#ff9a7a' }, { offset: 0.84, color: '#c27aff' }, { offset: 1, color: '#ff7ad9' },
      ],
    },
    stroke: { color: '#ffffff', width: 1.5, opacity: 65, outer: true },
    dropShadow: { color: '#7af7ff', blur: 16, offsetX: 4, offsetY: 6, opacity: 45 },
    innerShadow: { color: '#ffffff', blur: 2, offsetX: 1, offsetY: 1, opacity: 45 },
    depth: { steps: 3, color: '#5b4fb0', depthAngle: 45, lightAngle: 315, lighting: 'chrome', overrides: { specularHardness: 80, lightIntensity: 90 } },
  },

  /* ── 3D & Sculpted ── */
  {
    id: 'block-extrude',
    label: 'Heavy 3D Block',
    category: 'sculpted',
    description: 'Deep matte extrusion, hard edge',
    preview: { fill: 'linear-gradient(180deg,#ffe14d,#ffb300)', outline: '#1a1200', glow: '4px 5px 0 #b36b00' },
    fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ffe14d' }, { offset: 1, color: '#ffb300' }] },
    stroke: { color: '#1a1200', width: 3, opacity: 100, outer: true },
    dropShadow: { color: '#000000', blur: 8, offsetX: 34, offsetY: 42, opacity: 45 },
    depth: { steps: 18, color: '#b36b00', depthAngle: 45, lightAngle: 315, lighting: 'matte', overrides: { bevel: false } },
  },
  {
    id: 'puff-inflated',
    label: 'Inflated Puff',
    category: 'sculpted',
    description: 'Smooth bevel taper, soft shadows',
    preview: { fill: 'radial-gradient(circle at 35% 30%,#ffd1f0,#ff6ec7 60%,#c2268f)', glow: '0 4px 8px rgba(90,0,60,.45)' },
    fill: {
      type: 'radial',
      stops: [{ offset: 0, color: '#ffd1f0' }, { offset: 0.6, color: '#ff6ec7' }, { offset: 1, color: '#c2268f' }],
    },
    dropShadow: { color: '#5a003c', blur: 18, offsetX: 6, offsetY: 16, opacity: 40 },
    innerShadow: { color: '#ffffff', blur: 8, offsetX: 3, offsetY: 4, opacity: 60 },
    depth: { steps: 8, color: '#b02a86', depthAngle: 90, lightAngle: 300, lighting: 'matte', overrides: { bevel: true, bevelTaper: 38, specularHardness: 14, darkenIntensity: 34, lightIntensity: 70 } },
  },
  {
    id: 'carved-embossed',
    label: 'Carved / Embossed',
    category: 'sculpted',
    description: 'Recessed letterpress with a rim light',
    preview: { fill: 'linear-gradient(180deg,#b9c0cb,#d6dbe3)', outline: 'rgba(255,255,255,.8)', glow: '0 1px 0 rgba(255,255,255,.9)' },
    fill: { type: 'solid', color: '#cdd3dc' },
    stroke: { color: '#ffffff', width: 1, opacity: 70, outer: true },
    dropShadow: { color: '#ffffff', blur: 0, offsetX: 0, offsetY: 2, opacity: 70 },
    innerShadow: { color: '#1c2430', blur: 4, offsetX: 3, offsetY: 4, opacity: 78 },
  },
  {
    id: 'frosted-ice',
    label: 'Frosted Ice / Glass',
    category: 'sculpted',
    description: 'Translucent body, bright rim',
    preview: { fill: 'linear-gradient(180deg,rgba(244,253,255,.95),rgba(143,208,245,.8))', outline: 'rgba(255,255,255,.9)', glow: '0 0 8px rgba(89,185,255,.7)' },
    fill: {
      type: 'linear', angle: 90,
      stops: [
        { offset: 0, color: 'rgba(244,253,255,0.92)' }, { offset: 0.5, color: 'rgba(191,233,255,0.78)' }, { offset: 1, color: 'rgba(143,208,245,0.7)' },
      ],
    },
    stroke: { color: '#ffffff', width: 1.5, opacity: 85, outer: true },
    dropShadow: { color: '#3aa8ff', blur: 14, offsetX: 3, offsetY: 8, opacity: 40 },
    innerShadow: { color: '#ffffff', blur: 8, offsetX: 0, offsetY: 0, opacity: 65 },
    depth: { steps: 4, color: '#9ed8f5', depthAngle: 45, lightAngle: 315, lighting: 'studio', overrides: { specularHardness: 60, lightIntensity: 80, darkenIntensity: 20, shadowDepth: 20, bevelTaper: 10 } },
  },

  /* ── Neon & Glow ── */
  {
    id: 'cyber-cyan-neon',
    label: 'Cyber Cyan Neon',
    category: 'neon',
    description: 'White-hot core, cyan tube glow',
    preview: { fill: 'linear-gradient(180deg,#eaffff,#9ffcff)', outline: '#00f5ff', glow: '0 0 10px #00f5ff' },
    fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#f2ffff' }, { offset: 1, color: '#a8fdff' }] },
    stroke: { color: '#00f5ff', width: 2.5, opacity: 100, outer: true },
    dropShadow: { color: '#00f5ff', blur: 28, offsetX: 0, offsetY: 0, opacity: 90 },
    innerShadow: { color: '#00f5ff', blur: 6, offsetX: 0, offsetY: 0, opacity: 55 },
  },
  {
    id: 'plasma-magenta',
    label: 'Electric Plasma',
    category: 'neon',
    description: 'Magenta plasma with a hot rim',
    preview: { fill: 'linear-gradient(180deg,#fff0ff,#ff6bff)', outline: '#ff2bd6', glow: '0 0 10px #ff2bd6' },
    fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#fff0ff' }, { offset: 0.55, color: '#ff8cf5' }, { offset: 1, color: '#ff4fe0' }] },
    stroke: { color: '#ff2bd6', width: 2.5, opacity: 100, outer: true },
    dropShadow: { color: '#ff2bd6', blur: 30, offsetX: 0, offsetY: 0, opacity: 90 },
    innerShadow: { color: '#ff00cc', blur: 8, offsetX: 0, offsetY: 0, opacity: 60 },
  },
  {
    id: 'rgb-split',
    label: 'RGB Chromatic Split',
    category: 'neon',
    description: 'Magenta / cyan channel fringe',
    preview: { fill: '#ffffff', glow: '-3px 0 0 #ff1f8f, 3px 0 0 #00f2fe' },
    fill: { type: 'solid', color: '#ffffff' },
    // The magenta channel is a flat 4px extrusion to the left; the cyan channel
    // is the drop shadow, offset so it lands 4px to the right of the face.
    dropShadow: { color: '#00f2fe', blur: 0, offsetX: 4, offsetY: 0, opacity: 100 },
    depth: {
      steps: 2, color: '#ff1f8f', depthAngle: 180, lightAngle: 180, lighting: 'matte',
      overrides: { lightIntensity: 0, specularHardness: 0, darkenIntensity: 0, shadowDepth: 0, shadowFalloff: 0, bevel: false },
    },
  },

  /* ── Retro, Comic & Poster ── */
  {
    id: 'synthwave-80s',
    label: 'Retro 80s Synthwave',
    category: 'retro',
    description: 'Sunset-to-chrome fill, deep shadow',
    preview: { fill: 'linear-gradient(180deg,#fff0a8 0%,#ff9f43 34%,#ff2e93 52%,#7b2ff7 70%,#00e5ff 100%)', outline: '#1a0536', glow: '3px 4px 0 #3b0a6e' },
    fill: {
      type: 'linear', angle: 90,
      stops: [
        { offset: 0, color: '#fff0a8' }, { offset: 0.34, color: '#ff9f43' }, { offset: 0.5, color: '#ff2e93' },
        { offset: 0.53, color: '#7b2ff7' }, { offset: 0.78, color: '#4f4cff' }, { offset: 1, color: '#00e5ff' },
      ],
    },
    stroke: { color: '#1a0536', width: 3, opacity: 100, outer: true },
    dropShadow: { color: '#ff2e93', blur: 20, offsetX: 26, offsetY: 34, opacity: 50 },
    innerShadow: { color: '#ffffff', blur: 2, offsetX: 1, offsetY: 2, opacity: 50 },
    depth: { steps: 14, color: '#3b0a6e', depthAngle: 45, lightAngle: 315, lighting: 'studio', overrides: { specularHardness: 55 } },
  },
  {
    id: 'comic-sticker',
    label: 'Comic / Die-Cut Sticker',
    category: 'retro',
    description: 'Thick white die-cut, hard offset shadow',
    preview: { fill: '#ff3d71', outline: '#ffffff', glow: '4px 4px 0 rgba(0,0,0,.6)' },
    fill: { type: 'solid', color: '#ff3d71' },
    stroke: { color: '#ffffff', width: 9, opacity: 100, outer: true },
    dropShadow: { color: '#000000', blur: 0, offsetX: 7, offsetY: 7, opacity: 60 },
  },
  {
    id: 'editorial-poster',
    label: 'Bold Editorial Poster',
    category: 'retro',
    description: 'Flat red block, ink outline, hard cast',
    preview: { fill: '#fffaf0', outline: '#0b0b0b', glow: '3px 3px 0 #d6281f' },
    fill: { type: 'solid', color: '#fffaf0' },
    stroke: { color: '#0b0b0b', width: 3, opacity: 100, outer: true },
    dropShadow: { color: '#000000', blur: 0, offsetX: 16, offsetY: 18, opacity: 90 },
    depth: {
      steps: 6, color: '#d6281f', depthAngle: 45, lightAngle: 45, lighting: 'matte',
      overrides: { lightIntensity: 0, specularHardness: 0, darkenIntensity: 0, shadowDepth: 0, shadowFalloff: 0, bevel: false },
    },
  },
];

export function getTextEffectPreset(id: string | null | undefined): TextEffectPreset | undefined {
  return TEXT_EFFECT_PRESETS.find((preset) => preset.id === id);
}

export function getAppliedTextEffectId(object: unknown): string | null {
  return (object as CanvasTextProperties | null)?._textEffect?.id ?? null;
}

/* ─── Apply / reset ─── */

type EffectController = Pick<CanvasController, 'applyGradientFill' | 'getCanvas' | 'pushUndoNow'>;
type EffectTarget = FabricObject & CanvasTextProperties & {
  _innerShadow?: unknown;
  _depth3d?: unknown;
  _glow?: unknown;
  _gradientConfig?: Record<string, unknown> | undefined;
};

function hexToRgba(hex: string, opacityPercent: number): string {
  const value = hex.replace('#', '');
  const expanded = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.slice(0, 6).padEnd(6, '0');
  const red = parseInt(expanded.slice(0, 2), 16) || 0;
  const green = parseInt(expanded.slice(2, 4), 16) || 0;
  const blue = parseInt(expanded.slice(4, 6), 16) || 0;
  return `rgba(${red},${green},${blue},${Math.max(0, Math.min(1, opacityPercent / 100)).toFixed(3)})`;
}

function markDirty(object: FabricObject) {
  object.dirty = true;
  (object as unknown as { setDirty?: (v: boolean) => void }).setDirty?.(true);
  let parent = object.group;
  while (parent) {
    parent.dirty = true;
    parent = parent.group;
  }
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function captureBaseFill(target: EffectTarget): TextEffectState['baseFill'] {
  const gradient = target._gradientConfig;
  if (gradient && Array.isArray((gradient as { stops?: unknown }).stops)) return { gradient: cloneJson(gradient) };
  if (typeof target.fill === 'string' && target.fill) return { color: target.fill };
  return { color: '#ffffff' };
}

function setFill(target: EffectTarget, fill: TextEffectFill, controller: EffectController) {
  if (fill.type === 'solid' || !fill.stops?.length) {
    target.set('fill', fill.color ?? fill.stops?.[0]?.color ?? '#ffffff');
    target._gradientConfig = undefined;
    return;
  }
  controller.applyGradientFill(
    target,
    fill.type,
    fill.stops.map((stop) => ({ ...stop })),
    undefined,
    fill.angle ?? 0,
    { x: 0.5, y: 0.5 },
    false,
  );
}

function clearEffectLayers(target: EffectTarget) {
  target.set({
    stroke: undefined,
    strokeWidth: 0,
    strokeDashArray: null,
    paintFirst: 'fill',
    shadow: null,
  });
  target._innerShadow = null;
  target._depth3d = null;
  target._glow = undefined;
}

/**
 * Applies a preset (or `none`) to a text object as ONE undo step. Per-character
 * fills made with the Text panel's range formatting are intentionally left in
 * place; they sit on top of the preset fill.
 */
export function applyTextEffect(
  object: FabricObject | null | undefined,
  presetId: string,
  controller: EffectController,
): boolean {
  if (!object) return false;
  const target = object as EffectTarget;

  if (presetId === NO_TEXT_EFFECT_ID) {
    const base = target._textEffect?.baseFill;
    clearEffectLayers(target);
    // Keep a solid colour the user picked after the preset; otherwise restore
    // the fill the text had before any preset was applied.
    const active = getTextEffectPreset(target._textEffect?.id);
    const presetSolid = active?.fill.type === 'solid' ? active.fill.color : undefined;
    const userSolid = typeof target.fill === 'string' && !target._gradientConfig && target.fill !== presetSolid;
    if (!userSolid && base) {
      if (base.gradient) {
        const g = base.gradient as { type?: 'linear' | 'radial' | 'angular'; stops?: GradientStops; radialRadius?: number | null; angleDeg?: number; origin?: { x: number; y: number } };
        if (g.type && g.stops?.length) {
          controller.applyGradientFill(target, g.type, g.stops, g.radialRadius ?? undefined, g.angleDeg ?? 0, g.origin ?? { x: 0.5, y: 0.5 }, false);
        }
      } else {
        target.set('fill', base.color ?? '#ffffff');
        target._gradientConfig = undefined;
      }
    }
    target._textEffect = undefined;
  } else {
    const preset = getTextEffectPreset(presetId);
    if (!preset) return false;

    const baseFill = target._textEffect?.baseFill ?? captureBaseFill(target);
    clearEffectLayers(target);
    setFill(target, preset.fill, controller);

    if (preset.stroke) {
      const outer = preset.stroke.outer !== false;
      target.set({
        stroke: hexToRgba(preset.stroke.color, preset.stroke.opacity ?? 100),
        // paintFirst:'stroke' hides the inner half of a centred stroke, so the
        // stored width is doubled to keep the visible outer width as designed.
        strokeWidth: outer ? preset.stroke.width * 2 : preset.stroke.width,
        paintFirst: outer ? 'stroke' : 'fill',
        strokeLineJoin: 'round',
        strokeLineCap: 'round',
        strokeUniform: true,
      });
    }

    if (preset.dropShadow) {
      const s = preset.dropShadow;
      target.set('shadow', new Shadow({
        color: hexToRgba(s.color, s.opacity),
        blur: s.blur,
        offsetX: s.offsetX,
        offsetY: s.offsetY,
      }));
    }

    if (preset.innerShadow) {
      target._innerShadow = { enabled: true, ...preset.innerShadow };
    }

    if (preset.depth) {
      const d = preset.depth;
      const lighting = { ...TEXT_EFFECT_LIGHTING[d.lighting], ...(d.overrides ?? {}) };
      target._depth3d = {
        enabled: true,
        steps: d.steps,
        color: d.color,
        angle: d.depthAngle,
        depthAngle: d.depthAngle,
        lightAngle: d.lightAngle,
        ...lighting,
        autoShade: false,
      };
    }

    target._textEffect = { id: preset.id, baseFill };
  }

  target.setCoords();
  markDirty(target);
  controller.getCanvas()?.requestRenderAll();
  controller.pushUndoNow();
  return true;
}
