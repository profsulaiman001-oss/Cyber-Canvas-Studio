import { Point, type FabricObject } from 'fabric';
import type { CanvasTextProperties, TextCurveConfig, TextCurveMode } from '@/types/canvas';

/**
 * Curved / path text for Fabric text objects (Arc, Circle, Wave).
 *
 * The engine only replaces how glyphs are *placed*. Every other text feature
 * keeps working because the object still renders through Fabric's normal
 * pipeline (its own cache, `fill` / `stroke` / gradients, `paintFirst`,
 * Fabric drop shadow, the inner-shadow and 3D render hooks in
 * `useFabricCanvas.ts`).
 *
 * Fill and stroke are painted per layer into a scratch canvas: glyph shapes
 * are laid along the path, then the object's real fill / stroke (colour,
 * gradient or pattern) is composited into them with `source-in` in the
 * object's own un-rotated space. Painting each rotated glyph directly would
 * rotate the gradient with it (a chrome band would spin around a circle).
 */

export const DEFAULT_TEXT_CURVE: TextCurveConfig = {
  mode: 'none',
  bend: 90,
  radius: 100,
  amplitude: 24,
  wavelength: 360,
  rotate: 0,
  flip: false,
};

type CurvableText = FabricObject & CanvasTextProperties & {
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string | number;
  fontStyle?: string;
  charSpacing?: number;
  wordSpacing?: number;
  lineHeight?: number;
  textAlign?: string;
  strokeLineJoin?: CanvasLineJoin;
  strokeLineCap?: CanvasLineCap;
  strokeMiterLimit?: number;
  _textLines?: string[][];
  _fontSizeFraction?: number;
  getHeightOfLine?: (lineIndex: number) => number;
  initDimensions?: () => void;
  _getFontDeclaration?: () => string;
  _applyPatternGradientTransform?: (ctx: CanvasRenderingContext2D, filler: unknown) => unknown;
  __spiexelCurveCache?: { signature: string; layout: CurvedLayout | null };
};

interface GlyphPlacement {
  ch: string;
  /** Glyph centre on the path, in object-centre-origin local px. */
  x: number;
  y: number;
  /** Rotation in radians. */
  rot: number;
  /** Advance width of the glyph (without tracking). */
  w: number;
}

interface CurvedLayout {
  glyphs: GlyphPlacement[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function isTextObject(object: { type?: string } | null | undefined): boolean {
  return object?.type === 'i-text' || object?.type === 'text' || object?.type === 'textbox';
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

export function normalizeTextCurve(raw: Partial<TextCurveConfig> | null | undefined): TextCurveConfig {
  const source = raw || {};
  const mode: TextCurveMode = source.mode === 'arc' || source.mode === 'circle' || source.mode === 'wave'
    ? source.mode
    : 'none';
  return {
    mode,
    bend: clamp(source.bend ?? DEFAULT_TEXT_CURVE.bend, 0, 360),
    radius: clamp(source.radius ?? DEFAULT_TEXT_CURVE.radius, 25, 600),
    amplitude: clamp(source.amplitude ?? DEFAULT_TEXT_CURVE.amplitude, 0, 400),
    wavelength: clamp(source.wavelength ?? DEFAULT_TEXT_CURVE.wavelength, 40, 3000),
    rotate: clamp(source.rotate ?? DEFAULT_TEXT_CURVE.rotate, -360, 360),
    flip: !!source.flip,
  };
}

export function getTextCurve(object: { _textCurve?: Partial<TextCurveConfig> } | null | undefined): TextCurveConfig {
  return normalizeTextCurve(object?._textCurve);
}

export function isTextCurved(object: { _textCurve?: Partial<TextCurveConfig> } | null | undefined): boolean {
  return getTextCurve(object).mode !== 'none';
}

/* ─── Measurement / layout ─── */

let measureContext: CanvasRenderingContext2D | null = null;
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext) return measureContext;
  if (typeof document === 'undefined') return null;
  measureContext = document.createElement('canvas').getContext('2d');
  return measureContext;
}

function getFontDeclaration(text: CurvableText): string {
  const native = text._getFontDeclaration?.();
  if (native) return native;
  const style = text.fontStyle && text.fontStyle !== 'normal' ? `${text.fontStyle} ` : '';
  const weight = text.fontWeight && text.fontWeight !== 'normal' ? `${text.fontWeight} ` : '';
  return `${style}${weight}${text.fontSize ?? 40}px ${text.fontFamily ?? 'sans-serif'}`;
}

function getLines(text: CurvableText): string[] {
  if (Array.isArray(text._textLines) && text._textLines.length) {
    return text._textLines.map((line) => line.join(''));
  }
  return String(text.text ?? '').split('\n');
}

function splitGraphemes(line: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new (Intl as unknown as {
      Segmenter: new (l?: string, o?: { granularity: 'grapheme' }) => {
        segment: (s: string) => Iterable<{ segment: string }>;
      };
    }).Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(line), ({ segment }) => segment);
  }
  return Array.from(line);
}

