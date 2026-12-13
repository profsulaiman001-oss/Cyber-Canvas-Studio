/**
 * Spiexel local vector element library.
 *
 * 100% static: every asset is raw SVG path data bundled into the Vite build,
 * so the library works offline in the PWA, the Capacitor APK and the Electron
 * exe with zero network / CDN requests.
 *
 * Authoring rules for assets (keeps them safe to scale and edit as Fabric Paths):
 *  - One `d` string per asset, ABSOLUTE commands only: M L H V C Q Z (no arcs).
 *    The instantiator scales every number, which is only valid for those commands.
 *  - Coordinates live in `viewBox` (default 0 0 100 100) and fill ~90% of it.
 *  - `style: 'fill'` assets are solid shapes; `style: 'stroke'` assets are
 *    open/outline line art drawn with round caps and joins.
 *  - Sub-paths that must punch holes use `evenodd: true`.
 */

import { CORNER_ASSETS, ICONS_2D, WEDDING_ASSETS } from './vectorLibraryExtras';

export type VectorCategoryId =
  | 'basic' | 'badges' | 'icons' | 'icons2d' | 'arrows' | 'organic' | 'decor' | 'corners' | 'wedding';

/** Shapes that already have a native Fabric object creator in the canvas controller. */
export type NativeShape =
  | 'rect' | 'circle' | 'triangle' | 'rightTriangle'
  | 'star' | 'hexagon' | 'pentagon' | 'heart' | 'arrow';

export interface VectorCategory {
  id: VectorCategoryId;
  label: string;
}

export interface VectorAsset {
  id: string;
  name: string;
  category: VectorCategoryId;
  tags: string[];
  /** SVG path data, absolute M/L/H/V/C/Q/Z commands only. */
  d: string;
  /** Defaults to DEFAULT_VIEWBOX. */
  viewBox?: string;
  /** 'fill' (default) = solid shape, 'stroke' = outline / line art. */
  style?: 'fill' | 'stroke';
  /** Use the even-odd fill rule (shapes with cut-out holes). */
  evenodd?: boolean;
  /** Stroke width in viewBox units for 'stroke' assets (default 6). */
  strokeWidth?: number;
  /** Prefer the editor's native shape object (Rect, Circle, ...) over a Path. */
  native?: NativeShape;
}

export const DEFAULT_VIEWBOX = '0 0 100 100';
/** Spiexel accent colour used as the default fill / stroke of new elements. */
export const VECTOR_DEFAULT_COLOR = '#00f2fe';
export const DEFAULT_STROKE_WIDTH = 6;

export const VECTOR_CATEGORIES: VectorCategory[] = [
  { id: 'basic', label: 'Basic Shapes' },
  { id: 'badges', label: 'Badges & Banners' },
  { id: 'icons', label: 'UI Icons' },
  { id: 'icons2d', label: '2D Icons' },
  { id: 'arrows', label: 'Arrows & Connectors' },
  { id: 'organic', label: 'Organic & Blobs' },
  { id: 'decor', label: 'Decorative Flourishes' },
  { id: 'corners', label: 'Corners & Borders' },
  { id: 'wedding', label: 'Wedding & Frames' },
];

