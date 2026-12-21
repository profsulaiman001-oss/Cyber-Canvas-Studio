/**
 * One-Click Animation Themes with Smart Hierarchy Stagger (Animation Phase 5B).
 *
 * A theme is NOT a new animation system. It only writes the same optional
 * `layer.animation` fields the Animation Studio and the Timeline clip bars already
 * read and edit (`in` / `loop` with preset, duration, delay, easing, intensity and the
 * Phase 5A `by` unit), so every bar a theme creates can still be dragged or
 * edge-resized afterwards, and older `.spx` files, exports and Undo behave as before.
 *
 * Layers are first sorted into four visual tiers (the order a designer would build
 * the page in), then given staggered `delay` values:
 *   1 Stage    large background blocks
 *   2 Media    images, illustrations and decorative shapes
 *   3 Headline the largest text
 *   4 Details  smaller text, thin bars, small badges / icons
 *
 * Everything here is pure except `applyThemeToLayers` / `clearAnimationFromLayers`,
 * which write to the layers they are given and touch nothing else.
 */
import type { FabricObject } from 'fabric';
import {
  ANIM_DELAY_MAX,
  PAGE_DURATION_MAX,
  defaultTextUnit,
  isTextLayer,
  readLayerAnimation,
  writeLayerAnimation,
  type AnimationEasing,
  type InAnimation,
  type InPreset,
  type LayerAnimation,
  type LoopAnimation,
  type LoopPreset,
} from '@/lib/animation';
import { isAnimatableLayer } from '@/lib/animationPlayer';

/* ── Public types ───────────────────────────────────────────────────── */
export type ThemeId = 'cinematic' | 'boldBounce' | 'cleanSlide' | 'minimalFade' | 'dynamicReel';

/** What a layer is for, in the visual hierarchy. */
export type LayerRole = 'stage' | 'media' | 'accent' | 'headline' | 'detailText' | 'bar' | 'badge';
export type LayerTier = 1 | 2 | 3 | 4;

export interface ThemeInfo {
  id: ThemeId;
  label: string;
  hint: string;
}

export const ANIMATION_THEMES: readonly ThemeInfo[] = [
  { id: 'cinematic', label: 'Cinematic', hint: 'Smooth fades, blur reveals and gentle zooms' },
  { id: 'boldBounce', label: 'Bold bounce', hint: 'Punchy springy pops and word pops' },
  { id: 'cleanSlide', label: 'Clean slide', hint: 'Directional slides, eased out' },
  { id: 'minimalFade', label: 'Minimal fade', hint: 'Editorial fades with no bounce' },
  { id: 'dynamicReel', label: 'Dynamic reel', hint: 'Energetic mix with a subtle loop accent' },
];

/** Geometry of one layer, in design px. Plain data so the classifier is easy to test. */
export interface LayerFacts {
  /** Index in the canvas stacking order (0 = bottom). */
  index: number;
  isText: boolean;
  isImage: boolean;
  isGroup: boolean;
  /** Visual bounds (scaled, unrotated) of the layer. */
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  /** Text only: rendered font size in design px. */
  fontSize: number;
}

export interface ClassifiedLayer extends LayerFacts {
  role: LayerRole;
  tier: LayerTier;
  /** Share of the artboard the layer covers (0 - 1+). */
  coverage: number;
}

/* ── Tunable thresholds ─────────────────────────────────────────────── */
/** A non-text layer covering at least this share of the artboard is the stage. */
const STAGE_COVERAGE = 0.35;
/** A photo this large is treated as the full-bleed stage too. */
const STAGE_IMAGE_COVERAGE = 0.75;
/** Below this share, a shape or icon is a small badge. */
const BADGE_COVERAGE = 0.012;
/** Thin bars / underlines: short side relative to the long side, or to the artboard. */
const BAR_ASPECT = 0.14;
const BAR_THICKNESS = 0.03;
/** A text layer within this fraction of the largest font size is a headline too. */
const HEADLINE_RATIO = 0.72;
/** Text smaller than this share of the artboard's short side is never a headline. */
const HEADLINE_MIN_SIZE = 0.035;

