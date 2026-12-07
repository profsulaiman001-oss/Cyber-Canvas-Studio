/**
 * Spiexel offline mockup frame library.
 *
 * 100% static and declarative: every frame is a list of simple vector parts
 * (rect / ellipse / path) in "frame space" (0,0 = top-left of the frame).
 * The same parts feed two renderers:
 *   - src/lib/mockupFrames.ts   -> real Fabric objects grouped on the canvas
 *   - MockupThumb (Add Element) -> crisp SVG thumbnails
 * so thumbnails always match what lands on the canvas, with zero network use
 * (works in the PWA, the Capacitor APK and the Electron exe).
 *
 * Authoring rules:
 *  - The FIRST part must be the `body` and must span the whole frame bounds
 *    (it is the positional reference the image layout is computed from).
 *  - Everything must stay inside [0,width] x [0,height].
 *  - Strokes are centred on the declared geometry.
 *  - Path data uses absolute commands in frame space; x/y/w/h declare the
 *    path's exact bounding box.
 *  - Roles, bottom to top: body, detail, screenBg, placeholder, overlay.
 *    Placed artwork is inserted right above `placeholder`/`screenBg`
 *    and below `overlay`, so bezels, notches and glare stay on top of it.
 */

export type MockupId =
  | 'smartphone'
  | 'laptop-browser'
  | 'poster'
  | 'business-card'
  | 'billboard'
  | 'polaroid'
  | 'arch-window'
  | 'badge-frame';

export type MockupCategoryId = 'devices' | 'print' | 'creative';

export type MockupPartRole = 'body' | 'detail' | 'screenBg' | 'placeholder' | 'overlay';

export type MockupScreenShape = 'rect' | 'ellipse' | 'arch';

export interface MockupScreen {
  x: number;
  y: number;
  w: number;
  h: number;
  shape: MockupScreenShape;
  /** Corner radius for `rect` screens (frame-space px). */
  r: number;
}

export interface MockupPart {
  role: MockupPartRole;
  kind: 'rect' | 'ellipse' | 'path';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Corner radius (rect only). */
  rx?: number;
  /** Path data in frame space (path only). */
  d?: string;
  fill?: string;
  /** Vertical top -> bottom gradient; overrides `fill`. */
  gradient?: [string, string];
  stroke?: string;
  strokeWidth?: number;
  dash?: [number, number];
  opacity?: number;
}

export interface MockupDef {
  id: MockupId;
  name: string;
  category: MockupCategoryId;
  tags: string[];
  width: number;
  height: number;
  screen: MockupScreen;
  parts: MockupPart[];
}

export interface MockupCategory {
  id: MockupCategoryId;
  label: string;
}

export const MOCKUP_ACCENT = '#00F5FF';

export const MOCKUP_CATEGORIES: MockupCategory[] = [
  { id: 'devices', label: 'Devices' },
  { id: 'print', label: 'Print & Display' },
  { id: 'creative', label: 'Creative Frames' },
];

/* ─── authoring helpers ─── */

type PartOptions = Partial<Omit<MockupPart, 'role' | 'kind' | 'x' | 'y' | 'w' | 'h'>>;

const rect = (role: MockupPartRole, x: number, y: number, w: number, h: number, o: PartOptions = {}): MockupPart => ({
  role, kind: 'rect', x, y, w, h, ...o,
});

const ellipse = (role: MockupPartRole, x: number, y: number, w: number, h: number, o: PartOptions = {}): MockupPart => ({
  role, kind: 'ellipse', x, y, w, h, ...o,
});

const pathPart = (
  role: MockupPartRole,
  d: string,
  x: number,
  y: number,
  w: number,
  h: number,
  o: PartOptions = {},
): MockupPart => ({ role, kind: 'path', d, x, y, w, h, ...o });

const round = (n: number) => Math.round(n * 100) / 100;

