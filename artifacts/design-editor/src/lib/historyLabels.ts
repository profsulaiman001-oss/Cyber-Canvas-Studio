/** Names each history snapshot by comparing it with the one before it. */
type Obj = Record<string, unknown>;
interface Snapshot { objects?: Obj[]; background?: unknown; backgroundImage?: unknown }

/** First matching rule wins, so specific effects come before generic geometry. */
const RULES: [string, string[]][] = [
  ['Edit Text', ['text']],
  ['Apply Shadow', ['shadow', '_contactShadow', '_castShadow']],
  ['Inner Shadow', ['innerShadow', '_innerShadow']],
  ['3D Extrusion', ['effect3D', '_depth3d']],
  ['Apply Glow', ['_glow']],
  ['Edit Animation', ['animation']],
  ['Apply Perspective', ['_perspective']],
  ['Apply Texture', ['_texture', '_textureKey']],
  ['Adjust Image', ['filters', '_adjustments']],
  ['Text Effect', ['_textEffect', '_textCurve', 'typographyNeon', 'typographyTransform']],
  ['Change Font', ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'charSpacing', 'lineHeight', 'textAlign']],
  ['Change Fill', ['fill', '_gradientConfig']],
  ['Change Stroke', ['stroke', 'strokeWidth', 'strokeDashArray']],
  ['Apply Mask', ['clipPath']],
  ['Flip Layer', ['flipX', 'flipY']],
  ['Rotate Layer', ['angle']],
  ['Resize Layer', ['scaleX', 'scaleY', 'width', 'height', 'radius']],
  ['Move Layer', ['left', 'top']],
  ['Change Opacity', ['opacity']],
  ['Blend Mode', ['globalCompositeOperation']],
  ['Toggle Visibility', ['visible']],
  ['Lock Layer', ['lockMovementX', 'lockScalingX', 'selectable']],
  ['Rename Layer', ['_name']],
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const idOf = (o: Obj, i: number) => String(o._uid ?? o.id ?? i);

function kind(o: Obj): string {
  const type = String(o.type ?? '').toLowerCase();
  if (type.includes('text')) return 'Text';
  if (type === 'image') return 'Image';
  if (type === 'group') return 'Group';
  if (type === 'path') return 'Drawing';
  return type ? 'Shape' : 'Layer';
}

function describe(prev: Snapshot, next: Snapshot): string | null {
  const a = new Map((prev.objects ?? []).map((o, i) => [idOf(o, i), o]));
  const b = new Map((next.objects ?? []).map((o, i) => [idOf(o, i), o]));
  const added = [...b].filter(([id]) => !a.has(id)).map(([, o]) => o);
  const removed = [...a].filter(([id]) => !b.has(id)).map(([, o]) => o);
  if (added.length && removed.length) {
    if (added.length === 1 && kind(added[0]) === 'Group') return 'Group Layers';
    if (removed.length === 1 && kind(removed[0]) === 'Group') return 'Ungroup Layers';
    return 'Replace Layer';
  }
  if (added.length) return added.length > 1 ? `Add ${added.length} Layers` : `Add ${kind(added[0])}`;
  if (removed.length) return removed.length > 1 ? `Delete ${removed.length} Layers` : `Delete ${kind(removed[0])}`;
  if (!same(prev.background, next.background) || !same(prev.backgroundImage, next.backgroundImage)) return 'Change Background';

  const changed = new Set<string>();
  for (const [id, after] of b) {
    const before = a.get(id)!;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!same(before[key], after[key])) changed.add(key);
    }
  }
  const rule = RULES.find(([, keys]) => keys.some((key) => changed.has(key)));
  if (rule) return rule[0];
  if (!same([...a.keys()], [...b.keys()])) return 'Reorder Layers';
  return changed.size ? 'Edit Layer' : null;
}

export function labelHistory(snapshots: string[], start: number, end: number): string[] {
  const parse = (json: string | undefined): Snapshot | null => {
    try { return json ? (JSON.parse(json) as Snapshot) : null; } catch { return null; }
  };
  let prev = parse(snapshots[start - 1]);
  return snapshots.slice(start, end).map((json, offset) => {
    const index = start + offset;
    const next = parse(json);
    const label = index === 0
      ? (next?.objects?.length ? 'Opened Design' : 'Initial Canvas')
      : (prev && next ? describe(prev, next) : null);
    prev = next;
    return label ?? `Edit ${index}`;
  });
}