/* ── Classification ─────────────────────────────────────────────────── */
export function classifyLayers(
  facts: readonly LayerFacts[],
  designWidth: number,
  designHeight: number,
): ClassifiedLayer[] {
  const area = Math.max(1, designWidth * designHeight);
  const unit = Math.max(1, Math.min(designWidth, designHeight));
  const maxFont = facts.reduce((m, f) => (f.isText ? Math.max(m, f.fontSize) : m), 0);

  return facts.map((f): ClassifiedLayer => {
    const coverage = (f.width * f.height) / area;
    const long = Math.max(f.width, f.height, 1);
    const short = Math.min(f.width, f.height);
    const thin = (short / long < BAR_ASPECT && short / unit < BAR_THICKNESS * 2.5) || short / unit < BAR_THICKNESS * 0.5;

    let role: LayerRole;
    if (f.isText) {
      const big = f.fontSize >= maxFont * HEADLINE_RATIO && f.fontSize / unit >= HEADLINE_MIN_SIZE;
      role = big ? 'headline' : 'detailText';
    } else if (coverage >= STAGE_COVERAGE && !(f.isImage && coverage < STAGE_IMAGE_COVERAGE)) {
      role = 'stage';
    } else if (thin) {
      role = 'bar';
    } else if (coverage < BADGE_COVERAGE) {
      role = 'badge';
    } else if (f.isImage || f.isGroup) {
      role = 'media';
    } else {
      role = 'accent';
    }
    return { ...f, role, tier: tierOf(role), coverage };
  });
}

function tierOf(role: LayerRole): LayerTier {
  switch (role) {
    case 'stage': return 1;
    case 'media':
    case 'accent': return 2;
    case 'headline': return 3;
    default: return 4;
  }
}

/**
 * Visual reading order: tier first, then inside a tier
 *   stage      bottom of the stack first (z-order)
 *   media/accent photos before decorations, bigger first
 *   headline / details top to bottom, then left to right
 */
export function sortByHierarchy(layers: readonly ClassifiedLayer[]): ClassifiedLayer[] {
  const rowGap = 12;
  return [...layers].sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier === 1) return a.index - b.index;
    if (a.tier === 2) {
      if (a.role !== b.role) return a.role === 'media' ? -1 : 1;
      return (b.coverage - a.coverage) || (a.index - b.index);
    }
    const dy = a.centerY - b.centerY;
    if (Math.abs(dy) > rowGap) return dy;
    return (a.centerX - b.centerX) || (a.index - b.index);
  });
}

/* ── Theme recipes ──────────────────────────────────────────────────── */
interface InSpec {
  preset: InPreset;
  duration: number;
  easing: AnimationEasing;
  intensity: number;
}
interface LoopSpec {
  preset: LoopPreset;
  duration: number;
  intensity: number;
}

interface SlotContext {
  /** 0-based position among layers of the same role (for alternating directions). */
  roleIndex: number;
  /** Layer sits left of the artboard centre. */
  onLeft: boolean;
  isText: boolean;
}

interface ThemeRecipe {
  /** Seconds between the start of one layer and the next. */
  gap: number;
  /** Extra seconds when the cascade moves on to the next tier. */
  tierPause: number;
  entrance: (role: LayerRole, ctx: SlotContext) => InSpec;
  loop?: (role: LayerRole, ctx: SlotContext) => LoopSpec | null;
}

/** Bars and accents slide in from their own side of the page. */
const slideFromSide = (ctx: SlotContext): InPreset => (ctx.onLeft ? 'slideRight' : 'slideLeft');