function layoutSignature(text: CurvableText, cfg: TextCurveConfig): string {
  const fontsStatus = typeof document !== 'undefined' ? (document.fonts?.status ?? '') : '';
  return [
    text.text, text.fontFamily, text.fontSize, text.fontWeight, text.fontStyle,
    text.charSpacing, text.wordSpacing, text.lineHeight, text.textAlign, text.width, text.height,
    cfg.mode, cfg.bend, cfg.radius, cfg.amplitude, cfg.wavelength, cfg.rotate, cfg.flip, fontsStatus,
  ].join('|');
}

function computeLayout(text: CurvableText, cfg: TextCurveConfig): CurvedLayout | null {
  const ctx = getMeasureContext();
  if (!ctx) return null;

  const fontSize = Number(text.fontSize) || 40;
  const lineHeight = Number(text.lineHeight) || 1.16;
  const tracking = ((Number(text.charSpacing) || 0) / 1000) * fontSize;
  const wordSpacing = Number(text.wordSpacing) || 0;
  const boxWidth = Math.max(1, Number(text.width) || 1);
  const boxHeight = Math.max(1, Number(text.height) || fontSize);
  const baselineFraction = 1 - (text._fontSizeFraction ?? 0.222);

  ctx.font = getFontDeclaration(text);
  const lines = getLines(text).map((line) => {
    const chars = splitGraphemes(line).map((ch) => {
      const w = ctx.measureText(ch).width + (ch === ' ' ? wordSpacing : 0);
      return { ch, w };
    });
    const width = chars.reduce((sum, c, i) => sum + c.w + (i < chars.length - 1 ? tracking : 0), 0);
    return { chars, width };
  });
  const widest = Math.max(1, ...lines.map((l) => l.width));

  // Signed curvature (1/px) for Arc / Circle; the wave uses its own maths.
  let curvature = 0;
  if (cfg.mode === 'arc') {
    curvature = (cfg.bend * Math.PI / 180) / widest;
  } else if (cfg.mode === 'circle') {
    const exactRadius = widest / (Math.PI * 2);
    curvature = 1 / Math.max(1, exactRadius * (cfg.radius / 100));
  }
  if (cfg.flip) curvature = -curvature;
  const rotateRad = (cfg.rotate * Math.PI) / 180;
  const amplitude = cfg.flip ? -cfg.amplitude : cfg.amplitude;
  const waveK = (Math.PI * 2) / Math.max(40, cfg.wavelength);

  const glyphs: GlyphPlacement[] = [];
  let lineTop = -boxHeight / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const reach = fontSize * 0.8;

  lines.forEach((line, lineIndex) => {
    const heightOfLine = text.getHeightOfLine?.(lineIndex) ?? fontSize * 1.13 * lineHeight;
    // Same baseline Fabric uses for the straight text.
    const baseline = lineTop + (heightOfLine * baselineFraction) / lineHeight;
    lineTop += heightOfLine;

    let leftOffset = 0;
    if (text.textAlign === 'center') leftOffset = (boxWidth - line.width) / 2;
    else if (text.textAlign === 'right') leftOffset = boxWidth - line.width;
    let cursor = -boxWidth / 2 + leftOffset;

    line.chars.forEach((entry, index) => {
      const s = cursor + entry.w / 2;
      cursor += entry.w + (index < line.chars.length - 1 ? tracking : 0);

      let x = s;
      let y = baseline;
      let rot = 0;

      if (cfg.mode === 'wave') {
        const phase = waveK * s;
        y = baseline + amplitude * Math.sin(phase);
        rot = Math.atan(amplitude * waveK * Math.cos(phase));
      } else if (cfg.mode !== 'none' && Math.abs(curvature) > 1e-6) {
        const R = 1 / curvature;
        const phi = s * curvature + rotateRad;
        const r = R - baseline;
        x = r * Math.sin(phi);
        y = R - r * Math.cos(phi);
        rot = phi;
      } else if (cfg.mode !== 'none') {
        rot = rotateRad;
      }

      glyphs.push({ ch: entry.ch, x, y, rot, w: entry.w });
      minX = Math.min(minX, x - reach);
      maxX = Math.max(maxX, x + reach);
      minY = Math.min(minY, y - reach);
      maxY = Math.max(maxY, y + reach);
    });
  });

  if (!glyphs.length) return null;
  return { glyphs, minX, maxX, minY, maxY };
}

