/**
 * Perspective / distort math for Spiexel's 4-corner transform tool.
 *
 * Pure functions only (no Fabric, no DOM except the canvas types used by the
 * mesh warper), so everything here is unit-testable and 100% offline.
 *
 * Corner order everywhere: [Top-Left, Top-Right, Bottom-Right, Bottom-Left].
 */

export interface Pt {
  x: number;
  y: number;
}

export type Quad = [Pt, Pt, Pt, Pt];

export type PerspectiveMode = 'free' | 'perspective' | 'skew';

/** Row-major 3x3 homography: [h0 h1 h2; h3 h4 h5; h6 h7 1]. */
export type Homography = [number, number, number, number, number, number, number, number, number];

export const CORNER_LABELS = ['Top-Left', 'Top-Right', 'Bottom-Right', 'Bottom-Left'] as const;

export function cloneQuad(q: Quad): Quad {
  return [{ ...q[0] }, { ...q[1] }, { ...q[2] }, { ...q[3] }];
}

export function rectToQuad(left: number, top: number, width: number, height: number): Quad {
  return [
    { x: left, y: top },
    { x: left + width, y: top },
    { x: left + width, y: top + height },
    { x: left, y: top + height },
  ];
}

export function quadBounds(q: Quad): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const xs = q.map((p) => p.x);
  const ys = q.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function quadCentroid(q: Quad): Pt {
  return {
    x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4,
    y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4,
  };
}

function cross(ax: number, ay: number, bx: number, by: number) {
  return ax * by - ay * bx;
}

/** Signed polygon area (shoelace). Positive for clockwise on a y-down screen. */
export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return a / 2;
}

/**
 * A quad is a valid warp target when it is strictly convex (every turn goes the
 * same way), non-degenerate, and not inverted. Non-convex quads make a
 * projective map fold over itself, so the editor refuses to enter them.
 */
export function isValidQuad(q: Quad, minArea = 4): boolean {
  if (q.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
  if (quadArea(q) < minArea) return false; // also rejects mirrored / inverted
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    if (cross(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y) <= 1e-6) return false;
  }
  return true;
}

/** Solves A·x = b in place with partial pivoting. Returns null if singular. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      [a[pivot], a[col]] = [a[col], a[pivot]];
      [b[pivot], b[col]] = [b[col], b[pivot]];
    }
    for (let r = col + 1; r < n; r++) {
      const f = a[r][col] / a[col][col];
      if (f === 0) continue;
      for (let c = col; c < n; c++) a[r][c] -= f * a[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= a[r][c] * x[c];
    x[r] = s / a[r][r];
  }
  return x;
}

/**
 * True 4-point projective homography mapping src[i] -> dst[i].
 * Eight equations, eight unknowns (h22 is fixed to 1).
 */
export function solveHomography(src: Quad, dst: Quad): Homography | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(a, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(h: Homography, x: number, y: number): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  const safeW = Math.abs(w) < 1e-12 ? 1e-12 : w;
  return {
    x: (h[0] * x + h[1] * y + h[2]) / safeW,
    y: (h[3] * x + h[4] * y + h[5]) / safeW,
  };
}

