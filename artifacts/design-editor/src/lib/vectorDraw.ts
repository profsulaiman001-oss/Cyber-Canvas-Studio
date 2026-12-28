/**
 * Pure geometry for the Freehand / Arc tools and the Reverse / Split actions.
 * No Fabric or DOM dependencies: everything works on plain path commands.
 */
import type { PathCommand } from './vectorSmooth';

export interface Pt {
  x: number;
  y: number;
}

const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Pt, s: number): Pt => ({ x: a.x * s, y: a.y * s });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const len = (a: Pt) => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};

export function pathToString(path: PathCommand[]): string {
  return path.map((cmd) => cmd.join(' ')).join(' ');
}

/* ─── Freehand: simplify + fit cubic Béziers ─── */

type Cubic = [Pt, Pt, Pt, Pt];

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, mul(ab, t)));
}

/** Ramer–Douglas–Peucker, returning the indices that are kept. */
function rdpIndices(pts: Pt[], tolerance: number): number[] {
  const keep = new Set<number>([0, pts.length - 1]);
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let worst = -1;
    let worstDistance = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distToSegment(pts[i], pts[from], pts[to]);
      if (d > worstDistance) {
        worst = i;
        worstDistance = d;
      }
    }
    if (worst >= 0) {
      keep.add(worst);
      stack.push([from, worst], [worst, to]);
    }
  }
  return [...keep].sort((a, b) => a - b);
}

function bezierAt(b: Cubic, t: number): Pt {
  const u = 1 - t;
  return add(
    add(mul(b[0], u * u * u), mul(b[1], 3 * u * u * t)),
    add(mul(b[2], 3 * u * t * t), mul(b[3], t * t * t)),
  );
}

function chordParameters(pts: Pt[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

/** Least-squares handle lengths along fixed end tangents (Schneider, Graphics Gems). */
function generateBezier(pts: Pt[], u: number[], t1: Pt, t2: Pt): Cubic {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const s = 1 - t;
    const a1 = mul(t1, 3 * s * s * t);
    const a2 = mul(t2, 3 * s * t * t);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const rest = sub(pts[i], bezierAt([p0, p0, p3, p3], t));
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  }
  const det = c00 * c11 - c01 * c01;
  let alpha1 = det !== 0 ? (x0 * c11 - x1 * c01) / det : 0;
  let alpha2 = det !== 0 ? (c00 * x1 - c01 * x0) / det : 0;
  const chord = dist(p0, p3);
  // Reject degenerate or wildly long handles in favour of the 1/3-chord default.
  if (!(alpha1 > chord * 1e-6 && alpha2 > chord * 1e-6 && alpha1 < chord * 1.5 && alpha2 < chord * 1.5)) {
    alpha1 = alpha2 = chord / 3;
  }
  return [p0, add(p0, mul(t1, alpha1)), add(p3, mul(t2, alpha2)), p3];
}

/** One Newton–Raphson step towards the closest parameter for `p`. */
function refineParameter(b: Cubic, p: Pt, t: number): number {
  const u = 1 - t;
  const d1: Pt = add(
    add(mul(sub(b[1], b[0]), 3 * u * u), mul(sub(b[2], b[1]), 6 * u * t)),
    mul(sub(b[3], b[2]), 3 * t * t),
  );
  const d2: Pt = add(
    mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * u),
    mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t),
  );
  const q = sub(bezierAt(b, t), p);
  const denominator = dot(d1, d1) + dot(q, d2);
  if (denominator === 0) return t;
  return Math.max(0, Math.min(1, t - dot(q, d1) / denominator));
}

function maxError(pts: Pt[], b: Cubic, u: number[]): { error: number; index: number } {
  let error = 0;
  let index = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bezierAt(b, u[i]), pts[i]);
    if (d > error) {
      error = d;
      index = i;
    }
  }
  return { error, index };
}