function getLayout(text: CurvableText): CurvedLayout | null {
  // Fast path: straight text (the common case) must stay free of any work,
  // because Fabric asks for the object dimensions many times per frame.
  const raw = text._textCurve;
  if (!raw || !raw.mode || raw.mode === 'none') return null;
  const cfg = getTextCurve(text);
  if (cfg.mode === 'none') return null;
  const signature = layoutSignature(text, cfg);
  const cached = text.__spiexelCurveCache;
  if (cached && cached.signature === signature) return cached.layout;
  const layout = computeLayout(text, cfg);
  text.__spiexelCurveCache = { signature, layout };
  return layout;
}

/* ─── Rendering ─── */

const FILL_EXTENT = 1e5;

function paintCurvedLayer(
  text: CurvableText,
  ctx: CanvasRenderingContext2D,
  layout: CurvedLayout,
  kind: 'fill' | 'stroke',
) {
  const target = ctx.canvas;
  if (!target.width || !target.height) return;
  const t = ctx.getTransform();
  const strokeWidth = Number(text.strokeWidth) || 0;
  const pad = strokeWidth + 6;

  // Device-space bounds of the curved text so scratch canvases stay small even
  // when the target is the full-size editor canvas (e.g. during 3D slabs).
  const corners = [
    [layout.minX - pad, layout.minY - pad], [layout.maxX + pad, layout.minY - pad],
    [layout.minX - pad, layout.maxY + pad], [layout.maxX + pad, layout.maxY + pad],
  ].map(([x, y]) => [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f]);
  const left = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))));
  const top = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
  const right = Math.min(target.width, Math.ceil(Math.max(...corners.map((c) => c[0]))));
  const bottom = Math.min(target.height, Math.ceil(Math.max(...corners.map((c) => c[1]))));
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return;

  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  const lctx = layer.getContext('2d');
  if (!lctx) return;

  lctx.setTransform(t.a, t.b, t.c, t.d, t.e - left, t.f - top);
  lctx.font = ctx.font;
  lctx.textAlign = 'left';
  lctx.textBaseline = 'alphabetic';
  lctx.fillStyle = '#000';
  lctx.strokeStyle = '#000';
  if (kind === 'stroke') {
    lctx.lineWidth = strokeWidth;
    lctx.lineJoin = text.strokeLineJoin || 'round';
    lctx.lineCap = text.strokeLineCap || 'round';
    lctx.miterLimit = text.strokeMiterLimit || 10;
    lctx.setLineDash(Array.isArray(text.strokeDashArray) ? text.strokeDashArray : []);
  }

  layout.glyphs.forEach((glyph) => {
    if (glyph.ch === ' ' || glyph.ch === '\t') return;
    lctx.save();
    lctx.translate(glyph.x, glyph.y);
    lctx.rotate(glyph.rot);
    if (kind === 'fill') lctx.fillText(glyph.ch, -glyph.w / 2, 0);
    else lctx.strokeText(glyph.ch, -glyph.w / 2, 0);
    lctx.restore();
  });

  // Colourise the glyph mask with the object's real fill / stroke.
  const filler = kind === 'fill' ? text.fill : text.stroke;
  lctx.globalCompositeOperation = 'source-in';
  lctx.save();
  if (typeof filler === 'string') {
    lctx.fillStyle = filler;
  } else if (filler && typeof (filler as { toLive?: unknown }).toLive === 'function') {
    lctx.fillStyle = (filler as { toLive: (c: CanvasRenderingContext2D) => CanvasGradient | CanvasPattern }).toLive(lctx);
    if (typeof text._applyPatternGradientTransform === 'function') {
      text._applyPatternGradientTransform(lctx, filler);
    } else {
      lctx.translate(-(Number(text.width) || 0) / 2, -(Number(text.height) || 0) / 2);
    }
  } else {
    lctx.restore();
    return;
  }
  lctx.fillRect(-FILL_EXTENT, -FILL_EXTENT, FILL_EXTENT * 2, FILL_EXTENT * 2);
  lctx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer, left, top);
  ctx.restore();
}

