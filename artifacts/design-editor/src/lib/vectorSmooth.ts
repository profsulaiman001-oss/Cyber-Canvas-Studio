/**
 * Node smoothing helpers for the Vector Node Editor.
 *
 * All functions are pure and work in the path's local coordinate space (the
 * same space `VectorAnchor.localX/localY` uses). Only the two segments that
 * touch the selected node are ever rewritten, so every other segment of the
 * path - straight or curved - is returned untouched.
 */

export type PathCommand = [string, ...number[]];

interface Pt {
  x: number;
  y: number;
}

interface Segment {
  /** Index of the command that draws this segment, or -1 for an implicit closing line. */
  cmdIdx: number;
  /** Index of the node the segment starts at / ends at. */
  from: number;
  to: number;
  implicit: boolean;
}

interface PathModel {
  nodes: Pt[];
  segments: Segment[];
  closed: boolean;
  /** Index of the trailing 'Z' command when the closing edge is implicit. */
  zIdx: number;
}

export type SmoothStatus = 'ready' | 'no-selection' | 'end-node' | 'unsupported';

export interface NodeSmoothInfo {
  status: SmoothStatus;
  /** Current smoothness estimate (0-100). Only meaningful when status is 'ready'. */
  percent: number;
}

const EPS = 1e-6;

/** Handle length at 100% is this fraction of the neighbouring segment length. */
const HANDLE_FRACTION = 1 / 3;

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

function endpointOf(cmd: PathCommand): Pt | null {
  const type = cmd[0];
  if (type === 'M' || type === 'L') return { x: cmd[1], y: cmd[2] };
  if (type === 'Q') return { x: cmd[3], y: cmd[4] };
  if (type === 'C') return { x: cmd[5], y: cmd[6] };
  return null;
}

/** Describe the path as nodes + segments, mirroring how refreshVectorAnchors numbers nodes. */
function buildModel(path: PathCommand[]): PathModel | null {
  if (!path.length || path[0][0] !== 'M') return null;
  if (path.slice(1).some((cmd) => cmd[0] === 'M')) return null; // single sub-path only

  const nodes: Pt[] = [endpointOf(path[0])!];
  const segments: Segment[] = [];
  let lastDraw = path.length - 1;
  while (lastDraw > 0 && path[lastDraw][0] === 'Z') lastDraw--;
  const hasZ = path.some((cmd) => cmd[0] === 'Z');
  let closed = false;
  let zIdx = -1;

  for (let i = 1; i <= lastDraw; i++) {
    const cmd = path[i];
    if (cmd[0] === 'Z') continue;
    const end = endpointOf(cmd);
    if (!end) return null;
    const closesHere = i === lastDraw && same(end, nodes[0]) && nodes.length > 1;
    if (closesHere) {
      segments.push({ cmdIdx: i, from: nodes.length - 1, to: 0, implicit: false });
      closed = true;
    } else {
      nodes.push(end);
      segments.push({ cmdIdx: i, from: nodes.length - 2, to: nodes.length - 1, implicit: false });
    }
  }

  if (!closed && hasZ && nodes.length > 2) {
    zIdx = path.findIndex((cmd) => cmd[0] === 'Z');
    segments.push({ cmdIdx: -1, from: nodes.length - 1, to: 0, implicit: true });
    closed = true;
  }
  return { nodes, segments, closed, zIdx };
}

/** Return the segment as an explicit cubic [c1, c2] pair (lines use their 1/3 and 2/3 points). */
function cubicControls(cmd: PathCommand | undefined, start: Pt, end: Pt): { c1: Pt; c2: Pt } {
  if (cmd?.[0] === 'C') return { c1: { x: cmd[1], y: cmd[2] }, c2: { x: cmd[3], y: cmd[4] } };
  if (cmd?.[0] === 'Q') {
    const q = { x: cmd[1], y: cmd[2] };
    return {
      c1: { x: start.x + (2 / 3) * (q.x - start.x), y: start.y + (2 / 3) * (q.y - start.y) },
      c2: { x: end.x + (2 / 3) * (q.x - end.x), y: end.y + (2 / 3) * (q.y - end.y) },
    };
  }
  return {
    c1: { x: start.x + (end.x - start.x) / 3, y: start.y + (end.y - start.y) / 3 },
    c2: { x: start.x + ((end.x - start.x) * 2) / 3, y: start.y + ((end.y - start.y) * 2) / 3 },
  };
}

function neighbours(model: PathModel, nodeIndex: number) {
  const { nodes, segments, closed } = model;
  const n = nodes.length;
  if (nodeIndex < 0 || nodeIndex >= n) return null;
  const incoming = segments.find((s) => s.to === nodeIndex && (closed || nodeIndex > 0));
  const outgoing = segments.find((s) => s.from === nodeIndex);
  if (!incoming || !outgoing) return null;
  const prev = nodes[incoming.from];
  const next = nodes[outgoing.to];
  if (same(prev, nodes[nodeIndex]) || same(next, nodes[nodeIndex])) return null;
  return { incoming, outgoing, prev, next };
}

