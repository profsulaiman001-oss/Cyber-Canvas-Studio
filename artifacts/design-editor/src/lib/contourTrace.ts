/**
 * Turns the alpha channel of a rendered layer into smooth, closed vector
 * outlines. Used for layers that have no path data of their own: text glyphs,
 * transparent images and stroke-only lines.
 *
 * Pipeline: marching squares (sub-pixel) -> corner detection -> line / cubic
 * fitting (Schneider). No dependencies, so it behaves the same on web,
 * Electron and Capacitor.
 */

export interface Point2 { x: number; y: number }

const THRESHOLD = 127.5;

/** Closed iso-contours of an RGBA buffer's alpha channel, in pixel-centre coordinates. */
export function marchingSquares(rgba: Uint8ClampedArray, width: number, height: number): Point2[][] {
  // One ring of transparent padding guarantees that every contour closes.
  const W = width + 2;
  const H = height + 2;
  const alpha = new Uint8Array(W * H);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) alpha[(y + 1) * W + x + 1] = rgba[(y * width + x) * 4 + 3];
  }

  // Edge ids: even = horizontal edge starting at node, odd = vertical edge.
  const next = new Map<number, number>();
  const points = new Map<number, Point2>();
  const edgePoint = (x0: number, y0: number, x1: number, y1: number): number => {
    const id = (y0 * W + x0) * 2 + (x0 === x1 ? 1 : 0);
    if (!points.has(id)) {
      const a = alpha[y0 * W + x0];
      const b = alpha[y1 * W + x1];
      const t = (THRESHOLD - a) / (b - a);
      // -1 removes the padding, +0.5 moves from pixel index to pixel centre.
      points.set(id, { x: x0 + (x1 - x0) * t - 0.5, y: y0 + (y1 - y0) * t - 0.5 });
    }
    return id;
  };

  for (let y = 0; y < H - 1; y += 1) {
    for (let x = 0; x < W - 1; x += 1) {
      const tl = alpha[y * W + x] > THRESHOLD ? 1 : 0;
      const tr = alpha[y * W + x + 1] > THRESHOLD ? 1 : 0;
      const br = alpha[(y + 1) * W + x + 1] > THRESHOLD ? 1 : 0;
      const bl = alpha[(y + 1) * W + x] > THRESHOLD ? 1 : 0;
      const code = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (code === 0 || code === 15) continue;

      const top = () => edgePoint(x, y, x + 1, y);
      const right = () => edgePoint(x + 1, y, x + 1, y + 1);
      const bottom = () => edgePoint(x, y + 1, x + 1, y + 1);
      const left = () => edgePoint(x, y, x, y + 1);
      // Directed so that the filled side is always on the same hand.
      const link = (from: number, to: number) => next.set(from, to);
      switch (code) {
        case 1: link(left(), top()); break;
        case 2: link(top(), right()); break;
        case 3: link(left(), right()); break;
        case 4: link(right(), bottom()); break;
        case 5: link(left(), top()); link(right(), bottom()); break;
        case 6: link(top(), bottom()); break;
        case 7: link(left(), bottom()); break;
        case 8: link(bottom(), left()); break;
        case 9: link(bottom(), top()); break;
        case 10: link(top(), right()); link(bottom(), left()); break;
        case 11: link(bottom(), right()); break;
        case 12: link(right(), left()); break;
        case 13: link(right(), top()); break;
        case 14: link(top(), left()); break;
      }
    }
  }

  const contours: Point2[][] = [];
  while (next.size) {
    const start = next.keys().next().value as number;
    const contour: Point2[] = [];
    let id: number | undefined = start;
    while (id !== undefined && next.has(id)) {
      contour.push(points.get(id)!);
      const following: number = next.get(id)!;
      next.delete(id);
      id = following;
    }
    if (contour.length >= 4) contours.push(contour);
  }
  return contours;
}

const sub = (a: Point2, b: Point2): Point2 => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point2, b: Point2): Point2 => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Point2, k: number): Point2 => ({ x: a.x * k, y: a.y * k });
const dot = (a: Point2, b: Point2) => a.x * b.x + a.y * b.y;
const len = (a: Point2) => Math.hypot(a.x, a.y);
const unit = (a: Point2): Point2 => {
  const l = len(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};

type Cubic = [Point2, Point2, Point2, Point2];

function bezierAt(c: Cubic, t: number): Point2 {
  const u = 1 - t;
  return add(
    add(mul(c[0], u * u * u), mul(c[1], 3 * u * u * t)),
    add(mul(c[2], 3 * u * t * t), mul(c[3], t * t * t)),
  );
}

/** Least-squares cubic through `pts` with fixed end points and end tangents. */
function generateCubic(pts: Point2[], u: number[], t1: Point2, t2: Point2): Cubic {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const t = u[i];
    const s = 1 - t;
    const a1 = mul(t1, 3 * s * s * t);
    const a2 = mul(t2, 3 * s * t * t);
    const rest = sub(pts[i], add(mul(p0, s * s * s + 3 * s * s * t), mul(p3, t * t * t + 3 * s * t * t)));
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  }
  const det = c00 * c11 - c01 * c01;
  const chord = len(sub(p3, p0));
  let l1 = det !== 0 ? (x0 * c11 - x1 * c01) / det : 0;
  let l2 = det !== 0 ? (c00 * x1 - c01 * x0) / det : 0;
  if (l1 < 1e-6 * chord || l2 < 1e-6 * chord || l1 > chord * 2 || l2 > chord * 2) l1 = l2 = chord / 3;
  return [p0, add(p0, mul(t1, l1)), add(p3, mul(t2, l2)), p3];
}