function fitCubic(pts: Pt[], t1: Pt, t2: Pt, tolerance: number, out: Cubic[], depth = 0): void {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  if (pts.length === 2) {
    const third = dist(p0, p3) / 3;
    out.push([p0, add(p0, mul(t1, third)), add(p3, mul(t2, third)), p3]);
    return;
  }
  let u = chordParameters(pts);
  let bezier = generateBezier(pts, u, t1, t2);
  let worst = maxError(pts, bezier, u);
  for (let i = 0; i < 4 && worst.error > tolerance && worst.error < tolerance * 4; i++) {
    u = u.map((t, k) => refineParameter(bezier, pts[k], t));
    bezier = generateBezier(pts, u, t1, t2);
    worst = maxError(pts, bezier, u);
  }
  if (worst.error <= tolerance || depth > 24) {
    out.push(bezier);
    return;
  }
  const i = Math.max(1, Math.min(pts.length - 2, worst.index));
  const centre = unit(sub(pts[i - 1], pts[i + 1]));
  fitCubic(pts.slice(0, i + 1), t1, centre, tolerance, out, depth + 1);
  fitCubic(pts.slice(i), mul(centre, -1), t2, tolerance, out, depth + 1);
}

/**
 * Turn a raw pointer stroke into a few editable nodes. Sharp turns stay as
 * corner nodes, nearly-straight runs become `L`, and a stroke that ends where
 * it started is closed. `tolerance` and `closeDistance` are in design units.
 */
export function fitFreehandPath(
  stroke: Pt[],
  tolerance: number,
  closeDistance: number,
): { path: PathCommand[]; closed: boolean } | null {
  const pts: Pt[] = [];
  for (const p of stroke) {
    if (!pts.length || dist(p, pts[pts.length - 1]) > tolerance * 0.3) pts.push({ x: p.x, y: p.y });
  }
  if (pts.length < 2) return null;

  let travelled = 0;
  for (let i = 1; i < pts.length; i++) travelled += dist(pts[i], pts[i - 1]);
  const closed = pts.length > 3 && travelled > closeDistance * 4
    && dist(pts[0], pts[pts.length - 1]) <= closeDistance;
  if (closed) {
    // Snap onto the start point, dropping samples that would make a tiny hook.
    while (pts.length > 3 && dist(pts[pts.length - 1], pts[0]) < tolerance) pts.pop();
    pts.push({ ...pts[0] });
  }

  // Corners: simplified vertices where the direction turns by more than ~55°.
  const kept = rdpIndices(pts, tolerance * 2);
  const cuts = [0];
  for (let k = 1; k < kept.length - 1; k++) {
    const before = unit(sub(pts[kept[k]], pts[kept[k - 1]]));
    const after = unit(sub(pts[kept[k + 1]], pts[kept[k]]));
    if (dot(before, after) < 0.57) cuts.push(kept[k]);
  }
  cuts.push(pts.length - 1);

  const cubics: Cubic[] = [];
  for (let k = 1; k < cuts.length; k++) {
    const run = pts.slice(cuts[k - 1], cuts[k] + 1);
    if (run.length < 2) continue;
    // A run that never leaves its chord is a straight edge: keep it as one line.
    const head = run[0];
    const tail = run[run.length - 1];
    if (run.every((p) => distToSegment(p, head, tail) <= tolerance)) {
      cubics.push([head, head, tail, tail]);
      continue;
    }
    const reach = Math.min(3, run.length - 1);
    const t1 = unit(sub(run[reach], run[0]));
    const t2 = unit(sub(run[run.length - 1 - reach], run[run.length - 1]));
    fitCubic(run, t1, t2, tolerance, cubics);
  }
  if (!cubics.length) return null;

  const path: PathCommand[] = [['M', pts[0].x, pts[0].y]];
  cubics.forEach(([a, c1, c2, b]) => {
    const straight = distToSegment(c1, a, b) <= tolerance * 0.5 && distToSegment(c2, a, b) <= tolerance * 0.5;
    path.push(straight ? ['L', b.x, b.y] : ['C', c1.x, c1.y, c2.x, c2.y, b.x, b.y]);
  });
  if (closed) path.push(['Z']);
  return { path, closed };
}

/* ─── Arc ─── */