function dist(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Longest ratio between opposite edges; 1 means a parallelogram. */
export function quadTaperRatio(q: Quad): number {
  const top = dist(q[0], q[1]);
  const bottom = dist(q[3], q[2]);
  const left = dist(q[0], q[3]);
  const right = dist(q[1], q[2]);
  const r = (a: number, b: number) => (Math.min(a, b) < 1e-6 ? 50 : Math.max(a, b) / Math.min(a, b));
  return Math.max(r(top, bottom), r(left, right));
}

/** Mesh density that keeps straight lines straight even under strong taper. */
export function meshDivisions(q: Quad, base: number, max: number): number {
  const ratio = Math.min(quadTaperRatio(q), 6);
  return Math.max(base, Math.min(max, Math.round(base * (1 + (ratio - 1) * 0.8))));
}

type Source = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

/**
 * Draws `src` warped into `quad` on `ctx` using a subdivided mesh whose vertices
 * come from the exact projective homography. Each mesh cell is split into two
 * triangles drawn with an affine map; with enough divisions the affine error is
 * sub-pixel, so converging lines foreshorten like a real perspective view
 * (a plain affine skew cannot do that).
 *
 * `quad` is in the destination context's pixel space.
 */
export function drawProjectiveMesh(
  ctx: CanvasRenderingContext2D,
  src: Source,
  srcW: number,
  srcH: number,
  quad: Quad,
  divisions: number,
  seamPad = 0.6,
): boolean {
  const srcQuad = rectToQuad(0, 0, srcW, srcH);
  const h = solveHomography(srcQuad, quad);
  if (!h) return false;

  const n = Math.max(1, Math.floor(divisions));
  const cols = n + 1;
  const px = new Float64Array(cols * cols);
  const py = new Float64Array(cols * cols);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const p = applyHomography(h, (i / n) * srcW, (j / n) * srcH);
      px[j * cols + i] = p.x;
      py[j * cols + i] = p.y;
    }
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const drawTri = (
    s0x: number, s0y: number, s1x: number, s1y: number, s2x: number, s2y: number,
    d0x: number, d0y: number, d1x: number, d1y: number, d2x: number, d2y: number,
    bx: number, by: number, bw: number, bh: number,
  ) => {
    // Affine matrix M with M·s = d for the three vertex pairs.
    const det = (s1x - s0x) * (s2y - s0y) - (s2x - s0x) * (s1y - s0y);
    if (Math.abs(det) < 1e-9) return;
    const a = ((d1x - d0x) * (s2y - s0y) - (d2x - d0x) * (s1y - s0y)) / det;
    const c = ((d2x - d0x) * (s1x - s0x) - (d1x - d0x) * (s2x - s0x)) / det;
    const b = ((d1y - d0y) * (s2y - s0y) - (d2y - d0y) * (s1y - s0y)) / det;
    const d = ((d2y - d0y) * (s1x - s0x) - (d1y - d0y) * (s2x - s0x)) / det;
    const e = d0x - a * s0x - c * s0y;
    const f = d0y - b * s0x - d * s0y;

    // Push the clip a hair outward so neighbouring triangles overlap and no
    // anti-aliasing hairline shows between them.
    const gx = (d0x + d1x + d2x) / 3;
    const gy = (d0y + d1y + d2y) / 3;
    const grow = (vx: number, vy: number): [number, number] => {
      const dx = vx - gx;
      const dy = vy - gy;
      const len = Math.hypot(dx, dy) || 1;
      return [vx + (dx / len) * seamPad, vy + (dy / len) * seamPad];
    };
    const [e0x, e0y] = grow(d0x, d0y);
    const [e1x, e1y] = grow(d1x, d1y);
    const [e2x, e2y] = grow(d2x, d2y);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(e0x, e0y);
    ctx.lineTo(e1x, e1y);
    ctx.lineTo(e2x, e2y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(src as CanvasImageSource, bx, by, bw, bh, bx, by, bw, bh);
    ctx.restore();
  };

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const sx0 = (i / n) * srcW;
      const sx1 = ((i + 1) / n) * srcW;
      const sy0 = (j / n) * srcH;
      const sy1 = ((j + 1) / n) * srcH;
      const i00 = j * cols + i;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      // Overscan the source rect by 1px so bilinear filtering at cell borders
      // samples real neighbours instead of transparent edge pixels.
      const bx = Math.max(0, sx0 - 1);
      const by = Math.max(0, sy0 - 1);
      const bw = Math.min(srcW, sx1 + 1) - bx;
      const bh = Math.min(srcH, sy1 + 1) - by;
      drawTri(
        sx0, sy0, sx1, sy0, sx0, sy1,
        px[i00], py[i00], px[i10], py[i10], px[i01], py[i01],
        bx, by, bw, bh,
      );
      drawTri(
        sx1, sy0, sx1, sy1, sx0, sy1,
        px[i10], py[i10], px[i11], py[i11], px[i01], py[i01],
        bx, by, bw, bh,
      );
    }
  }
  ctx.restore();
  return true;
}

/* ─────────────── Interaction models: modes & slider adjustments ─────────────── */

const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export type EdgeId = 'top' | 'right' | 'bottom' | 'left';
export const EDGE_ORDER: EdgeId[] = ['top', 'right', 'bottom', 'left'];

/** Corner indices that make up each edge. */
const EDGE_CORNERS: Record<EdgeId, [number, number]> = {
  top: [0, 1],
  right: [1, 2],
  bottom: [3, 2],
  left: [0, 3],
};

export function edgeMidpoint(q: Quad, edge: EdgeId): Pt {
  const [a, b] = EDGE_CORNERS[edge];
  return lerpPt(q[a], q[b], 0.5);
}

/**
 * Moves one corner by (dx, dy) according to the active mode.
 *
 * free        – only that corner moves (independent 4-corner distortion).
 * perspective – symmetric tapering: the horizontal part of the drag also moves
 *               the neighbour on the same horizontal edge the opposite way
 *               (mirrored about the vertical axis), and the vertical part does
 *               the same for the neighbour on the same vertical edge. Opposite
 *               edges converge evenly, like a plane tilting away from the viewer.
 * skew        – shear only: the dragged corner slides its horizontal edge along
 *               x and its vertical edge along y, keeping a parallelogram.
 */
