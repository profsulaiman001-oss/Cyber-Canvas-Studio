/** Minimal typings for the vendored gifenc encoder (see gifenc.js). */
export type GifPalette = number[][];

export interface GifFrameOptions {
  palette?: GifPalette | null;
  /** Milliseconds; stored by the format in 1/100 s steps. */
  delay?: number;
  /** -1 = play once, 0 = loop forever, > 0 = loop count. Read on the first frame. */
  repeat?: number;
  transparent?: boolean;
  transparentIndex?: number;
  colorDepth?: number;
  dispose?: number;
}

export interface GifEncoderInstance {
  reset(): void;
  finish(): void;
  bytes(): Uint8Array;
  bytesView(): Uint8Array;
  writeFrame(index: Uint8Array, width: number, height: number, options?: GifFrameOptions): void;
}

export function GIFEncoder(options?: { initialCapacity?: number; auto?: boolean }): GifEncoderInstance;

export function quantize(
  rgba: Uint8Array | Uint8ClampedArray,
  maxColors: number,
  options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444'; clearAlpha?: boolean; clearAlphaThreshold?: number; clearAlphaColor?: number; oneBitAlpha?: boolean | number },
): GifPalette;

export function applyPalette(
  rgba: Uint8Array | Uint8ClampedArray,
  palette: GifPalette,
  format?: 'rgb565' | 'rgb444' | 'rgba4444',
): Uint8Array;