function chordParams(pts: Point2[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i += 1) u.push(u[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

function fitCubic(pts: Point2[], t1: Point2, t2: Point2, tolerance: number, out: Cubic[], depth = 0) {
  if (pts.length === 2) {
    const d = len(sub(pts[1], pts[0])) / 3;
    out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]);
    return;
  }
  const u = chordParams(pts);
  const curve = generateCubic(pts, u, t1, t2);
  let worst = 0;
  let split = pts.length >> 1;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = len(sub(bezierAt(curve, u[i]), pts[i]));
    if (d > worst) { worst = d; split = i; }
  }
  if (worst <= tolerance || depth > 24) { out.push(curve); return; }
  const centre = unit(sub(pts[split - 1], pts[split + 1]));
  fitCubic(pts.slice(0, split + 1), t1, centre, tolerance, out, depth + 1);
  fitCubic(pts.slice(split), mul(centre, -1), t2, tolerance, out, depth + 1);
}

/** Indices of the sharp corners of a closed contour. */
function findCorners(pts: Point2[], reach: number): number[] {
  const n = pts.length;
  if (n < reach * 3) return [];
  const turn = pts.map((p, i) => {
    const before = unit(sub(p, pts[(i - reach + n) % n]));
    const after = unit(sub(pts[(i + reach) % n], p));
    return Math.acos(Math.max(-1, Math.min(1, dot(before, after))));
  });
  const corners: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (turn[i] < 0.6) continue; // ~34 degrees
    let isPeak = true;
    for (let k = 1; k <= reach && isPeak; k += 1) {
      if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] >= turn[i]) isPeak = false;
    }
    if (isPeak) corners.push(i);
  }
  return corners;
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

function isStraight(pts: Point2[], tolerance: number): boolean {
  const a = pts[0];
  const dir = unit(sub(pts[pts.length - 1], a));
  // The two samples next to each end are the anti-aliased corner chamfer.
  for (let i = 3; i < pts.length - 3; i += 1) {
    const d = sub(pts[i], a);
    if (Math.abs(d.x * dir.y - d.y * dir.x) > tolerance) return false;
  }
  return true;
}

/** SVG path data (closed sub-path) for one contour, mapped by `map`. */
export function contourToPathData(
  contour: Point2[],
  map: (p: Point2) => Point2,
  tolerance = 0.7,
): string {
  const n = contour.length;
  let corners = findCorners(contour, 4);
  const smoothStart = corners.length === 0;
  if (smoothStart) corners = [0];

  // Sharpen: intersect the two edges that meet at each corner.
  const pts = contour.slice();
  if (!smoothStart) {
    for (const c of corners) {
      const a = contour[(c - 8 + n) % n], b = contour[(c - 3 + n) % n];
      const d = contour[(c + 3) % n], e = contour[(c + 8) % n];
      const r = sub(b, a), s = sub(e, d);
      const cross = r.x * s.y - r.y * s.x;
      if (Math.abs(cross) < 1e-6) continue;
      const t = ((d.x - a.x) * s.y - (d.y - a.y) * s.x) / cross;
      const hit = add(a, mul(r, t));
      if (len(sub(hit, contour[c])) <= 2.5) pts[c] = hit;
    }
  }

  const first = map(pts[corners[0]]);
  let d = `M ${num(first.x)} ${num(first.y)}`;
  const curveTo = (c: Cubic) => {
    const [, p1, p2, p3] = c.map(map) as Cubic;
    d += ` C ${num(p1.x)} ${num(p1.y)} ${num(p2.x)} ${num(p2.y)} ${num(p3.x)} ${num(p3.y)}`;
  };

  for (let k = 0; k < corners.length; k += 1) {
    const from = corners[k];
    const to = corners[(k + 1) % corners.length];
    const count = ((to - from - 1 + n) % n) + 2;
    const run: Point2[] = [];
    for (let i = 0; i < count; i += 1) run.push(pts[(from + i) % n]);

    // A loop with no corner, or only one, starts and ends on the same point, so
    // it has no chord to fit against: it is fitted as two halves.
    const isLoop = from === to;

    if (!smoothStart && !isLoop && isStraight(run, tolerance)) {
      const end = map(run[run.length - 1]);
      d += ` L ${num(end.x)} ${num(end.y)}`;
      continue;
    }
    // Skip the chamfered samples beside a sharp corner before fitting.
    const body = !smoothStart && run.length > 8 ? [run[0], ...run.slice(3, -3), run[run.length - 1]] : run;
    const reach = Math.min(3, body.length - 1);
    const seam = unit(sub(contour[Math.min(3, n - 1)], contour[(n - 3 + n) % n]));
    const t1 = smoothStart ? seam : unit(sub(body[reach], body[0]));
    const t2 = smoothStart ? mul(seam, -1) : unit(sub(body[body.length - 1 - reach], body[body.length - 1]));
    const curves: Cubic[] = [];
    if (isLoop) {
      const mid = body.length >> 1;
      const centre = unit(sub(body[mid - 1], body[mid + 1]));
      fitCubic(body.slice(0, mid + 1), t1, centre, tolerance, curves);
      fitCubic(body.slice(mid), mul(centre, -1), t2, tolerance, curves);
    } else {
      fitCubic(body, t1, t2, tolerance, curves);
    }
    curves.forEach(curveTo);
  }
  return `${d} Z`;
}

/** Path data for every outline in an RGBA buffer. `map` converts pixels to target space. */
export function traceAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  map: (p: Point2) => Point2,
): string {
  return marchingSquares(rgba, width, height)
    .map((contour) => contourToPathData(contour, map))
    .join(' ');
}