const RECIPES: Record<ThemeId, ThemeRecipe> = {
  cinematic: {
    gap: 0.2,
    tierPause: 0.2,
    entrance: (role) => {
      switch (role) {
        case 'stage': return { preset: 'fadeIn', duration: 1.0, easing: 'easeInOut', intensity: 100 };
        case 'media': return { preset: 'zoomIn', duration: 1.0, easing: 'easeOut', intensity: 22 };
        case 'accent': return { preset: 'zoomIn', duration: 0.9, easing: 'easeOut', intensity: 18 };
        case 'headline': return { preset: 'blurReveal', duration: 1.0, easing: 'easeOut', intensity: 80 };
        case 'detailText': return { preset: 'fadeIn', duration: 0.8, easing: 'easeOut', intensity: 100 };
        default: return { preset: 'fadeIn', duration: 0.7, easing: 'easeOut', intensity: 100 };
      }
    },
  },

  boldBounce: {
    gap: 0.12,
    tierPause: 0.1,
    entrance: (role) => {
      switch (role) {
        // A full-bleed block that springs would reveal the artboard edge, so it only fades in crisply.
        case 'stage': return { preset: 'fadeIn', duration: 0.45, easing: 'easeOut', intensity: 100 };
        case 'media': return { preset: 'pop', duration: 0.65, easing: 'spring', intensity: 65 };
        case 'accent': return { preset: 'pop', duration: 0.55, easing: 'spring', intensity: 75 };
        case 'headline': return { preset: 'wordPop', duration: 0.65, easing: 'spring', intensity: 80 };
        case 'detailText': return { preset: 'wordPop', duration: 0.5, easing: 'spring', intensity: 70 };
        case 'bar': return { preset: 'pop', duration: 0.45, easing: 'spring', intensity: 60 };
        default: return { preset: 'pop', duration: 0.45, easing: 'spring', intensity: 85 };
      }
    },
  },

  cleanSlide: {
    gap: 0.15,
    tierPause: 0.15,
    entrance: (role, ctx) => {
      switch (role) {
        case 'stage': return { preset: 'fadeIn', duration: 0.6, easing: 'easeOut', intensity: 100 };
        case 'media': return { preset: 'slideUp', duration: 0.7, easing: 'easeOut', intensity: 30 };
        case 'accent': return { preset: slideFromSide(ctx), duration: 0.6, easing: 'easeOut', intensity: 35 };
        case 'headline': return { preset: 'wordSlideUp', duration: 0.65, easing: 'easeOut', intensity: 60 };
        case 'detailText': return { preset: 'slideUp', duration: 0.55, easing: 'easeOut', intensity: 28 };
        default: return { preset: slideFromSide(ctx), duration: 0.5, easing: 'easeOut', intensity: 35 };
      }
    },
  },

  minimalFade: {
    gap: 0.18,
    tierPause: 0.22,
    entrance: (role) => {
      switch (role) {
        case 'stage': return { preset: 'fadeIn', duration: 0.9, easing: 'easeInOut', intensity: 100 };
        case 'media': return { preset: 'fadeIn', duration: 0.9, easing: 'easeInOut', intensity: 100 };
        case 'headline': return { preset: 'wordFade', duration: 0.9, easing: 'easeOut', intensity: 100 };
        case 'detailText': return { preset: 'wordFade', duration: 0.7, easing: 'easeOut', intensity: 100 };
        default: return { preset: 'fadeIn', duration: 0.7, easing: 'easeOut', intensity: 100 };
      }
    },
  },

  dynamicReel: {
    gap: 0.14,
    tierPause: 0.12,
    entrance: (role, ctx) => {
      switch (role) {
        case 'stage': return { preset: 'fadeIn', duration: 0.5, easing: 'easeOut', intensity: 100 };
        case 'media': return { preset: 'zoomIn', duration: 0.7, easing: 'easeOut', intensity: 40 };
        case 'accent': return { preset: 'zoomIn', duration: 0.55, easing: 'easeOut', intensity: 35 };
        case 'headline': return { preset: 'wordSlideUp', duration: 0.6, easing: 'easeOut', intensity: 70 };
        case 'detailText': return { preset: 'slideUp', duration: 0.5, easing: 'easeOut', intensity: 30 };
        case 'badge': return { preset: 'pop', duration: 0.5, easing: 'spring', intensity: 80 };
        default: return { preset: slideFromSide(ctx), duration: 0.5, easing: 'easeOut', intensity: 40 };
      }
    },
    // A subtle loop only on the decorative shapes; photos, text and badges stay still after they land.
    loop: (role, ctx) => {
      if (role !== 'accent' || ctx.roleIndex >= 3) return null;
      return ctx.roleIndex % 2 === 0
        ? { preset: 'pulse', duration: 2.0, intensity: 22 }
        : { preset: 'float', duration: 2.6, intensity: 35 };
    },
  },
};