/** Circular arc as cubics, one per 90° (or part of it). */
function circularArc(centre: Pt, radius: number, start: number, sweep: number): PathCommand[] {
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
  const step = sweep / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const at = (a: number): Pt => ({ x: centre.x + radius * Math.cos(a), y: centre.y + radius * Math.sin(a) });
  const tangent = (a: number): Pt => ({ x: -radius * Math.sin(a), y: radius * Math.cos(a) });
  const first = at(start);
  const path: PathCommand[] = [['M', first.x, first.y]];
  for (let i = 0; i < count; i++) {
    const a = start + step * i;
    const b = start + step * (i + 1);
    const c1 = add(at(a), mul(tangent(a), k));
    const c2 = sub(at(b), mul(tangent(b), k));
    const end = at(b);
    path.push(['C', c1.x, c1.y, c2.x, c2.y, end.x, end.y]);
  }
  return path;
}

/** Arc from `start` to `end` passing through `via`. Null when the points are (nearly) in line. */
export function arcThroughPoints(start: Pt, end: Pt, via: Pt): PathCommand[] | null {
  const d = 2 * (start.x * (via.y - end.y) + via.x * (end.y - start.y) + end.x * (start.y - via.y));
  const chord = dist(start, end);
  if (chord === 0 || Math.abs(d) / 2 < chord * chord * 0.01) return null;
  const s = dot(start, start);
  const v = dot(via, via);
  const e = dot(end, end);
  const centre = {
    x: (s * (via.y - end.y) + v * (end.y - start.y) + e * (start.y - via.y)) / d,
    y: (s * (end.x - via.x) + v * (start.x - end.x) + e * (via.x - start.x)) / d,
  };
  const angle = (p: Pt) => Math.atan2(p.y - centre.y, p.x - centre.x);
  const positive = (a: number) => (a + Math.PI * 4) % (Math.PI * 2);
  const a0 = angle(start);
  const toEnd = positive(angle(end) - a0);
  const toVia = positive(angle(via) - a0);
  const sweep = toVia <= toEnd ? toEnd : toEnd - Math.PI * 2;
  return circularArc(centre, dist(centre, start), a0, sweep);
}

/**
 * Two-point (drag) arc: a quarter ellipse whose radii are the drag's width and
 * height. A nearly horizontal or vertical drag would be flat, so it becomes a
 * semicircle on that chord instead.
 */
export function arcFromDrag(start: Pt, end: Pt): PathCommand[] | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) === 0) return null;
  if (Math.min(Math.abs(dx), Math.abs(dy)) < Math.max(Math.abs(dx), Math.abs(dy)) * 0.15) {
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    return arcThroughPoints(start, end, { x: mid.x + dy / 2, y: mid.y - dx / 2 });
  }
  const k = 0.5522847498;
  return [
    ['M', start.x, start.y],
    ['C', start.x + dx * k, start.y, end.x, end.y - dy * k, end.x, end.y],
  ];
}

/* ─── Reverse direction / split at node ─── */

/** Gap (path units) left between the two ends of an opened path so both stay selectable nodes. */
export const OPEN_GAP = 0.02;

interface Segment {
  /** Command index that draws it in the source path; -1 for the implicit `Z` edge. */
  cmdIdx: number;
  type: 'L' | 'C' | 'Q';
  controls: number[];
  from: Pt;
  to: Pt;
}

interface SubPath {
  moveIdx: number;
  start: Pt;
  segments: Segment[];
  closed: boolean;
  /** Whether the source has an explicit `Z` (a path can end on its start without one). */
  hasZ: boolean;
}

const samePoint = (a: Pt, b: Pt) => dist(a, b) < 1e-6;

function parse(path: PathCommand[]): SubPath[] | null {
  const subs: SubPath[] = [];
  let current: Pt | null = null;
  for (let i = 0; i < path.length; i++) {
    const cmd = path[i];
    const type = cmd[0];
    if (type === 'M') {
      current = { x: cmd[1], y: cmd[2] };
      subs.push({ moveIdx: i, start: current, segments: [], closed: false, hasZ: false });
    } else if (type === 'Z' || type === 'z') {
      if (!current) return null;
      subs[subs.length - 1].hasZ = true;
    } else if ((type === 'L' || type === 'C' || type === 'Q') && current) {
      const values = cmd.slice(1) as number[];
      const to: Pt = { x: values[values.length - 2], y: values[values.length - 1] };
      subs[subs.length - 1].segments.push({ cmdIdx: i, type, controls: values.slice(0, -2), from: current, to });
      current = to;
    } else {
      return null;
    }
  }
  subs.forEach((sub_) => {
    const last = sub_.segments[sub_.segments.length - 1];
    const returns = !!last && samePoint(last.to, sub_.start);
    sub_.closed = sub_.hasZ || (returns && sub_.segments.length > 1);
    if (sub_.hasZ && last && !returns) {
      sub_.segments.push({ cmdIdx: -1, type: 'L', controls: [], from: last.to, to: sub_.start });
    }
  });
  return subs;
}