/** Closed polygon with an exactly computed bounding box. */
const poly = (role: MockupPartRole, pts: Array<[number, number]>, o: PartOptions = {}): MockupPart => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const d = `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${round(p[0])} ${round(p[1])}`).join(' ')} Z`;
  return pathPart(role, d, minX, minY, Math.max(...xs) - minX, Math.max(...ys) - minY, o);
};

/** Arch (round-topped) outline; bounding box is exactly x,y,w,h (h >= w/2). */
export const archPathData = (x: number, y: number, w: number, h: number): string => {
  const r = w / 2;
  return `M ${round(x)} ${round(y + h)} L ${round(x)} ${round(y + r)} A ${round(r)} ${round(r)} 0 0 1 ${round(x + w)} ${round(y + r)} L ${round(x + w)} ${round(y + h)} Z`;
};

const arch = (role: MockupPartRole, x: number, y: number, w: number, h: number, o: PartOptions = {}): MockupPart =>
  pathPart(role, archPathData(x, y, w, h), x, y, w, h, o);

const SCREEN_GRADIENT: [string, string] = ['#0f2d36', '#0a1118'];
const PLACEHOLDER_STROKE = 'rgba(0,245,255,0.55)';
const DASH: [number, number] = [8, 6];

/** Dashed "drop artwork here" outline + a small landscape icon. Cyan on dark. */
const iconParts = (cx: number, cy: number, s: number): MockupPart[] => [
  ellipse('placeholder', cx + 0.13 * s, cy - 0.27 * s, 0.14 * s, 0.14 * s, { fill: MOCKUP_ACCENT, opacity: 0.85 }),
  poly(
    'placeholder',
    [
      [cx - 0.36 * s, cy + 0.26 * s],
      [cx - 0.1 * s, cy - 0.1 * s],
      [cx + 0.04 * s, cy + 0.08 * s],
      [cx + 0.18 * s, cy - 0.06 * s],
      [cx + 0.36 * s, cy + 0.26 * s],
    ],
    { fill: MOCKUP_ACCENT, opacity: 0.5 },
  ),
];

const dashedRect = (x: number, y: number, w: number, h: number, rx = 0): MockupPart =>
  rect('placeholder', x, y, w, h, { rx, fill: 'transparent', stroke: PLACEHOLDER_STROKE, strokeWidth: 2, dash: DASH });

/* ─── frames ─── */

export const MOCKUP_LIBRARY: MockupDef[] = [
  /* Devices */
  {
    id: 'smartphone',
    name: 'Smartphone Screen',
    category: 'devices',
    tags: ['phone', 'mobile', 'iphone', 'android', 'app', 'device', 'screen'],
    width: 320,
    height: 660,
    screen: { x: 16, y: 16, w: 288, h: 628, shape: 'rect', r: 35 },
    parts: [
      rect('body', 0, 0, 320, 660, { rx: 50, gradient: ['#323a47', '#10141b'] }),
      rect('detail', 0, 160, 3, 56, { fill: '#3a4250' }),
      rect('detail', 317, 200, 3, 84, { fill: '#3a4250' }),
      rect('detail', 5, 5, 310, 650, { rx: 45, fill: '#06080b' }),
      rect('screenBg', 16, 16, 288, 628, { rx: 35, gradient: SCREEN_GRADIENT }),
      dashedRect(30, 30, 260, 600, 24),
      ...iconParts(160, 330, 120),
      rect('overlay', 122, 30, 76, 22, { rx: 11, fill: '#05070a' }),
      rect('overlay', 1, 1, 318, 658, { rx: 49, fill: 'transparent', stroke: 'rgba(255,255,255,0.16)', strokeWidth: 1.5 }),
    ],
  },
  {
    id: 'laptop-browser',
    name: 'Tablet / Laptop Window',
    category: 'devices',
    tags: ['laptop', 'tablet', 'browser', 'window', 'website', 'desktop', 'web', 'screen', 'ipad'],
    width: 720,
    height: 480,
    screen: { x: 8, y: 52, w: 704, h: 420, shape: 'rect', r: 8 },
    parts: [
      rect('body', 0, 0, 720, 480, { rx: 16, fill: '#1a1f29' }),
      pathPart('detail', 'M 0 44 L 0 16 A 16 16 0 0 1 16 0 L 704 0 A 16 16 0 0 1 720 16 L 720 44 Z', 0, 0, 720, 44, { fill: '#232a35' }),
      rect('screenBg', 8, 52, 704, 420, { rx: 8, gradient: SCREEN_GRADIENT }),
      dashedRect(22, 66, 676, 392, 6),
      ...iconParts(360, 262, 140),
      ellipse('overlay', 18, 16, 12, 12, { fill: '#ff5f57' }),
      ellipse('overlay', 38, 16, 12, 12, { fill: '#febc2e' }),
      ellipse('overlay', 58, 16, 12, 12, { fill: '#28c840' }),
      rect('overlay', 96, 10, 528, 24, { rx: 12, fill: '#0d1117', stroke: '#2f3846', strokeWidth: 1 }),
      rect('overlay', 0.75, 0.75, 718.5, 478.5, { rx: 15.5, fill: 'transparent', stroke: 'rgba(255,255,255,0.12)', strokeWidth: 1.5 }),
    ],
  },

  /* Print & Display */
  {
    id: 'poster',
    name: 'Poster Frame',
    category: 'print',
    tags: ['poster', 'frame', 'print', 'wall', 'art', 'picture', 'canvas'],
    width: 480,
    height: 640,
    screen: { x: 62, y: 62, w: 356, h: 516, shape: 'rect', r: 0 },
    parts: [
      rect('body', 0, 0, 480, 640, { rx: 4, gradient: ['#2a313d', '#141922'] }),
      rect('detail', 12, 12, 456, 616, { fill: '#0b0e13', stroke: '#394252', strokeWidth: 1.5 }),
      rect('detail', 28, 28, 424, 584, { gradient: ['#f4f7fa', '#e2e8ee'] }),
      rect('screenBg', 62, 62, 356, 516, { gradient: SCREEN_GRADIENT }),
      dashedRect(76, 76, 328, 488),
      ...iconParts(240, 320, 150),
      rect('overlay', 62, 62, 356, 516, { fill: 'transparent', stroke: 'rgba(0,0,0,0.35)', strokeWidth: 3 }),
    ],
  },
  {
    id: 'business-card',
    name: 'Business Card',
    category: 'print',
    tags: ['business', 'card', 'print', 'stationery', 'brand', 'identity'],
    width: 560,
    height: 320,
    screen: { x: 16, y: 16, w: 528, h: 288, shape: 'rect', r: 8 },
    parts: [
      rect('body', 0, 0, 560, 320, { rx: 14, gradient: ['#ffffff', '#dfe5eb'] }),
      rect('screenBg', 16, 16, 528, 288, { rx: 8, gradient: SCREEN_GRADIENT }),
      dashedRect(30, 30, 500, 260, 4),
      ...iconParts(280, 160, 120),
      rect('overlay', 0.75, 0.75, 558.5, 318.5, { rx: 13.5, fill: 'transparent', stroke: 'rgba(0,0,0,0.18)', strokeWidth: 1.5 }),
    ],
  },
  {
    id: 'billboard',
    name: 'Display / Billboard',
    category: 'print',
    tags: ['billboard', 'display', 'horizontal', 'banner', 'sign', 'outdoor', 'ad', 'advert'],
    width: 800,
    height: 420,
    screen: { x: 22, y: 22, w: 756, h: 256, shape: 'rect', r: 2 },
    parts: [
      rect('body', 0, 0, 800, 420, { fill: 'transparent' }),
      rect('detail', 190, 300, 26, 120, { gradient: ['#3a4352', '#1a1f29'] }),
      rect('detail', 584, 300, 26, 120, { gradient: ['#3a4352', '#1a1f29'] }),
      rect('detail', 150, 296, 500, 10, { fill: '#232a35' }),
      rect('detail', 0, 0, 800, 300, { rx: 8, gradient: ['#2a313d', '#131820'] }),
      rect('detail', 10, 10, 780, 280, { rx: 4, fill: '#06080b' }),
      rect('screenBg', 22, 22, 756, 256, { rx: 2, gradient: SCREEN_GRADIENT }),
      dashedRect(36, 36, 728, 228, 2),
      ...iconParts(400, 150, 120),
      rect('overlay', 0.75, 0.75, 798.5, 298.5, { rx: 7.5, fill: 'transparent', stroke: 'rgba(255,255,255,0.14)', strokeWidth: 1.5 }),
    ],
  },

  /* Creative Frames */
  {
    id: 'polaroid',
    name: 'Polaroid Card',
    category: 'creative',
    tags: ['polaroid', 'photo', 'instant', 'card', 'snapshot', 'retro', 'picture'],
    width: 420,
    height: 500,
    screen: { x: 28, y: 28, w: 364, h: 364, shape: 'rect', r: 2 },
    parts: [
      rect('body', 0, 0, 420, 500, { rx: 6, gradient: ['#ffffff', '#e8edf2'] }),
      rect('screenBg', 28, 28, 364, 364, { rx: 2, gradient: SCREEN_GRADIENT }),
      dashedRect(42, 42, 336, 336, 2),
      ...iconParts(210, 210, 170),
      rect('detail', 120, 438, 180, 4, { rx: 2, fill: '#cfd6de' }),
      rect('overlay', 28, 28, 364, 364, { fill: 'transparent', stroke: 'rgba(0,0,0,0.3)', strokeWidth: 2 }),
      rect('overlay', 0.75, 0.75, 418.5, 498.5, { rx: 5.5, fill: 'transparent', stroke: 'rgba(0,0,0,0.12)', strokeWidth: 1.5 }),
    ],
  },
  {
    id: 'arch-window',
    name: 'Arch Window',
    category: 'creative',
    tags: ['arch', 'window', 'door', 'portal', 'boho', 'frame', 'arc'],
    width: 400,
    height: 560,
    screen: { x: 22, y: 22, w: 356, h: 516, shape: 'arch', r: 0 },
    parts: [
      arch('body', 0, 0, 400, 560, { gradient: ['#313947', '#10141b'] }),
      arch('detail', 10, 10, 380, 540, { fill: '#06080b' }),
      arch('screenBg', 22, 22, 356, 516, { gradient: SCREEN_GRADIENT }),
      arch('placeholder', 38, 38, 324, 484, { fill: 'transparent', stroke: PLACEHOLDER_STROKE, strokeWidth: 2, dash: DASH }),
      ...iconParts(200, 300, 170),
      arch('overlay', 22, 22, 356, 516, { fill: 'transparent', stroke: 'rgba(0,0,0,0.35)', strokeWidth: 3 }),
      arch('overlay', 1, 1, 398, 558, { fill: 'transparent', stroke: 'rgba(0,245,255,0.35)', strokeWidth: 2 }),
    ],
  },
  {
    id: 'badge-frame',
    name: 'Rounded Badge',
    category: 'creative',
    tags: ['badge', 'round', 'circle', 'avatar', 'profile', 'frame', 'portrait', 'seal'],
    width: 440,
    height: 440,
    screen: { x: 24, y: 24, w: 392, h: 392, shape: 'ellipse', r: 0 },
    parts: [
      ellipse('body', 0, 0, 440, 440, { gradient: ['#00F5FF', '#0a5560'] }),
      ellipse('detail', 12, 12, 416, 416, { fill: '#0b0f14' }),
      ellipse('screenBg', 24, 24, 392, 392, { gradient: SCREEN_GRADIENT }),
      ellipse('placeholder', 44, 44, 352, 352, { fill: 'transparent', stroke: PLACEHOLDER_STROKE, strokeWidth: 2, dash: DASH }),
      ...iconParts(220, 220, 170),
      ellipse('overlay', 24, 24, 392, 392, { fill: 'transparent', stroke: 'rgba(0,0,0,0.35)', strokeWidth: 3 }),
      ellipse('overlay', 1, 1, 438, 438, { fill: 'transparent', stroke: 'rgba(255,255,255,0.35)', strokeWidth: 1.5 }),
    ],
  },
];

export function getMockupDef(id: string): MockupDef | undefined {
  return MOCKUP_LIBRARY.find((def) => def.id === id);
}

export function getMockupsByCategory(id: MockupCategoryId): MockupDef[] {
  return MOCKUP_LIBRARY.filter((def) => def.category === id);
}

export function searchMockups(query: string): MockupDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return MOCKUP_LIBRARY;
  const words = q.split(/\s+/).filter(Boolean);
  return MOCKUP_LIBRARY.filter((def) => {
    const haystack = `${def.name} ${def.tags.join(' ')} mockup mockups frame`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