/* ── The plan: what each layer gets ─────────────────────────────────── */
export interface PlannedLayer {
  /** Index into the `facts` array handed to `planTheme`. */
  factIndex: number;
  role: LayerRole;
  tier: LayerTier;
  entrance: InAnimation;
  loop: LoopAnimation | null;
}

export interface ThemePlan {
  layers: PlannedLayer[];
  /** Moment the last entrance finishes. */
  end: number;
  /** Seconds the page should last so nothing is cut off (0 when there is nothing to play). */
  neededDuration: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
/** A little time to look at the finished page after the last entrance. */
const REST_AFTER = 0.5;

export function planTheme(
  themeId: ThemeId,
  facts: readonly LayerFacts[],
  designWidth: number,
  designHeight: number,
): ThemePlan {
  const recipe = RECIPES[themeId];
  const classified = classifyLayers(facts, designWidth, designHeight);
  const ordered = sortByHierarchy(classified);
  const factIndexOf = new Map(classified.map((c, i) => [c, i]));

  // Raw start times: one `gap` apart, with a short extra pause when a new tier begins.
  const starts: number[] = [];
  let t = 0;
  ordered.forEach((layer, i) => {
    if (i > 0) t += recipe.gap + (layer.tier !== ordered[i - 1].tier ? recipe.tierPause : 0);
    starts.push(t);
  });
  // A very busy page is compressed (bars overlap more) instead of running past the legal delay range.
  const last = starts[starts.length - 1] ?? 0;
  const squeeze = last > ANIM_DELAY_MAX ? ANIM_DELAY_MAX / last : 1;

  const roleCount = new Map<LayerRole, number>();
  let end = 0;
  const layers = ordered.map((layer, i): PlannedLayer => {
    const roleIndex = roleCount.get(layer.role) ?? 0;
    roleCount.set(layer.role, roleIndex + 1);
    const ctx: SlotContext = { roleIndex, onLeft: layer.centerX < designWidth / 2, isText: layer.isText };
    const spec = recipe.entrance(layer.role, ctx);

    // Text presets (headline / detailText roles) only ever land on text layers; every other role uses whole-layer presets.
    const entrance: InAnimation = {
      preset: spec.preset,
      duration: spec.duration,
      delay: round2(Math.min(ANIM_DELAY_MAX, starts[i] * squeeze)),
      easing: spec.easing,
      intensity: spec.intensity,
    };
    const unit = layer.isText ? defaultTextUnit(spec.preset) : null;
    if (unit) entrance.by = unit;
    end = Math.max(end, entrance.delay + entrance.duration);

    const loopSpec = recipe.loop?.(layer.role, ctx) ?? null;
    return {
      factIndex: factIndexOf.get(layer) ?? 0,
      role: layer.role,
      tier: layer.tier,
      entrance,
      loop: loopSpec,
    };
  });

  const needed = layers.length === 0 ? 0 : Math.min(PAGE_DURATION_MAX, Math.ceil((end + REST_AFTER) * 2) / 2);
  return { layers, end: round2(end), neededDuration: needed };
}

/* ── Reading the canvas ─────────────────────────────────────────────── */
/** Hidden layers and fully locked layers are never animated by a theme. */
export function isThemeEligible(obj: FabricObject): boolean {
  if (!isAnimatableLayer(obj)) return false;
  if (obj.visible === false) return false;
  if (obj.selectable === false || obj.evented === false) return false;
  return !obj.group;
}

type FontLike = FabricObject & { fontSize?: number };

export function readLayerFacts(obj: FabricObject, index: number): LayerFacts {
  const type = String(obj.type ?? '').toLowerCase();
  const text = isTextLayer(obj);
  const width = Math.abs(obj.getScaledWidth?.() ?? (obj.width ?? 0) * (obj.scaleX ?? 1));
  const height = Math.abs(obj.getScaledHeight?.() ?? (obj.height ?? 0) * (obj.scaleY ?? 1));
  const center = obj.getCenterPoint();
  const fontSize = text ? Math.abs(((obj as FontLike).fontSize ?? 0) * (obj.scaleY ?? 1)) : 0;
  return {
    index,
    isText: text,
    isImage: type === 'image',
    isGroup: type === 'group',
    width,
    height,
    centerX: center.x,
    centerY: center.y,
    fontSize,
  };
}

/** Eligible top-level layers of a page, with their stacking index. */
export function collectThemeLayers(objects: readonly FabricObject[]): FabricObject[] {
  return objects.filter(isThemeEligible);
}

/* ── Applying / clearing ────────────────────────────────────────────── */
export interface ThemeResult {
  /** Layers that received an animation. */
  count: number;
  /** Page duration the theme needs; the caller extends the page when it is longer than the current one. */
  neededDuration: number;
  plan: ThemePlan;
}

/**
 * Writes a theme onto the page's eligible layers. It replaces each layer's `in`
 * and `loop` only; `out` and custom keyframes are kept, and skipped layers are not
 * touched. The caller commits ONE history step afterwards.
 */
export function applyThemeToLayers(
  themeId: ThemeId,
  objects: readonly FabricObject[],
  designWidth: number,
  designHeight: number,
): ThemeResult {
  const canvasLayers = objects.filter(isAnimatableLayer);
  const eligible = canvasLayers
    .map((obj, index) => ({ obj, index }))
    .filter(({ obj }) => isThemeEligible(obj));
  const facts = eligible.map(({ obj, index }) => readLayerFacts(obj, index));
  const plan = planTheme(themeId, facts, designWidth, designHeight);

  for (const planned of plan.layers) {
    const { obj } = eligible[planned.factIndex];
    const existing: LayerAnimation = readLayerAnimation(obj);
    writeLayerAnimation(obj, {
      ...existing,
      in: planned.entrance,
      loop: planned.loop ?? undefined,
    });
  }
  return { count: plan.layers.length, neededDuration: plan.neededDuration, plan };
}

/** True when at least one layer on the page carries any animation (so `Clear all` has something to do). */
export function pageHasAnimation(objects: readonly FabricObject[]): boolean {
  return objects.filter(isAnimatableLayer).some((obj) => {
    const a = readLayerAnimation(obj);
    return Boolean(a.in || a.loop || a.out || (a.keyframes && a.keyframes.length > 0));
  });
}

/**
 * Removes the animation of every animatable layer on the page, including locked and
 * hidden ones (it resets the page, not a selection). Returns how many layers changed.
 */
export function clearAnimationFromLayers(objects: readonly FabricObject[]): number {
  let cleared = 0;
  for (const obj of objects.filter(isAnimatableLayer)) {
    const a = readLayerAnimation(obj);
    if (!(a.in || a.loop || a.out || (a.keyframes && a.keyframes.length > 0))) continue;
    writeLayerAnimation(obj, {});
    cleared += 1;
  }
  return cleared;
}
