/**
 * Spiexel local 3D icon library.
 *
 * 100% offline: every icon is generated at runtime from the plain-text SVG
 * recipes below (layered gradients, stacked extrusion, bevel rim, gloss,
 * specular highlight, raised glyph and soft ground shadow). Nothing is
 * fetched, nothing is loaded from a CDN, and no binary assets are needed, so
 * the library works in the PWA, the Capacitor APK and the Electron exe.
 *
 * The panel previews use the SVG data URL directly; the canvas inserter
 * (lib/add3DIcon.ts) rasterizes the same SVG once into a PNG data URL.
 */

export interface ThreeDIconDef {
  id: string;
  name: string;
  tags: string[];
}

type ShapeKind = 'squircle' | 'circle' | 'wide';

interface Recipe extends ThreeDIconDef {
  shape: ShapeKind;
  /** Face gradient stops, painted along `dir` (x1,y1,x2,y2 in 0..1). */
  face: Array<[number, string]>;
  dir?: [number, number, number, number];
  /** Extrusion colour, top edge → bottom edge (hex). */
  side: [string, string];
  /** Colour of the raised glyph's own thickness (hex), top → bottom. */
  glyphSide: [string, string];
  /** Glyph is authored in a 100×100 box; scale + nudge in face space. */
  glyphScale: number;
  dx?: number;
  dy?: number;
  /** Coloured copies drawn under the glyph (chromatic-offset look). */
  ghosts?: Array<{ c: string; dx: number; dy: number }>;
  /** Draws the glyph with paint `c`; `top` is true for the white top layer. */
  glyph: (c: string, top: boolean) => string;
}

/* ─── glyph recipes (100×100 box, centred on 50,50) ─── */

const INSTAGRAM = (c: string) =>
  `<rect x="18" y="18" width="64" height="64" rx="19" fill="none" stroke="${c}" stroke-width="7.5"/>` +
  `<circle cx="50" cy="50" r="15" fill="none" stroke="${c}" stroke-width="7.5"/>` +
  `<circle cx="68" cy="32" r="4.6" fill="${c}"/>`;

const YOUTUBE = (c: string) =>
  `<path d="M41 26 L41 74 L81 50 Z" fill="${c}" stroke="${c}" stroke-width="9" stroke-linejoin="round"/>`;

const WHATSAPP = (c: string) =>
  `<path d="M50 11 C27 11 10 29 10 51 C10 59 12 66 16 72 L10 91 L30 85 C36 88 43 90 50 90 C73 90 90 72 90 51 C90 29 73 11 50 11 Z" fill="none" stroke="${c}" stroke-width="7.5" stroke-linejoin="round"/>` +
  `<path d="M36 29 C32 30 29 34 30 40 C33 53 44 65 58 71 C63 73 68 70 70 66 C71 64 70 62 68 61 L61 57 C59 56 57 57 56 58 L53 61 C48 59 42 53 39 47 L41 44 C42 43 43 41 42 39 L38 31 C37 29 37 29 36 29 Z" fill="${c}"/>`;

const X_LOGO = (c: string) =>
  `<g transform="translate(50 50) scale(3.55) translate(-12 -12)"><path fill="${c}" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></g>`;

const FACEBOOK = (c: string) =>
  `<path fill="${c}" d="M56 92 L56 56 L69 56 L71 42 L56 42 L56 34 C56 30 58 28 63 28 L72 28 L72 14 C69 14 65 13 60 13 C48 13 41 20 41 32 L41 42 L28 42 L28 56 L41 56 L41 92 Z"/>`;

const TIKTOK = (c: string) =>
  `<rect x="47" y="12" width="13" height="58" fill="${c}"/>` +
  `<circle cx="39" cy="69" r="18" fill="${c}"/>` +
  `<path fill="${c}" d="M60 12 C60 26 69 35 84 36 L84 49 C75 49 66 46 60 41 Z"/>`;

const LINKEDIN = (c: string) =>
  `<circle cx="23" cy="23" r="10.5" fill="${c}"/>` +
  `<rect x="13" y="39" width="20" height="49" rx="2" fill="${c}"/>` +
  `<path fill="${c}" d="M41 39 L59 39 L59 47 C62 41 68 37 77 37 C91 37 95 47 95 59 L95 88 L76 88 L76 64 C76 57 74 54 68 54 C62 54 59 58 59 65 L59 88 L41 88 Z"/>`;

const TELEGRAM = (c: string, top: boolean) =>
  `<path fill="${c}" d="M89 17 L11 46 C7 48 7 52 11 54 L30 60 L38 81 C39 84 42 85 45 83 L55 74 L71 87 C74 89 78 88 79 84 L93 23 C94 19 92 16 89 17 Z"/>` +
  (top ? `<path fill="#bcd3ea" d="M30 60 L80 29 L45 66 L41 80 L38 70 Z"/>` : '');