const BASE_LIBRARY: VectorAsset[] = [
  // ── Basic Shapes ──
  { id: 'square', name: 'Square', category: 'basic', tags: ['rectangle', 'box', 'block'], native: 'rect', d: 'M8 8 L92 8 L92 92 L8 92 Z' },
  { id: 'circle', name: 'Circle', category: 'basic', tags: ['round', 'dot', 'ellipse'], native: 'circle', d: 'M50 7 C73.75 7 93 26.25 93 50 C93 73.75 73.75 93 50 93 C26.25 93 7 73.75 7 50 C7 26.25 26.25 7 50 7 Z' },
  { id: 'triangle', name: 'Triangle', category: 'basic', tags: ['pyramid', 'warning', 'delta'], native: 'triangle', d: 'M50 8 L94 90 L6 90 Z' },
  { id: 'right-triangle', name: 'Right Triangle', category: 'basic', tags: ['wedge', 'corner', 'slope'], native: 'rightTriangle', d: 'M10 90 L10 10 L90 90 Z' },
  { id: 'star', name: 'Star', category: 'basic', tags: ['five point', 'favorite', 'rating'], native: 'star', d: 'M50 4 L61.17 34.63 L93.75 35.79 L68.07 55.87 L77.04 87.21 L50 69 L22.96 87.21 L31.93 55.87 L6.25 35.79 L38.83 34.63 Z' },
  { id: 'hexagon', name: 'Hexagon', category: 'basic', tags: ['six sides', 'honeycomb', 'polygon'], native: 'hexagon', d: 'M88.97 72.5 L50 95 L11.03 72.5 L11.03 27.5 L50 5 L88.97 27.5 Z' },
  { id: 'pentagon', name: 'Pentagon', category: 'basic', tags: ['five sides', 'polygon'], native: 'pentagon', d: 'M50 4 L93.75 35.79 L77.04 87.21 L22.96 87.21 L6.25 35.79 Z' },
  { id: 'heart', name: 'Heart', category: 'basic', tags: ['love', 'like', 'valentine'], native: 'heart', d: 'M50 90 C20 68 6 50 6 33 C6 19 17 9 30 9 C40 9 47 15 50 22 C53 15 60 9 70 9 C83 9 94 19 94 33 C94 50 80 68 50 90 Z' },
  { id: 'rounded-square', name: 'Rounded Square', category: 'basic', tags: ['squircle', 'tile', 'app icon', 'button'], d: 'M30 8 L70 8 C82.15 8 92 17.85 92 30 L92 70 C92 82.15 82.15 92 70 92 L30 92 C17.85 92 8 82.15 8 70 L8 30 C8 17.85 17.85 8 30 8 Z' },
  { id: 'diamond', name: 'Diamond', category: 'basic', tags: ['rhombus', 'gem', 'lozenge'], d: 'M50 5 L95 50 L50 95 L5 50 Z' },
  { id: 'octagon', name: 'Octagon', category: 'basic', tags: ['stop sign', 'eight sides', 'polygon'], d: 'M93.42 67.99 L67.99 93.42 L32.01 93.42 L6.58 67.99 L6.58 32.01 L32.01 6.58 L67.99 6.58 L93.42 32.01 Z' },
  { id: 'ring', name: 'Ring', category: 'basic', tags: ['donut', 'circle outline', 'loop', 'hollow'], evenodd: true, d: 'M50 6 C74.3 6 94 25.7 94 50 C94 74.3 74.3 94 50 94 C25.7 94 6 74.3 6 50 C6 25.7 25.7 6 50 6 Z M50 24 C35.64 24 24 35.64 24 50 C24 64.36 35.64 76 50 76 C64.36 76 76 64.36 76 50 C76 35.64 64.36 24 50 24 Z' },
  { id: 'crescent', name: 'Crescent', category: 'basic', tags: ['moon', 'night', 'lunar'], d: 'M62 7 C36 9 14 28 14 52 C14 78 38 94 64 92 C46 82 38 66 38 50 C38 32 48 17 62 7 Z' },
  // ── Badges & Banners ──
  { id: 'ribbon-banner', name: 'Ribbon Banner', category: 'badges', tags: ['banner', 'label', 'title', 'sale'], d: 'M20 28 L80 28 L80 64 L20 64 Z M2 38 L22 38 L22 72 L2 72 L12 55 Z M78 38 L98 38 L88 55 L98 72 L78 72 Z' },
  { id: 'seal-badge', name: 'Seal Badge', category: 'badges', tags: ['scalloped', 'stamp', 'certified', 'quality'], d: 'M50 3 C53.36 3 56.18 11.28 60.09 12.33 C64.01 13.38 70.59 7.61 73.5 9.3 C76.41 10.98 74.71 19.56 77.58 22.42 C80.44 25.29 89.02 23.59 90.7 26.5 C92.39 29.41 86.62 35.99 87.67 39.91 C88.72 43.82 97 46.64 97 50 C97 53.36 88.72 56.18 87.67 60.09 C86.62 64.01 92.39 70.59 90.7 73.5 C89.02 76.41 80.44 74.71 77.58 77.58 C74.71 80.44 76.41 89.02 73.5 90.7 C70.59 92.39 64.01 86.62 60.09 87.67 C56.18 88.72 53.36 97 50 97 C46.64 97 43.82 88.72 39.91 87.67 C35.99 86.62 29.41 92.39 26.5 90.7 C23.59 89.02 25.29 80.44 22.42 77.58 C19.56 74.71 10.98 76.41 9.3 73.5 C7.61 70.59 13.38 64.01 12.33 60.09 C11.28 56.18 3 53.36 3 50 C3 46.64 11.28 43.82 12.33 39.91 C13.38 35.99 7.61 29.41 9.3 26.5 C10.98 23.59 19.56 25.29 22.42 22.42 C25.29 19.56 23.59 10.98 26.5 9.3 C29.41 7.61 35.99 13.38 39.91 12.33 C43.82 11.28 46.64 3 50 3 Z' },
  { id: 'starburst', name: 'Starburst', category: 'badges', tags: ['sale', 'explosion', 'burst', 'promo', 'sticker'], d: 'M50 3 L56.83 15.67 L67.99 6.58 L69.44 20.9 L83.23 16.77 L79.1 30.56 L93.42 32.01 L84.33 43.17 L97 50 L84.33 56.83 L93.42 67.99 L79.1 69.44 L83.23 83.23 L69.44 79.1 L67.99 93.42 L56.83 84.33 L50 97 L43.17 84.33 L32.01 93.42 L30.56 79.1 L16.77 83.23 L20.9 69.44 L6.58 67.99 L15.67 56.83 L3 50 L15.67 43.17 L6.58 32.01 L20.9 30.56 L16.77 16.77 L30.56 20.9 L32.01 6.58 L43.17 15.67 Z' },
  { id: 'shield', name: 'Shield', category: 'badges', tags: ['security', 'protect', 'crest', 'defense'], d: 'M50 6 L88 20 C88 54 76 78 50 94 C24 78 12 54 12 20 Z' },
  { id: 'price-tag', name: 'Price Tag', category: 'badges', tags: ['label', 'sale', 'discount', 'shop'], evenodd: true, d: 'M8 14 L58 14 L94 50 L58 86 L8 86 Z M26 43 C22.13 43 19 46.13 19 50 C19 53.87 22.13 57 26 57 C29.87 57 33 53.87 33 50 C33 46.13 29.87 43 26 43 Z' },
  { id: 'bookmark', name: 'Bookmark', category: 'badges', tags: ['ribbon', 'save', 'flag', 'favorite'], d: 'M24 8 L76 8 L76 92 L50 70 L24 92 Z' },
  { id: 'pennant-flag', name: 'Pennant Flag', category: 'badges', tags: ['flag', 'banner', 'goal', 'milestone'], d: 'M16 6 L22 6 L22 94 L16 94 Z M22 12 L88 12 L68 34 L88 56 L22 56 Z' },
  { id: 'speech-bubble', name: 'Speech Bubble', category: 'badges', tags: ['chat', 'comment', 'message', 'quote', 'callout'], d: 'M22 10 L78 10 C88 10 94 16 94 26 L94 56 C94 66 88 72 78 72 L46 72 L24 92 L28 72 L22 72 C12 72 6 66 6 56 L6 26 C6 16 12 10 22 10 Z' },
  { id: 'medal', name: 'Medal', category: 'badges', tags: ['award', 'winner', 'prize', 'achievement'], d: 'M50 6 C66.57 6 80 19.43 80 36 C80 52.57 66.57 66 50 66 C33.43 66 20 52.57 20 36 C20 19.43 33.43 6 50 6 Z M30 62 L16 94 L31 87 L41 96 L52 66 Z M48 66 L59 96 L69 87 L84 94 L70 62 Z' },
  // ── UI Icons ──
  { id: 'icon-home', name: 'Home', category: 'icons', tags: ['house', 'main', 'start'], style: 'stroke', d: 'M10 48 L50 14 L90 48 M20 40 L20 88 L80 88 L80 40 M42 88 L42 62 L58 62 L58 88' },
  { id: 'icon-search', name: 'Search', category: 'icons', tags: ['magnifier', 'find', 'zoom', 'lens'], style: 'stroke', d: 'M42 15 C56.91 15 69 27.09 69 42 C69 56.91 56.91 69 42 69 C27.09 69 15 56.91 15 42 C15 27.09 27.09 15 42 15 Z M62 62 L88 88' },
  { id: 'icon-check', name: 'Check', category: 'icons', tags: ['tick', 'done', 'success', 'confirm', 'ok'], style: 'stroke', d: 'M14 52 L40 78 L88 24' },
  { id: 'icon-close', name: 'Close', category: 'icons', tags: ['x', 'cross', 'cancel', 'delete', 'remove'], style: 'stroke', d: 'M16 16 L84 84 M84 16 L16 84' },
  { id: 'icon-plus', name: 'Plus', category: 'icons', tags: ['add', 'new', 'create', 'cross'], style: 'stroke', d: 'M50 16 L50 84 M16 50 L84 50' },
  { id: 'icon-menu', name: 'Menu', category: 'icons', tags: ['hamburger', 'list', 'navigation', 'lines'], style: 'stroke', d: 'M16 28 L84 28 M16 50 L84 50 M16 72 L84 72' },
  { id: 'icon-bell', name: 'Bell', category: 'icons', tags: ['notification', 'alert', 'alarm', 'reminder'], style: 'stroke', d: 'M50 10 C32 10 24 24 24 40 L24 56 C24 66 16 70 14 76 L86 76 C84 70 76 66 76 56 L76 40 C76 24 68 10 50 10 Z M40 86 C42 94 58 94 60 86' },
  { id: 'icon-user', name: 'User', category: 'icons', tags: ['person', 'profile', 'account', 'avatar'], style: 'stroke', d: 'M50 14 C59.94 14 68 22.06 68 32 C68 41.94 59.94 50 50 50 C40.06 50 32 41.94 32 32 C32 22.06 40.06 14 50 14 Z M16 90 C16 66 30 56 50 56 C70 56 84 66 84 90' },
  { id: 'icon-play', name: 'Play', category: 'icons', tags: ['video', 'start', 'media', 'triangle'], style: 'stroke', d: 'M32 16 L84 50 L32 84 Z' },
  { id: 'icon-lock', name: 'Lock', category: 'icons', tags: ['secure', 'password', 'private', 'padlock'], style: 'stroke', d: 'M28 44 L72 44 C76.42 44 80 47.58 80 52 L80 80 C80 84.42 76.42 88 72 88 L28 88 C23.58 88 20 84.42 20 80 L20 52 C20 47.58 23.58 44 28 44 Z M32 44 L32 30 C32 18 40 10 50 10 C60 10 68 18 68 30 L68 44' },
  // ── Arrows & Connectors ──
  { id: 'arrow-right', name: 'Arrow', category: 'arrows', tags: ['right', 'next', 'direction', 'block arrow'], native: 'arrow', d: 'M6 38 L58 38 L58 18 L94 50 L58 82 L58 62 L6 62 Z' },
  { id: 'arrow-double', name: 'Double Arrow', category: 'arrows', tags: ['both', 'swap', 'horizontal', 'two way', 'exchange'], d: 'M5 50 L30 27 L30 42 L70 42 L70 27 L95 50 L70 73 L70 58 L30 58 L30 73 Z' },
  { id: 'arrow-up', name: 'Up Arrow', category: 'arrows', tags: ['upload', 'increase', 'block arrow', 'rise'], d: 'M50 6 L90 46 L64 46 L64 94 L36 94 L36 46 L10 46 Z' },
  { id: 'arrow-chevron', name: 'Chevron', category: 'arrows', tags: ['next', 'angle', 'forward', 'caret'], style: 'stroke', d: 'M34 12 L72 50 L34 88' },
  { id: 'arrow-curved', name: 'Curved Arrow', category: 'arrows', tags: ['swoosh', 'bend', 'turn', 'hand drawn'], style: 'stroke', d: 'M12 80 C12 40 40 22 82 26 M64 8 L84 26 L66 44' },
  { id: 'arrow-elbow', name: 'Elbow Connector', category: 'arrows', tags: ['flowchart', 'diagram', 'line', 'step', 'connector'], style: 'stroke', d: 'M10 86 L10 30 L86 30 M68 14 L86 30 L68 46' },
  { id: 'arrow-nodes', name: 'Node Connector', category: 'arrows', tags: ['link', 'flow', 'curve', 'line', 'diagram', 'dots'], style: 'stroke', d: 'M14 62 C18.42 62 22 65.58 22 70 C22 74.42 18.42 78 14 78 C9.58 78 6 74.42 6 70 C6 65.58 9.58 62 14 62 Z M86 22 C90.42 22 94 25.58 94 30 C94 34.42 90.42 38 86 38 C81.58 38 78 34.42 78 30 C78 25.58 81.58 22 86 22 Z M22 68 C54 68 46 32 78 32' },
  { id: 'arrow-uturn', name: 'U-Turn Arrow', category: 'arrows', tags: ['return', 'back', 'reverse', 'loop'], style: 'stroke', d: 'M24 90 L24 38 C24 24 34 14 48 14 L54 14 C68 14 76 24 76 38 L76 58 M60 44 L76 60 L92 44' },
  { id: 'arrow-refresh', name: 'Refresh Arrow', category: 'arrows', tags: ['reload', 'sync', 'rotate', 'circular', 'repeat'], style: 'stroke', d: 'M76.05 28.15 C85.23 39.09 86.59 54.62 79.44 67 C72.3 79.38 58.17 85.97 44.1 83.48 C30.02 81 19 69.98 16.52 55.9 C14.03 41.83 20.62 27.7 33 20.56 M13.19 17.77 L33 20.56 L25.51 39.1' },
  // ── Organic & Blobs ──
  { id: 'blob-1', name: 'Blob Soft', category: 'organic', tags: ['blob', 'abstract', 'fluid', 'shape', 'background'], d: 'M86.31 49.58 C85.61 60.23 75.95 72.74 68.52 78.8 C61.09 84.87 49.89 87.84 41.72 85.98 C33.54 84.12 24.22 76.84 19.48 67.66 C14.73 58.47 9.77 38.66 13.24 30.86 C16.71 23.07 30.38 23.56 40.3 20.9 C50.21 18.24 65.07 10.13 72.74 14.91 C80.41 19.69 87.02 38.94 86.31 49.58 Z' },
  { id: 'blob-2', name: 'Blob Stone', category: 'organic', tags: ['blob', 'pebble', 'abstract', 'fluid', 'rock'], d: 'M90.3 51.19 C91 61.49 80.34 84.26 69.57 90.23 C58.8 96.2 34.62 93.08 25.68 87.02 C16.75 80.96 14.51 65.86 15.97 53.86 C17.44 41.86 26.25 19.24 34.49 15.01 C42.73 10.77 56.09 22.41 65.39 28.44 C74.69 34.47 89.61 40.89 90.3 51.19 Z' },
  { id: 'blob-3', name: 'Blob Wave', category: 'organic', tags: ['blob', 'abstract', 'liquid', 'amoeba'], d: 'M86.43 50.62 C84.65 57.88 74.06 63.56 67.72 70.65 C61.39 77.73 54.58 93.95 48.43 93.13 C42.27 92.32 36.53 73.17 30.79 65.77 C25.05 58.36 16.09 56.64 13.98 48.69 C11.87 40.74 12.08 23.11 18.12 18.07 C24.16 13.02 40.16 16.93 50.21 18.42 C60.27 19.92 72.39 21.7 78.43 27.06 C84.46 32.43 88.22 43.35 86.43 50.62 Z' },
  { id: 'blob-4', name: 'Blob Cloudy', category: 'organic', tags: ['blob', 'abstract', 'organic', 'splash'], d: 'M79.59 47.89 C80.21 56.64 79.25 75.14 72.86 81.04 C66.48 86.93 51.65 85.18 41.27 83.26 C30.89 81.35 13.86 77.83 10.59 69.55 C7.32 61.27 16.43 41.53 21.65 33.57 C26.87 25.62 34.01 22.63 41.92 21.8 C49.84 20.96 62.86 24.21 69.14 28.56 C75.42 32.91 78.97 39.15 79.59 47.89 Z' },
  { id: 'leaf', name: 'Leaf', category: 'organic', tags: ['nature', 'plant', 'eco', 'green', 'foliage'], d: 'M10 90 C6 44 38 10 90 10 C94 62 62 94 10 90 Z' },
  { id: 'droplet', name: 'Droplet', category: 'organic', tags: ['water', 'drop', 'liquid', 'rain', 'tear'], d: 'M50 6 C50 6 18 44 18 64 C18 82 32 94 50 94 C68 94 82 82 82 64 C82 44 50 6 50 6 Z' },
  { id: 'cloud', name: 'Cloud', category: 'organic', tags: ['weather', 'sky', 'storage', 'sync'], d: 'M26 82 C12 82 5 70 9 60 C12 52 19 48 27 49 C26 32 41 20 55 25 C63 14 83 17 87 34 C98 36 100 54 92 64 C90 74 84 82 74 82 Z' },
  { id: 'wave', name: 'Wave', category: 'organic', tags: ['water', 'sea', 'ripple', 'curve', 'divider'], d: 'M4 38 C20 18 36 18 50 38 C64 58 80 58 96 38 L96 68 C80 88 64 88 50 68 C36 48 20 48 4 68 Z' },
  // ── Decorative Flourishes ──
  { id: 'flourish-divider', name: 'Divider Flourish', category: 'decor', tags: ['divider', 'separator', 'ornament', 'line', 'curl'], style: 'stroke', d: 'M4 54 L30 54 C42 54 40 28 50 28 C60 28 58 54 70 54 L96 54 M50 40 L56 47 L50 54 L44 47 Z' },
  { id: 'flourish-wavy', name: 'Wavy Line', category: 'decor', tags: ['wave', 'underline', 'squiggle', 'divider', 'curvy'], style: 'stroke', d: 'M4 50 C10 22 22 22 27 50 C32 78 44 78 50 50 C56 22 68 22 73 50 C78 78 90 78 96 50' },
  { id: 'flourish-zigzag', name: 'Zigzag', category: 'decor', tags: ['zig zag', 'underline', 'pattern', 'line', 'sharp'], style: 'stroke', d: 'M6 66 L20 34 L34 66 L48 34 L62 66 L76 34 L90 66' },
  { id: 'flourish-spiral', name: 'Spiral', category: 'decor', tags: ['swirl', 'curl', 'vortex', 'hypnotic', 'coil'], style: 'stroke', d: 'M53 50 C52.82 51 53.75 55.06 51.95 56 C50.15 56.94 44.29 57.92 42.22 55.65 C40.15 53.39 37.41 45.92 39.55 42.4 C41.68 38.89 50.02 33.3 55.02 34.56 C60.01 35.83 69.2 43.81 69.54 50 C69.88 56.19 63.84 69.17 57.06 71.73 C50.28 74.29 33.99 71.88 28.84 65.37 C23.69 58.87 20.95 40.44 26.17 32.68 C31.38 24.93 50.14 15.95 60.13 18.83 C70.11 21.72 85.74 38.56 86.08 50 C86.42 61.44 73.94 83.27 62.17 87.46 C50.4 91.64 23.69 85.84 15.46 75.09 C7.23 64.34 13.23 31.65 12.79 22.96 C12.34 14.27 12.79 22.96 12.79 22.96' },
  { id: 'flourish-sparkle', name: 'Sparkle', category: 'decor', tags: ['twinkle', 'shine', 'glitter', 'four point star', 'magic'], d: 'M50 4 C54 34 66 46 96 50 C66 54 54 66 50 96 C46 66 34 54 4 50 C34 46 46 34 50 4 Z' },
  { id: 'flourish-sunburst', name: 'Sunburst', category: 'decor', tags: ['sun', 'rays', 'shine', 'radial', 'light'], style: 'stroke', d: 'M76 50 L96 50 M72.52 63 L89.84 73 M63 72.52 L73 89.84 M50 76 L50 96 M37 72.52 L27 89.84 M27.48 63 L10.16 73 M24 50 L4 50 M27.48 37 L10.16 27 M37 27.48 L27 10.16 M50 24 L50 4 M63 27.48 L73 10.16 M72.52 37 L89.84 27 M50 37 C57.18 37 63 42.82 63 50 C63 57.18 57.18 63 50 63 C42.82 63 37 57.18 37 50 C37 42.82 42.82 37 50 37 Z' },
  { id: 'flourish-corner', name: 'Corner Frame', category: 'decor', tags: ['border', 'bracket', 'frame', 'edge', 'ornament'], style: 'stroke', d: 'M8 92 L8 30 C8 18 18 8 30 8 L92 8 M22 80 L22 38 C22 29 29 22 38 22 L80 22' },
  { id: 'flourish-curl', name: 'Curl Ornament', category: 'decor', tags: ['scroll', 'flourish', 'swirl', 'vintage', 'symmetry'], style: 'stroke', d: 'M50 76 C38 76 30 68 24 58 C18 48 22 32 36 32 C46 32 48 44 40 48 M50 76 C62 76 70 68 76 58 C82 48 78 32 64 32 C54 32 52 44 60 48 M50 76 L50 92' },
];