export function dragCorner(base: Quad, index: number, dx: number, dy: number, mode: PerspectiveMode): Quad {
  const q = cloneQuad(base);
  const hNeighbour = [1, 0, 3, 2][index]; // same top/bottom edge
  const vNeighbour = [3, 2, 1, 0][index]; // same left/right edge
  if (mode === 'free') {
    q[index].x += dx;
    q[index].y += dy;
  } else if (mode === 'perspective') {
    q[index].x += dx;
    q[index].y += dy;
    q[hNeighbour].x -= dx;
    q[vNeighbour].y -= dy;
  } else {
    // skew
    q[index].x += dx;
    q[hNeighbour].x += dx;
    q[index].y += dy;
    q[vNeighbour].y += dy;
  }
  return q;
}

/** Drags an edge handle: the whole edge translates (free/perspective) or slides along itself (skew). */
export function dragEdge(base: Quad, edge: EdgeId, dx: number, dy: number, mode: PerspectiveMode): Quad {
  const q = cloneQuad(base);
  const [a, b] = EDGE_CORNERS[edge];
  const horizontal = edge === 'top' || edge === 'bottom';
  if (mode === 'skew') {
    if (horizontal) { q[a].x += dx; q[b].x += dx; } else { q[a].y += dy; q[b].y += dy; }
    return q;
  }
  if (mode === 'perspective') {
    // Edge handles taper the dragged edge symmetrically about its own centre:
    // dragging along the edge pinches/expands it, dragging across moves it.
    if (horizontal) {
      q[a].x += dx; q[b].x -= dx;
      q[a].y += dy; q[b].y += dy;
    } else {
      q[a].y += dy; q[b].y -= dy;
      q[a].x += dx; q[b].x += dx;
    }
    return q;
  }
  q[a].x += dx; q[a].y += dy;
  q[b].x += dx; q[b].y += dy;
  return q;
}

export interface PerspectiveAdjust {
  /** Horizontal shear, degrees (-MAX_SKEW_DEG..MAX_SKEW_DEG). */
  skewX: number;
  /** Vertical shear, degrees (-MAX_SKEW_DEG..MAX_SKEW_DEG). */
  skewY: number;
  /** Taper top (positive) or bottom (negative) edge, percent (-100..100). */
  tiltX: number;
  /** Taper right (positive) or left (negative) edge, percent (-100..100). */
  tiltY: number;
}

/**
 * Slider limit for shear. H and V shear together become singular when
 * tan(skewX)·tan(skewY) reaches 1 (at 45°/45°), so the range stops short of it.
 */
export const MAX_SKEW_DEG = 40;

export const ZERO_ADJUST: PerspectiveAdjust = { skewX: 0, skewY: 0, tiltX: 0, tiltY: 0 };

/** Largest fraction of an edge a single end may be pulled in (keeps the quad convex). */
const MAX_INSET = 0.45;

/**
 * Applies the slider adjustments on top of `base` (shear about the centroid,
 * then edge tapers along the base edges). Works for any starting quad, so the
 * sliders keep making sense after manual corner drags.
 */
export function applyAdjust(base: Quad, adj: PerspectiveAdjust): Quad {
  const q = cloneQuad(base);
  const c = quadCentroid(base);
  const tx = Math.tan((adj.skewX * Math.PI) / 180);
  const ty = Math.tan((adj.skewY * Math.PI) / 180);
  if (tx !== 0 || ty !== 0) {
    for (const p of q) {
      const rx = p.x - c.x;
      const ry = p.y - c.y;
      p.x = c.x + rx + tx * ry;
      p.y = c.y + ry + ty * rx;
    }
  }

  const taper = (a: number, b: number, amount: number) => {
    const inset = Math.min(MAX_INSET, Math.abs(amount) / 100 * MAX_INSET);
    const pa = q[a];
    const pb = q[b];
    const na = lerpPt(pa, pb, inset);
    const nb = lerpPt(pb, pa, inset);
    q[a] = na;
    q[b] = nb;
  };
  if (adj.tiltX > 0) taper(0, 1, adj.tiltX); // top narrows
  else if (adj.tiltX < 0) taper(3, 2, adj.tiltX); // bottom narrows
  if (adj.tiltY > 0) taper(1, 2, adj.tiltY); // right shortens
  else if (adj.tiltY < 0) taper(0, 3, adj.tiltY); // left shortens
  return q;
}

/** Grid lines (as point pairs, in destination space) for the guide overlay. */
export function projectedGridLines(quad: Quad, divisions: number): [Pt, Pt][] {
  const h = solveHomography(rectToQuad(0, 0, 1, 1), quad);
  if (!h) return [];
  const lines: [Pt, Pt][] = [];
  for (let i = 1; i < divisions; i++) {
    const t = i / divisions;
    lines.push([applyHomography(h, t, 0), applyHomography(h, t, 1)]);
    lines.push([applyHomography(h, 0, t), applyHomography(h, 1, t)]);
  }
  return lines;
}
