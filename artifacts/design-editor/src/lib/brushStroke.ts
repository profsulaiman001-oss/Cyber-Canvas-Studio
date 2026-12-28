/** Vector brush geometry for Freehand / Pencil. Output is always path commands. */
import { fitFreehandPath, type Pt } from './vectorDraw';
import type { PathCommand } from './vectorSmooth';

export type BrushProfile = 'uniform' | 'ink' | 'calligraphic';

export interface BrushSettings {
  width: number;      // design px, 1–60
  smoothness: number; // 0–100
  taper: number;      // 0–100, symmetric; ignored by Uniform
  profile: BrushProfile;
}

export const DEFAULT_BRUSH: BrushSettings = { width: 6, smoothness: 50, taper: 60, profile: 'uniform' };

const NIB = { x: Math.SQRT1_2, y: -Math.SQRT1_2 }; // 45° with y pointing down
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Neighbour averaging with fixed end points; removes hand jitter before fitting. */
function smooth(points: Pt[], amount: number): Pt[] {
  let pts = points;
  for (let n = Math.round(amount / 10); n > 0; n--) {
    pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : {
      x: (pts[i - 1].x + 2 * p.x + pts[i + 1].x) / 4,
      y: (pts[i - 1].y + 2 * p.y + pts[i + 1].y) / 4,
    }));
  }
  return pts;
}

/** 0% → 0.5px, 50% → 2.5px, 100% → 8.5px of allowed deviation on screen. */
const fitTolerance = (s: number, zoom: number) => (0.5 + 8 * (s / 100) ** 2) / zoom;

/** Sample a fitted path into evenly dense points. */
function flatten(path: PathCommand[], step: number): Pt[] {
  const out: Pt[] = [];
  let from: Pt = { x: 0, y: 0 };
  for (const cmd of path) {
    if (cmd[0] === 'Z') continue;
    const v = cmd.slice(1) as number[];
    const to = { x: v[v.length - 2], y: v[v.length - 1] };
    if (cmd[0] === 'M') out.push(to);
    else {
      const c1 = cmd[0] === 'C' ? { x: v[0], y: v[1] } : from;
      const c2 = cmd[0] === 'C' ? { x: v[2], y: v[3] } : to;
      const n = Math.max(2, Math.min(300, Math.ceil((dist(from, c1) + dist(c1, c2) + dist(c2, to)) / step)));
      for (let i = 1; i <= n; i++) {
        // A straight edge is sampled linearly so taper stays evenly spaced.
        const t = i / n;
        const u = 1 - t;
        out.push(cmd[0] === 'C' ? {
          x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
          y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
        } : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
      }
    }
    from = to;
  }
  return out.filter((p, i) => i === 0 || dist(p, out[i - 1]) > 1e-6);
}

/** Both sides of the variable-width stroke, plus the direction and half-width at each end. */
function sides(line: Pt[], brush: BrushSettings) {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + dist(line[i], line[i - 1]));
  const total = along[along.length - 1];
  const taperLength = total * 0.5 * (brush.taper / 100);
  const left: Pt[] = [];
  const right: Pt[] = [];
  const ends: { dir: Pt; half: number }[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const l = dist(a, b) || 1;
    const dir = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const normal = { x: -dir.y, y: dir.x };
    let half = brush.width / 2;
    if (taperLength > 0) {
      const x = Math.min(1, Math.min(along[i], total - along[i]) / taperLength);
      half *= 1 - (1 - x) ** 2; // non-zero slope at the tip keeps it pointed
    }
    const isEnd = i === 0 || i === line.length - 1;
    let offset = normal;
    if (brush.profile === 'calligraphic') {
      // Thin along the nib, full width across it.
      if (isEnd) {
        const side = normal.x * NIB.x + normal.y * NIB.y < 0 ? -1 : 1;
        offset = { x: NIB.x * side, y: NIB.y * side }; // chisel-cut ends
      } else {
        half *= 0.15 + 0.85 * Math.abs(dir.x * NIB.y - dir.y * NIB.x);
      }
    }
    left.push({ x: p.x + offset.x * half, y: p.y + offset.y * half });
    right.push({ x: p.x - offset.x * half, y: p.y - offset.y * half });
    if (isEnd) ends.push({ dir, half });
  });
  return { left, right, ends };
}

/** Closed outline with each side refitted to a few editable Bézier nodes. */
function outline(line: Pt[], brush: BrushSettings, zoom: number): PathCommand[] {
  const { left, right, ends } = sides(line, brush);
  const tolerance = Math.min(0.6, Math.max(0.1, brush.width * 0.04)) / Math.max(1, zoom);
  const fit = (pts: Pt[]): PathCommand[] => fitFreehandPath(pts, tolerance, 0)?.path.filter((c) => c[0] !== 'Z')
    ?? pts.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as PathCommand);
  /** Round cap (one cubic) for blunt ends; a straight join for tips and chisel ends. */
  const cap = (a: Pt, b: Pt, end: { dir: Pt; half: number }, sign: number): PathCommand => {
    if (brush.profile === 'calligraphic' || end.half < 0.05) return ['L', b.x, b.y];
    const k = (4 / 3) * end.half * sign;
    return ['C', a.x + end.dir.x * k, a.y + end.dir.y * k, b.x + end.dir.x * k, b.y + end.dir.y * k, b.x, b.y];
  };
  const last = left.length - 1;
  const back = [...right].reverse();
  return [
    ...fit(left),
    cap(left[last], right[last], ends[1], 1),
    ...fit(back).slice(1),
    cap(right[0], left[0], ends[0], -1),
    ['Z'],
  ];
}

export interface BrushStroke {
  path: PathCommand[];
  closed: boolean;
  /** True when `path` is a filled outline rather than a stroked centreline. */
  outlined: boolean;
}

export function buildBrushStroke(stroke: Pt[], brush: BrushSettings, zoom: number): BrushStroke | null {
  const outlined = brush.profile !== 'uniform';
  const fitted = fitFreehandPath(
    smooth(stroke, brush.smoothness),
    fitTolerance(brush.smoothness, zoom),
    outlined ? 0 : 14 / zoom, // ink strokes never auto-close
  );
  if (!fitted) return null;
  if (!outlined) return { ...fitted, outlined };
  const line = flatten(fitted.path, 2 / zoom);
  if (line.length < 2) return null;
  return { path: outline(line, brush, zoom), closed: true, outlined };
}

/** Cheap live preview while the pointer is down (no curve fitting). */
export function previewBrushStroke(stroke: Pt[], brush: BrushSettings): PathCommand[] {
  const line = smooth(stroke, brush.smoothness);
  let pts = line;
  if (brush.profile !== 'uniform' && line.length > 1) {
    const { left, right } = sides(line, brush);
    pts = [...left, ...right.reverse()];
  }
  return pts.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as PathCommand);
}