/** Base assets plus the 2D icon, corner/border and wedding sets (see vectorLibraryExtras.ts). */
export const VECTOR_LIBRARY: VectorAsset[] = [...BASE_LIBRARY, ...ICONS_2D, ...CORNER_ASSETS, ...WEDDING_ASSETS];

const CATEGORY_LABEL = new Map<VectorCategoryId, string>(
  VECTOR_CATEGORIES.map((c) => [c.id, c.label]),
);

export function getCategoryLabel(id: VectorCategoryId): string {
  return CATEGORY_LABEL.get(id) ?? id;
}

/** Pre-lowercased search haystack per asset, built once at module load. */
const SEARCH_INDEX = new Map<string, string>(
  VECTOR_LIBRARY.map((a) => [
    a.id,
    `${a.name} ${a.tags.join(' ')} ${getCategoryLabel(a.category)}`.toLowerCase(),
  ]),
);

export function getAssetsByCategory(category: VectorCategoryId | 'all'): VectorAsset[] {
  return category === 'all'
    ? VECTOR_LIBRARY
    : VECTOR_LIBRARY.filter((a) => a.category === category);
}

/**
 * Case-insensitive search over name, tags and category label.
 * Every whitespace-separated term must match; name matches rank first.
 * An empty query returns the (optionally category-filtered) list unchanged.
 */
export function searchVectorLibrary(
  query: string,
  category: VectorCategoryId | 'all' = 'all',
): VectorAsset[] {
  const pool = getAssetsByCategory(category);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return pool;

  const scored: Array<{ asset: VectorAsset; score: number }> = [];
  for (const asset of pool) {
    const hay = SEARCH_INDEX.get(asset.id) ?? '';
    if (!terms.every((t) => hay.includes(t))) continue;
    const name = asset.name.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (name.startsWith(t)) score += 3;
      else if (name.includes(t)) score += 2;
      else if (asset.tags.some((tag) => tag.toLowerCase().startsWith(t))) score += 1;
    }
    scored.push({ asset, score });
  }
  // Array.prototype.sort is stable, so equal scores keep library order.
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.asset);
}