const DISCORD = (c: string) =>
  `<path fill="${c}" fill-rule="evenodd" d="M22 22 C30 17 39 14 39 14 L42 20 C48 19 52 19 58 20 L61 14 C61 14 70 17 78 22 C86 34 91 48 90 66 C84 72 77 75 71 77 L67 71 C70 70 72 69 75 67 C64 73 36 73 25 67 C28 69 30 70 33 71 L29 77 C23 75 16 72 10 66 C9 48 14 34 22 22 Z M37 40 C32 40 29 44 29 48.5 C29 53 32 57 37 57 C42 57 45 53 45 48.5 C45 44 42 40 37 40 Z M63 40 C58 40 55 44 55 48.5 C55 53 58 57 63 57 C68 57 71 53 71 48.5 C71 44 68 40 63 40 Z"/>`;

const SNAPCHAT = (c: string, top: boolean) =>
  `<path fill="${c}" stroke="${top ? '#16130a' : c}" stroke-width="5.5" stroke-linejoin="round" d="M50 11 C34 11 28 23 28 35 L28 43 C26 44 22 43 19 42 C17 42 15 43 16 45 C18 49 24 51 26 52 C26 55 22 61 14 65 C12 67 13 70 16 71 C20 72 24 73 26 75 C27 78 26 81 30 81 C34 81 38 79 42 82 C46 85 54 85 58 82 C62 79 66 81 70 81 C74 81 73 78 74 75 C76 73 80 72 84 71 C87 70 88 67 86 65 C78 61 74 55 74 52 C76 51 82 49 84 45 C85 43 83 42 81 42 C78 43 74 44 72 43 L72 35 C72 23 66 11 50 11 Z"/>`;

/* ─── icon recipes ─── */

const RECIPES: Recipe[] = [
  {
    id: 'instagram', name: 'Instagram', shape: 'squircle',
    tags: ['insta', 'ig', 'camera', 'photo', 'social', 'social media', 'reels'],
    face: [[0, '#FEDA77'], [0.26, '#F58529'], [0.52, '#DD2A7B'], [0.78, '#8134AF'], [1, '#515BD4']],
    dir: [0.05, 1, 0.95, 0],
    side: ['#8a2a74', '#431348'], glyphSide: ['#d9a6c9', '#8a4a82'],
    glyphScale: 0.95, glyph: INSTAGRAM,
  },
  {
    id: 'youtube', name: 'YouTube', shape: 'wide',
    tags: ['yt', 'video', 'play', 'channel', 'subscribe', 'social', 'social media', 'stream'],
    face: [[0, '#ff5a5a'], [1, '#d10a0a']], dir: [0, 0, 0.3, 1],
    side: ['#9a0000', '#560000'], glyphSide: ['#f1c2c2', '#b66a6a'],
    glyphScale: 1.0, dx: 3, glyph: YOUTUBE,
  },
  {
    id: 'whatsapp', name: 'WhatsApp', shape: 'circle',
    tags: ['wa', 'chat', 'message', 'phone', 'call', 'social', 'social media', 'messenger'],
    face: [[0, '#6bf596'], [1, '#0aa63f']], dir: [0.2, 0, 0.8, 1],
    side: ['#087a30', '#04461a'], glyphSide: ['#bdecc9', '#5aa873'],
    glyphScale: 0.84, dy: -1, glyph: WHATSAPP,
  },
  {
    id: 'x-twitter', name: 'X (Twitter)', shape: 'squircle',
    tags: ['x', 'twitter', 'tweet', 'post', 'social', 'social media', 'microblog'],
    face: [[0, '#40444c'], [1, '#08090b']], dir: [0.1, 0, 0.9, 1],
    side: ['#17181b', '#000000'], glyphSide: ['#aeb4be', '#565b66'],
    glyphScale: 0.86, glyph: X_LOGO,
  },
  {
    id: 'facebook', name: 'Facebook', shape: 'circle',
    tags: ['fb', 'meta', 'like', 'social', 'social media', 'network'],
    face: [[0, '#4aa3ff'], [1, '#0a52cf']], dir: [0.2, 0, 0.8, 1],
    side: ['#0a3c96', '#052665'], glyphSide: ['#c2d9f7', '#6c93cc'],
    glyphScale: 0.88, dx: 2, dy: 3, glyph: FACEBOOK,
  },
  {
    id: 'tiktok', name: 'TikTok', shape: 'squircle',
    tags: ['tt', 'short video', 'music', 'note', 'dance', 'social', 'social media', 'reels'],
    face: [[0, '#34343a'], [1, '#050506']], dir: [0.1, 0, 0.9, 1],
    side: ['#101012', '#000000'], glyphSide: ['#9a9aa4', '#4a4a52'],
    ghosts: [{ c: '#25f4ee', dx: -3, dy: -2.4 }, { c: '#fe2c55', dx: 3, dy: 2.4 }],
    glyphScale: 0.96, dx: 1, glyph: TIKTOK,
  },
  {
    id: 'linkedin', name: 'LinkedIn', shape: 'squircle',
    tags: ['in', 'job', 'career', 'professional', 'business', 'network', 'social', 'social media'],
    face: [[0, '#3b9be6'], [1, '#0a56ad']], dir: [0.1, 0, 0.9, 1],
    side: ['#073f80', '#042752'], glyphSide: ['#c4dcf3', '#6a95c4'],
    glyphScale: 0.88, dx: -3, dy: -1, glyph: LINKEDIN,
  },
  {
    id: 'telegram', name: 'Telegram', shape: 'circle',
    tags: ['tg', 'plane', 'paper plane', 'send', 'message', 'chat', 'social', 'social media'],
    face: [[0, '#5fd0fa'], [1, '#1789cc']], dir: [0.2, 0, 0.8, 1],
    side: ['#0f6a9c', '#07405f'], glyphSide: ['#c3e3f4', '#66a3c4'],
    glyphScale: 0.8, dx: -2, dy: 1, glyph: TELEGRAM,
  },
  {
    id: 'discord', name: 'Discord', shape: 'squircle',
    tags: ['game', 'gaming', 'controller', 'voice', 'chat', 'community', 'social', 'social media'],
    face: [[0, '#8794ff'], [1, '#3f4bd3']], dir: [0.1, 0, 0.9, 1],
    side: ['#2a3399', '#171d66'], glyphSide: ['#cfd4fb', '#7b84cc'],
    glyphScale: 0.86, dy: 3, glyph: DISCORD,
  },
  {
    id: 'snapchat', name: 'Snapchat', shape: 'squircle',
    tags: ['snap', 'ghost', 'camera', 'story', 'social', 'social media'],
    face: [[0, '#fffd7a'], [1, '#f3d400']], dir: [0.1, 0, 0.9, 1],
    side: ['#b59d00', '#6e5f00'], glyphSide: ['#8b7a10', '#4a4108'],
    glyphScale: 0.96, dy: 1, glyph: SNAPCHAT,
  },
];