function renderCurvedText(text: CurvableText, ctx: CanvasRenderingContext2D, layout: CurvedLayout) {
  const hasFill = !!text.fill && text.fill !== 'transparent';
  const hasStroke = !!text.stroke && (Number(text.strokeWidth) || 0) > 0;
  if (text.paintFirst === 'stroke') {
    if (hasStroke) paintCurvedLayer(text, ctx, layout, 'stroke');
    if (hasFill) paintCurvedLayer(text, ctx, layout, 'fill');
  } else {
    if (hasFill) paintCurvedLayer(text, ctx, layout, 'fill');
    if (hasStroke) paintCurvedLayer(text, ctx, layout, 'stroke');
  }
}

/* ─── Fabric integration ─── */

const hookedObjects = new WeakSet<FabricObject>();

/**
 * Installs the curved-text hooks on one text object. Safe to call every frame
 * (it is a WeakSet lookup) and for objects without a curve (the wrappers fall
 * straight through to Fabric's own text methods).
 */
export function installCurvedTextHook(object: FabricObject) {
  if (!isTextObject(object) || hookedObjects.has(object)) return;
  const text = object as CurvableText;
  const target = text as unknown as Record<string, (...args: never[]) => unknown>;

  const originalDimensions = target._getNonTransformedDimensions as unknown as (this: CurvableText) => Point;
  if (typeof originalDimensions === 'function') {
    target._getNonTransformedDimensions = function (this: CurvableText) {
      const base = originalDimensions.call(this);
      const layout = getLayout(this);
      if (!layout) return base;
      // Selection box, hit-testing, caching and layer export all use these
      // dimensions, so growing them keeps curved glyphs inside every one of
      // them. The box stays centred on the object origin.
      const stroke = Number(this.strokeWidth) || 0;
      const halfWidth = Math.max(base.x / 2, Math.abs(layout.minX) + stroke / 2, Math.abs(layout.maxX) + stroke / 2);
      const halfHeight = Math.max(base.y / 2, Math.abs(layout.minY) + stroke / 2, Math.abs(layout.maxY) + stroke / 2);
      return new Point(halfWidth * 2, halfHeight * 2);
    } as never;
  }

  const originalRenderText = target._renderText as unknown as (this: CurvableText, ctx: CanvasRenderingContext2D) => void;
  if (typeof originalRenderText === 'function') {
    target._renderText = function (this: CurvableText, ctx: CanvasRenderingContext2D) {
      const layout = getLayout(this);
      if (!layout) {
        originalRenderText.call(this, ctx);
        return;
      }
      renderCurvedText(this, ctx, layout);
    } as never;
  }

  const originalDecoration = target._renderTextDecoration as unknown as
    ((this: CurvableText, ctx: CanvasRenderingContext2D, type: string) => void) | undefined;
  if (typeof originalDecoration === 'function') {
    target._renderTextDecoration = function (this: CurvableText, ctx: CanvasRenderingContext2D, type: string) {
      // Straight underline / strike-through lines make no sense along a path.
      if (getTextCurve(this).mode !== 'none') return;
      originalDecoration.call(this, ctx, type);
    } as never;
  }

  hookedObjects.add(object);
}

function invalidate(text: CurvableText) {
  text.__spiexelCurveCache = undefined;
  text.initDimensions?.();
  text.setCoords();
  text.dirty = true;
  let parent = text.group;
  while (parent) {
    parent.dirty = true;
    parent = parent.group;
  }
}

/**
 * Merges `patch` into the text's curve settings, installs the hook and
 * refreshes geometry. Returns the stored config. The caller owns the undo
 * commit (`controller.commitChange()`), exactly like the other text sliders.
 */
export function setTextCurve(
  object: FabricObject,
  patch: Partial<TextCurveConfig>,
): TextCurveConfig {
  const text = object as CurvableText;
  const next = normalizeTextCurve({ ...getTextCurve(text), ...patch });
  text._textCurve = next;
  installCurvedTextHook(object);
  invalidate(text);
  return next;
}