const toCommand = (s: Segment, to: Pt = s.to): PathCommand => [s.type, ...s.controls, to.x, to.y] as PathCommand;

function emit(start: Pt, segments: Segment[], hasZ: boolean): PathCommand[] {
  const path: PathCommand[] = [['M', start.x, start.y]];
  segments.forEach((s, i) => {
    // A straight edge back to the start is what `Z` already draws.
    if (hasZ && i === segments.length - 1 && s.type === 'L' && samePoint(s.to, start)) return;
    path.push(toCommand(s));
  });
  if (hasZ) path.push(['Z']);
  return path;
}

const flip = (s: Segment): Segment => ({
  ...s,
  from: s.to,
  to: s.from,
  controls: s.type === 'C' ? [s.controls[2], s.controls[3], s.controls[0], s.controls[1]] : s.controls,
});

/** Same shape and handles, opposite point order. Closed paths keep their start node. */
export function reversePath(path: PathCommand[]): PathCommand[] | null {
  const subs = parse(path);
  if (!subs || !subs.some((s) => s.segments.length)) return null;
  return subs.flatMap((s) => {
    const reversed = [...s.segments].reverse().map(flip);
    return emit(reversed.length ? reversed[0].from : s.start, reversed, s.hasZ);
  });
}

/** Where a node index lands after `reversePath` (single sub-path paths only). */
export function reversedNodeIndex(path: PathCommand[], node: number): number | null {
  const subs = parse(path);
  if (!subs || subs.length !== 1) return null;
  const { segments, closed } = subs[0];
  const count = closed ? segments.length : segments.length + 1;
  if (node < 0 || node >= count) return null;
  return closed ? (count - node) % count : count - 1 - node;
}

export type SplitResult =
  /** A closed outline opened at the node: still one path. */
  | { kind: 'open'; path: PathCommand[] }
  /** An open path cut in two at the node. */
  | { kind: 'split'; first: PathCommand[]; second: PathCommand[] };

/**
 * Split at the node drawn by command `cmdIdx` (the editor anchor's command).
 * Returns null for the end node of an open path, where there is nothing to cut.
 */
export function splitPathAt(path: PathCommand[], cmdIdx: number): SplitResult | null {
  const subs = parse(path);
  if (!subs) return null;
  let index = -1;
  subs.forEach((s, i) => { if (s.moveIdx <= cmdIdx) index = i; });
  const target = subs[index];
  if (!target || !target.segments.length) return null;

  let node = 0;
  if (cmdIdx !== target.moveIdx) {
    const at = target.segments.findIndex((s) => s.cmdIdx === cmdIdx);
    if (at < 0) return null;
    node = at + 1;
  }

  const emitSub = (s: SubPath) => emit(s.start, s.segments, s.hasZ);
  const before = subs.slice(0, index).flatMap(emitSub);
  const after = subs.slice(index + 1).flatMap(emitSub);

  if (target.closed) {
    const count = target.segments.length;
    node %= count;
    const rotated = [...target.segments.slice(node), ...target.segments.slice(0, node)];
    const start = rotated[0].from;
    const opened: PathCommand[] = [['M', start.x, start.y]];
    rotated.forEach((s, i) => {
      opened.push(i === count - 1 ? toCommand(s, { x: s.to.x + OPEN_GAP, y: s.to.y }) : toCommand(s));
    });
    return { kind: 'open', path: [...before, ...opened, ...after] };
  }

  if (node <= 0 || node >= target.segments.length) return null;
  const head = target.segments.slice(0, node);
  const tail = target.segments.slice(node);
  return {
    kind: 'split',
    first: [...before, ...emit(target.start, head, false)],
    second: [...emit(tail[0].from, tail, false), ...after],
  };
}