export const THREE_D_CATEGORY_LABEL = '3D Icons';

export const THREE_D_ICON_LIBRARY: ThreeDIconDef[] = RECIPES.map(({ id, name, tags }) => ({ id, name, tags }));

/* ─── SVG builder ─── */

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

function lerpColor(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${mix(ar, br)}${mix(ag, bg)}${mix(ab, bb)}`;
}

interface ShapeGeometry {
  /** Shape element carrying id="base" and no paint attributes. */
  el: string;
  cx: number;
  cy: number;
  top: number;
  w: number;
  h: number;
  bottom: number;
  viewBox: { x: number; y: number; w: number; h: number };
}

const DEPTH = 12;

function geometry(kind: ShapeKind): ShapeGeometry {
  switch (kind) {
    case 'circle':
      return {
        el: '<circle id="base" cx="120" cy="110" r="80"/>',
        cx: 120, cy: 110, top: 30, w: 160, h: 160, bottom: 190,
        viewBox: { x: 16, y: 18, w: 208, h: 208 },
      };
    case 'wide':
      return {
        el: '<rect id="base" x="24" y="48" width="192" height="128" rx="42"/>',
        cx: 120, cy: 112, top: 48, w: 192, h: 128, bottom: 176,
        viewBox: { x: 12, y: 30, w: 216, h: 180 },
      };
    default:
      return {
        el: '<rect id="base" x="40" y="30" width="160" height="160" rx="46"/>',
        cx: 120, cy: 110, top: 30, w: 160, h: 160, bottom: 190,
        viewBox: { x: 16, y: 18, w: 208, h: 208 },
      };
  }
}

const f = (n: number) => String(Math.round(n * 100) / 100);

function buildSvg(r: Recipe): string {
  const g = geometry(r.shape);
  const [dx1, dy1, dx2, dy2] = r.dir ?? [0, 0, 1, 1];
  const gs = r.glyphScale;
  const tx = g.cx + (r.dx ?? 0) - 50 * gs;
  const ty = g.cy + (r.dy ?? 0) - 50 * gs;
  const T = `translate(${f(tx)} ${f(ty)}) scale(${gs})`;
  const GD = 5; // glyph thickness in px
  const shadowCy = g.bottom + DEPTH + 5;

  const faceStops = r.face
    .map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`)
    .join('');

  let extrusion = '';
  for (let k = DEPTH; k >= 1; k--) {
    extrusion += `<use xlink:href="#base" y="${k}" fill="${lerpColor(r.side[0], r.side[1], k / DEPTH)}"/>`;
  }

  let ghosts = '';
  for (const gh of r.ghosts ?? []) {
    ghosts += `<g transform="translate(${gh.dx} ${gh.dy})"><g transform="${T}">${r.glyph(gh.c, false)}</g></g>`;
  }

  let glyphStack = '';
  for (let k = GD; k >= 1; k--) {
    const c = lerpColor(r.glyphSide[0], r.glyphSide[1], k / GD);
    glyphStack += `<g transform="translate(0 ${k})"><g transform="${T}">${r.glyph(c, false)}</g></g>`;
  }

  const vb = g.viewBox;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${vb.w * 3}" height="${vb.h * 3}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">` +
    `<defs>` +
    g.el +
    `<clipPath id="clip"><use xlink:href="#base"/></clipPath>` +
    `<filter id="blur" x="-30%" y="-100%" width="160%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>` +
    `<filter id="gsh" x="-30%" y="-30%" width="160%" height="170%">` +
    `<feGaussianBlur in="SourceAlpha" stdDeviation="2.6"/><feOffset dy="5"/>` +
    `<feComponentTransfer><feFuncA type="linear" slope="0.5"/></feComponentTransfer>` +
    `<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
    `<linearGradient id="face" x1="${dx1}" y1="${dy1}" x2="${dx2}" y2="${dy2}">${faceStops}</linearGradient>` +
    `<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.3"/></linearGradient>` +
    `<radialGradient id="spec" cx="0.28" cy="0.18" r="0.65">` +
    `<stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="bevel" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="0.35" stop-color="#fff" stop-opacity="0.12"/>` +
    `<stop offset="0.65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient>` +
    `<linearGradient id="gtop" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e3eaf6"/></linearGradient>` +
    `</defs>` +
    // ground contact shadow
    `<ellipse cx="${g.cx}" cy="${f(shadowCy)}" rx="${f(g.w * 0.42)}" ry="8" fill="#000" opacity="0.42" filter="url(#blur)"/>` +
    // extrusion (depth)
    extrusion +
    // face
    `<use xlink:href="#base" fill="url(#face)"/>` +
    `<use xlink:href="#base" fill="url(#shade)"/>` +
    `<use xlink:href="#base" fill="url(#spec)"/>` +
    `<g clip-path="url(#clip)">` +
    `<ellipse cx="${g.cx}" cy="${f(g.top + g.h * 0.02)}" rx="${f(g.w * 0.72)}" ry="${f(g.h * 0.4)}" fill="url(#gloss)"/>` +
    `<use xlink:href="#base" fill="none" stroke="url(#bevel)" stroke-width="7"/>` +
    `</g>` +
    // raised glyph
    `<g filter="url(#gsh)">${ghosts}${glyphStack}<g transform="${T}">${r.glyph('url(#gtop)', true)}</g></g>` +
    `</svg>`
  );
}

