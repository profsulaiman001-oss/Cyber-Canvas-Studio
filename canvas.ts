export interface CharacterStyle {
  fill?: string;
  fontWeight?: string;
  fontStyle?: string;
  underline?: boolean;
}

/**
 * Character indexes are zero-based grapheme positions; both endpoints are inclusive.
 */
export interface CharacterSpan extends CharacterStyle {
  start: number;
  end: number;
}

export type TextCurveMode = 'none' | 'arc' | 'circle' | 'wave';

/**
 * Curved / path text settings stored on a text object as `_textCurve`.
 * All fields are plain JSON so they survive undo/redo, projects and `.spx`.
 */
export interface TextCurveConfig {
  mode: TextCurveMode;
  /** Arc: sweep angle in degrees (0-360). */
  bend: number;
  /** Circle: radius as a percent of the exact-fit circle (100 = wraps once). */
  radius: number;
  /** Wave: peak height in design px. */
  amplitude: number;
  /** Wave: length of one full wave in design px. */
  wavelength: number;
  /** Arc / Circle: slides the text around the circle (degrees). */
  rotate: number;
  /** Flip / invert: curves the opposite way (text on the inside of the circle). */
  flip: boolean;
}

/** Remembers which one-tap Text Effect preset is applied and the pre-effect fill. */
export interface TextEffectState {
  id: string;
  baseFill?: { color?: string; gradient?: Record<string, unknown> };
}

export interface CanvasTextProperties {
  _textCurve?: TextCurveConfig;
  _textEffect?: TextEffectState;
  characterSpans?: CharacterSpan[];
  /** Additional design-space pixels between word separators. */
  wordSpacing?: number;
  typographyNeon?: boolean;
  typographyTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  typographyOriginalText?: string;
}

/** Per-corner radius values in canvas design-space pixels. */
export interface CornerRadiusValues {
  topLeft: number;
  topRight: number;
  bottomLeft: number;
  bottomRight: number;
}

export type CharacterStylePatch = Partial<CharacterStyle>;