/** Whether a node can be smoothed, and its current smoothness estimate. */
export function describeNodeSmoothness(path: PathCommand[], nodeIndex: number | null): NodeSmoothInfo {
  if (nodeIndex === null) return { status: 'no-selection', percent: 0 };
  const model = buildModel(path);
  if (!model) return { status: 'unsupported', percent: 0 };
  const near = neighbours(model, nodeIndex);
  if (!near) {
    const isEnd = !model.closed && (nodeIndex === 0 || nodeIndex === model.nodes.length - 1);
    return { status: isEnd ? 'end-node' : 'unsupported', percent: 0 };
  }

  const node = model.nodes[nodeIndex];
  const inCmd = near.incoming.implicit ? undefined : path[near.incoming.cmdIdx];
  const outCmd = near.outgoing.implicit ? undefined : path[near.outgoing.cmdIdx];
  const inLen = dist(near.prev, node) * HANDLE_FRACTION;
  const outLen = dist(node, near.next) * HANDLE_FRACTION;

  const ratio = (cmd: PathCommand | undefined, start: Pt, end: Pt, side: 'in' | 'out', len: number) => {
    if (!cmd || cmd[0] === 'L' || len < EPS) return 0;
    const ctl = cubicControls(cmd, start, end);
    const handle = side === 'in' ? ctl.c2 : ctl.c1;
    return dist(handle, node) / len;
  };
  const a = ratio(inCmd, near.prev, node, 'in', inLen);
  const b = ratio(outCmd, node, near.next, 'out', outLen);
  const percent = Math.max(0, Math.min(100, Math.round(((a + b) / 2) * 100)));
  return { status: 'ready', percent };
}

/**
 * Smooth one node. `smoothness` is 0-100:
 *   0   -> both handles have zero length (sharp corner; line segments stay lines)
 *   100 -> collinear tangent handles along the neighbour-to-neighbour direction,
 *          each one third of the adjoining segment length
 *
 * Always pass the path captured before the slider gesture started so the
 * result is a pure function of the slider value. Returns null if the node
 * cannot be smoothed (end nodes of open paths, degenerate neighbours).
 */
export function smoothNode(
  basePath: PathCommand[],
  nodeIndex: number,
  smoothness: number,
): PathCommand[] | null {
  const model = buildModel(basePath);
  if (!model) return null;
  const near = neighbours(model, nodeIndex);
  if (!near) return null;

  const s = Math.max(0, Math.min(100, smoothness)) / 100;
  const node = model.nodes[nodeIndex];
  const { prev, next, incoming, outgoing } = near;

  let tx = next.x - prev.x;
  let ty = next.y - prev.y;
  const tl = Math.hypot(tx, ty);
  if (tl < EPS) {
    // Neighbours coincide (e.g. a spike): fall back to the outgoing direction.
    tx = next.x - node.x;
    ty = next.y - node.y;
  }
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;

  const inLen = dist(prev, node) * HANDLE_FRACTION * s;
  const outLen = dist(node, next) * HANDLE_FRACTION * s;
  const handleIn: Pt = { x: node.x - tx * inLen, y: node.y - ty * inLen };
  const handleOut: Pt = { x: node.x + tx * outLen, y: node.y + ty * outLen };

  const path = basePath.map((cmd) => [...cmd] as PathCommand);
  const isLine = (seg: Segment) => seg.implicit || basePath[seg.cmdIdx]?.[0] === 'L';

  const build = (seg: Segment, side: 'in' | 'out'): PathCommand | null => {
    const start = model.nodes[seg.from];
    const end = model.nodes[seg.to];
    const base = seg.implicit ? undefined : basePath[seg.cmdIdx];
    // A straight segment with a zero-length handle is still a straight line.
    if (isLine(seg) && s === 0) return seg.implicit ? null : (['L', end.x, end.y] as PathCommand);
    const ctl = cubicControls(base, start, end);
    const c1 = side === 'out' ? handleOut : ctl.c1;
    const c2 = side === 'in' ? handleIn : ctl.c2;
    return ['C', c1.x, c1.y, c2.x, c2.y, end.x, end.y];
  };

  const edits: { seg: Segment; cmd: PathCommand | null }[] = [
    { seg: incoming, cmd: build(incoming, 'in') },
    { seg: outgoing, cmd: build(outgoing, 'out') },
  ];

  // Apply in-place edits first, then splice in an implicit closing edge (index shifts last).
  let insertImplicit: PathCommand | null = null;
  for (const { seg, cmd } of edits) {
    if (seg.implicit) {
      insertImplicit = cmd;
    } else if (cmd) {
      path[seg.cmdIdx] = cmd;
    }
  }
  if (insertImplicit && model.zIdx >= 0) {
    path.splice(model.zIdx, 0, insertImplicit);
  }
  return path;
}