const RECIPE_BY_ID = new Map<string, Recipe>(RECIPES.map((r) => [r.id, r]));
const SVG_CACHE = new Map<string, string>();

/** Raw SVG markup for an icon (built once, then cached). */
export function getThreeDIconSvg(id: string): string {
  let svg = SVG_CACHE.get(id);
  if (!svg) {
    const recipe = RECIPE_BY_ID.get(id);
    if (!recipe) return '';
    svg = buildSvg(recipe);
    SVG_CACHE.set(id, svg);
  }
  return svg;
}

/** `data:` URL of the icon SVG, usable as <img src> with zero network access. */
export function getThreeDIconDataUrl(id: string): string {
  const svg = getThreeDIconSvg(id);
  return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : '';
}

export function getThreeDIconDef(id: string): ThreeDIconDef | undefined {
  return RECIPE_BY_ID.get(id);
}

/* ─── search ─── */

const SEARCH_INDEX = new Map<string, string>(
  THREE_D_ICON_LIBRARY.map((a) => [
    a.id,
    `${a.name} ${a.tags.join(' ')} ${THREE_D_CATEGORY_LABEL} 3d icon icons`.toLowerCase(),
  ]),
);

/** Same matching rules as searchVectorLibrary: every term must match, name matches rank first. */
export function searchThreeDIcons(query: string): ThreeDIconDef[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return THREE_D_ICON_LIBRARY;

  const scored: Array<{ icon: ThreeDIconDef; score: number }> = [];
  for (const icon of THREE_D_ICON_LIBRARY) {
    const hay = SEARCH_INDEX.get(icon.id) ?? '';
    if (!terms.every((t) => hay.includes(t))) continue;
    const name = icon.name.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (name.startsWith(t)) score += 3;
      else if (name.includes(t)) score += 2;
      else if (icon.tags.some((tag) => tag.toLowerCase().startsWith(t))) score += 1;
    }
    scored.push({ icon, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.icon);
}
