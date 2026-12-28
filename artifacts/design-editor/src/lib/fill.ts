/** Client-side gradient and flood-fill math for the G tool group. */
export type GradientType = 'linear' | 'radial' | 'angle';
export interface Vec { x: number; y: number }

export const BLEND_MODES = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'],
  ['soft-light', 'Soft Light'], ['hard-light', 'Hard Light'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'], ['difference', 'Difference'],
  ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
] as const;

/**
 * Builds a gradient from `a` to `b` (design space). `matrix` maps design space to
 * bitmap pixels, so radial and angle shapes stay true on scaled or rotated layers.
 */
export function paintGradient(
  ctx: CanvasRenderingContext2D, type: GradientType, a: Vec, b: Vec, start: string, end: string,
  matrix: [number, number, number, number, number, number],
  rect: { x: number; y: number; width: number; height: number },
) {
  const g = type === 'linear' ? ctx.createLinearGradient(a.x, a.y, b.x, b.y)
    : type === 'radial' ? ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y))
      : ctx.createConicGradient(Math.atan2(b.y - a.y, b.x - a.x), a.x, a.y);
  g.addColorStop(0, start);
  g.addColorStop(1, end);
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.setTransform(...matrix); // the path keeps pixel coords; the gradient follows the matrix
  ctx.fillStyle = g;
  ctx.fill();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Returns a 0/1 mask of pixels matching the seed. Scanline fill when contiguous.
 * Yields to the event loop about every 12ms so large images never freeze the UI.
 */
export async function fillMask(
  data: Uint8ClampedArray, width: number, height: number,
  seedX: number, seedY: number, tolerance: number, contiguous: boolean,
): Promise<Uint8Array> {
  const mask = new Uint8Array(width * height);
  const s = (seedY * width + seedX) * 4;
  const r = data[s], g = data[s + 1], b = data[s + 2], a = data[s + 3];
  const t = tolerance * 2.55;
  const match = (i: number) => {
    const p = i * 4;
    if (Math.abs(data[p + 3] - a) > t) return false;
    // RGB of fully transparent pixels is meaningless.
    return a === 0 || (Math.abs(data[p] - r) <= t && Math.abs(data[p + 1] - g) <= t && Math.abs(data[p + 2] - b) <= t);
  };
  let since = performance.now();
  const breathe = async () => {
    if (performance.now() - since < 12) return;
    await new Promise((res) => setTimeout(res));
    since = performance.now();
  };

  if (!contiguous) {
    for (let y = 0; y < height; y++) {
      for (let i = y * width, end = i + width; i < end; i++) if (match(i)) mask[i] = 1;
      if (y % 32 === 0) await breathe();
    }
    return mask;
  }

  const stack = [seedY * width + seedX];
  let spans = 0;
  while (stack.length) {
    let i = stack.pop()!;
    if (mask[i]) continue;
    const row = i - (i % width);
    while (i > row && !mask[i - 1] && match(i - 1)) i--;
    let up = false, down = false;
    for (; i < row + width && !mask[i] && match(i); i++) {
      mask[i] = 1;
      const above = i - width, below = i + width;
      if (above >= 0) {
        const ok = !mask[above] && match(above);
        if (ok && !up) stack.push(above);
        up = ok;
      }
      if (below < mask.length) {
        const ok = !mask[below] && match(below);
        if (ok && !down) stack.push(below);
        down = ok;
      }
    }
    if (++spans % 256 === 0) await breathe();
  }
  return mask;
}
