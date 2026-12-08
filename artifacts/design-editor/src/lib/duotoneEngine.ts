/**
 * Offline Duotone / Tritone (3-stop gradient map) engine.
 *
 * Pure ImageData maths with no Fabric or DOM dependency, so it runs on the
 * main thread for the live preview, inside the serializable Fabric filter, and
 * in unit tests alike. 100% offline: nothing here touches the network.
 *
 * Pipeline per pixel:
 *   1. perceptual luminance  L = 0.299 R + 0.587 G + 0.114 B   (0..1)
 *   2. Tonal Contrast        pivot around mid-grey
 *   3. Tone Balance / Bias   gamma-style shift toward shadow or highlight
 *   4. Gradient map          Shadow -> (Midtone) -> Highlight, linear in RGB
 *   5. Intensity / Mix       linear blend with the original pixel
 * Alpha is always preserved.
 */

export interface DuotoneParams {
  /** Colour mapped to the darkest tones (hex). */
  shadow: string;
  /** Optional middle stop (hex); only used when `useMid` is true. */
  mid: string;
  /** Colour mapped to the lightest tones (hex). */
  highlight: string;
  /** True = 3-stop Tritone, false = 2-stop Duotone. */
  useMid: boolean;
  /** Mix with the original pixels, 0..100 (%). */
  intensity: number;
  /** Tonal Contrast, -100..100 (0 = unchanged). */
  contrast: number;
  /** Tone Balance / Bias, -100..100 (negative = darker, positive = lighter). */
  balance: number;
}

export const DUOTONE_DEFAULTS: DuotoneParams = {
  shadow: '#0d1117',
  mid: '#0a7a94',
  highlight: '#00f2fe',
  useMid: false,
  intensity: 100,
  contrast: 0,
  balance: 0,
};

export interface DuotonePreset {
  id: string;
  name: string;
  shadow: string;
  /** Suggested midtone, used when the Tritone toggle is on. */
  mid: string;
  highlight: string;
}

export const DUOTONE_PRESETS: DuotonePreset[] = [
  { id: 'spiexelCyan', name: 'Spiexel Cyan', shadow: '#0d1117', mid: '#0a7a94', highlight: '#00f2fe' },
  { id: 'cyberpunk', name: 'Cyberpunk', shadow: '#1b0538', mid: '#d4147f', highlight: '#00e5ff' },
  { id: 'spotifyNeon', name: 'Spotify Neon', shadow: '#191414', mid: '#0f7a35', highlight: '#1ed760' },
  { id: 'sunsetGold', name: 'Sunset Gold', shadow: '#2b0f3a', mid: '#e4572e', highlight: '#ffd166' },
  { id: 'blueprint', name: 'Blueprint', shadow: '#0a1f44', mid: '#1f5fbf', highlight: '#cfe8ff' },
  { id: 'emeraldMint', name: 'Emerald Mint', shadow: '#04201a', mid: '#0f8a6b', highlight: '#b8ffe0' },
  { id: 'crimsonNoir', name: 'Crimson Noir', shadow: '#0a0306', mid: '#8a0f24', highlight: '#ff5a6e' },
  { id: 'vintageSepia', name: 'Vintage Sepia', shadow: '#2a1a0e', mid: '#8c6a47', highlight: '#f2e2c4' },
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Parses #rgb, #rgba, #rrggbb or #rrggbbaa (alpha ignored). Falls back to black. */
export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '').trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Maps a normalised luminance (0..1) through contrast + balance. */
export function shapeTone(t: number, contrast: number, balance: number): number {
  // Contrast: -100 flattens to mid-grey, 0 = identity, +100 triples the slope.
  const c = Math.max(-100, Math.min(100, contrast));
  const slope = c >= 0 ? 1 + c / 50 : 1 + c / 100;
  let v = clamp01((t - 0.5) * slope + 0.5);
  // Balance: gamma bias, so black stays black and white stays white.
  const b = Math.max(-100, Math.min(100, balance));
  if (b !== 0) v = Math.pow(v, Math.pow(2, -b / 50));
  return clamp01(v);
}

/** Builds a 256-entry RGB lookup table (Uint8 x3) for a parameter set. */
export function buildDuotoneLut(p: DuotoneParams): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 3);
  const s = hexToRgb(p.shadow);
  const m = hexToRgb(p.mid);
  const h = hexToRgb(p.highlight);
  for (let i = 0; i < 256; i++) {
    const t = shapeTone(i / 255, p.contrast, p.balance);
    let a: [number, number, number];
    let b: [number, number, number];
    let f: number;
    if (p.useMid) {
      if (t < 0.5) { a = s; b = m; f = t * 2; } else { a = m; b = h; f = (t - 0.5) * 2; }
    } else { a = s; b = h; f = t; }
    for (let ch = 0; ch < 3; ch++) lut[i * 3 + ch] = a[ch] + (b[ch] - a[ch]) * f; // clamped array rounds
  }
  return lut;
}

/** CSS gradient for swatch pills / the ramp preview. */
export function duotoneGradientCss(
  p: Pick<DuotoneParams, 'shadow' | 'mid' | 'highlight' | 'useMid'>,
  angle = 90,
): string {
  const stops = p.useMid ? [p.shadow, p.mid, p.highlight] : [p.shadow, p.highlight];
  return `linear-gradient(${angle}deg, ${stops.join(', ')})`;
}

/** Applies the gradient map to ImageData in place. Alpha is preserved. */
export function runDuotone(img: { data: Uint8ClampedArray }, p: DuotoneParams): void {
  const mix = clamp01(p.intensity / 100);
  if (mix <= 0) return;
  const d = img.data;
  const lut = buildDuotoneLut(p);
  const inv = 1 - mix;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = (0.299 * r + 0.587 * g + 0.114 * b + 0.5) | 0;
    const k = (l > 255 ? 255 : l) * 3;
    if (mix >= 1) {
      d[i] = lut[k]; d[i + 1] = lut[k + 1]; d[i + 2] = lut[k + 2];
    } else {
      d[i] = r * inv + lut[k] * mix;
      d[i + 1] = g * inv + lut[k + 1] * mix;
      d[i + 2] = b * inv + lut[k + 2] * mix;
    }
  }
}
