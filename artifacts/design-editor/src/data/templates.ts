/**
 * Built-in, offline starter templates.
 *
 * Templates are plain data (a tiny element DSL authored in each template's own
 * pixel space). They are frozen at module load and NEVER handed to the editor
 * directly: `buildTemplateCanvasJSON` produces a brand-new Fabric 7 JSON
 * document (fresh object ids, fresh arrays) on every call, so starting a
 * project from a template can never mutate the base template.
 *
 * The same DSL drives `templatePreviewDataUrl`, an SVG preview used for cards
 * and as the initial project thumbnail until the editor saves a real one.
 */

export type TemplateCategory = 'social' | 'story' | 'poster' | 'banner' | 'cards' | 'slides';

export const TEMPLATE_CATEGORIES: { id: TemplateCategory; label: string }[] = [
  { id: 'social', label: 'Social Posts' },
  { id: 'story', label: 'Stories' },
  { id: 'poster', label: 'Posters' },
  { id: 'banner', label: 'Banners' },
  { id: 'cards', label: 'Cards' },
  { id: 'slides', label: 'Slides' },
];

interface BaseEl {
  /** Layer name shown in the Layers panel. */
  name?: string;
  opacity?: number;
  /** Degrees, rotating around the element's top-left corner (same as Fabric). */
  angle?: number;
  /** Soft neon glow (rendered as a zero-offset shadow). */
  glow?: { color: string; blur: number };
}

export interface RectEl extends BaseEl {
  kind: 'rect';
  x: number; y: number; w: number; h: number;
  fill: string;
  radius?: number;
  stroke?: string;
  strokeWidth?: number;
}

export interface CircleEl extends BaseEl {
  kind: 'circle';
  /** Top-left of the circle's bounding box. */
  x: number; y: number; r: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface TextEl extends BaseEl {
  kind: 'text';
  x: number; y: number; w: number;
  text: string;
  size: number;
  fill: string;
  weight?: 400 | 500 | 600 | 700;
  align?: 'left' | 'center' | 'right';
  font?: 'Inter' | 'JetBrains Mono';
  /** Letter spacing in px. */
  spacing?: number;
  lineHeight?: number;
  italic?: boolean;
}

export type TemplateElement = RectEl | CircleEl | TextEl;

export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  tags: string[];
  width: number;
  height: number;
  background: string;
  elements: TemplateElement[];
}

/* ── authoring helpers ─────────────────────────────────────────────────── */

type Opts<T> = Partial<Omit<T, 'kind'>>;
const R = (x: number, y: number, w: number, h: number, fill: string, o: Opts<RectEl> = {}): RectEl =>
  ({ kind: 'rect', x, y, w, h, fill, ...o });
const C = (x: number, y: number, r: number, fill: string, o: Opts<CircleEl> = {}): CircleEl =>
  ({ kind: 'circle', x, y, r, fill, ...o });
const T = (text: string, x: number, y: number, w: number, size: number, fill: string, o: Opts<TextEl> = {}): TextEl =>
  ({ kind: 'text', text, x, y, w, size, fill, ...o });

const CYAN = '#00F5FF';
const VIOLET = '#7B2FFF';
const INK = '#0d1117';
const PANEL = '#11141A';
const MUTED = '#9AA7B8';

const TEMPLATES: StarterTemplate[] = [
  {
    id: 'neon-launch',
    name: 'Neon Launch',
    description: 'Glowing rings and a bold announcement.',
    category: 'social',
    tags: ['launch', 'neon', 'announcement', 'dark', 'tech'],
    width: 1080, height: 1080, background: INK,
    elements: [
      C(190, 190, 350, 'transparent', { stroke: CYAN, strokeWidth: 6, glow: { color: CYAN, blur: 30 }, name: 'Outer Ring' }),
      C(290, 290, 250, 'transparent', { stroke: VIOLET, strokeWidth: 4, opacity: 0.85, name: 'Inner Ring' }),
      T('NEW DROP', 90, 400, 900, 34, CYAN, { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 10, name: 'Eyebrow' }),
      T('Launch\nDay', 90, 450, 900, 150, '#FFFFFF', { align: 'center', weight: 700, lineHeight: 1, name: 'Headline' }),
      T('Friday · 8 PM · Online', 90, 800, 900, 38, MUTED, { align: 'center', name: 'Details' }),
      R(390, 900, 300, 80, CYAN, { radius: 40, name: 'Button' }),
      T('Join now', 390, 922, 300, 34, INK, { align: 'center', weight: 600, name: 'Button Label' }),
    ],
  },
  {
    id: 'minimal-quote',
    name: 'Minimal Quote',
    description: 'Clean light layout for a pull quote.',
    category: 'social',
    tags: ['quote', 'minimal', 'light', 'typography'],
    width: 1080, height: 1080, background: '#F5F3EE',
    elements: [
      T('“', 90, 90, 200, 260, '#1A1A1A', { weight: 700, lineHeight: 1, name: 'Quote Mark' }),
      T('Good design is as little design as possible.', 110, 340, 860, 78, '#1A1A1A', { weight: 600, lineHeight: 1.15, name: 'Quote' }),
      R(110, 800, 90, 6, '#E8553D', { name: 'Accent Rule' }),
      T('Dieter Rams', 110, 830, 700, 40, '#1A1A1A', { weight: 600, name: 'Author' }),
      T('Industrial designer', 110, 886, 700, 32, '#6B6B6B', { name: 'Author Role' }),
    ],
  },
  {
    id: 'editorial-poster', name: 'Editorial Poster', description: 'Crisp white exhibition poster.',
    category: 'poster', tags: ['editorial', 'light', 'clean', 'white'],
    width: 1080, height: 1350, background: '#FFFFFF',
    elements: [
      T('Forms of\nQuiet', 80, 90, 920, 170, '#111111', { weight: 700, lineHeight: 1, name: 'Title' }),
      R(80, 500, 920, 620, '#2B59C3', { name: 'Block' }),
      C(560, 640, 180, '#F2C14E', { name: 'Sun' }),
      T('12 March to 4 May, City Gallery', 80, 1200, 920, 36, '#111111', { name: 'Details' }),
    ],
  },
  {
    id: 'daylight-market', name: 'Daylight Market', description: 'Bright flyer for a weekend event.',
    category: 'story', tags: ['flyer', 'light', 'bright', 'event'],
    width: 1080, height: 1920, background: '#FFD84D',
    elements: [
      C(240, 200, 300, '#FF6B4A', { name: 'Sun' }),
      T('Sunday\nMarket', 80, 900, 920, 190, '#163A2F', { align: 'center', weight: 700, lineHeight: 1, name: 'Headline' }),
      R(140, 1430, 800, 200, '#FFFFFF', { radius: 32, name: 'Info Card' }),
      T('9 AM to 3 PM\nRiverside Park', 140, 1475, 800, 48, '#163A2F', { align: 'center', lineHeight: 1.3, name: 'Details' }),
    ],
  },
  {
    id: 'studio-card', name: 'Studio Card', description: 'Minimal cream business card.',
    category: 'cards', tags: ['card', 'minimal', 'light', 'cream'],
    width: 1050, height: 600, background: '#FBF7EE',
    elements: [
      R(0, 0, 28, 600, '#1F6F5C', { name: 'Edge' }),
      T('Your Name', 100, 180, 800, 76, '#1C1C1C', { weight: 700, name: 'Name' }),
      T('Independent designer', 100, 290, 800, 34, '#1F6F5C', { name: 'Role' }),
      T('hello@example.com', 100, 450, 800, 30, '#55524C', { name: 'Contact' }),
    ],
  },
  {
    id: 'sale-burst',
    name: 'Mega Sale',
    description: 'High-contrast promo for a product sale.',
    category: 'social',
    tags: ['sale', 'promo', 'discount', 'shop', 'bold'],
    width: 1080, height: 1350, background: '#FF2E88',
    elements: [
      C(-220, 820, 520, '#FFD60A', { name: 'Sun Shape' }),
      C(720, -160, 340, '#7B2FFF', { opacity: 0.9, name: 'Violet Shape' }),
      T('THIS WEEKEND ONLY', 80, 140, 920, 40, '#FFFFFF', { font: 'JetBrains Mono', weight: 500, spacing: 6, name: 'Eyebrow' }),
      T('MEGA\nSALE', 80, 220, 920, 260, '#FFFFFF', { weight: 700, lineHeight: 0.95, name: 'Headline' }),
      T('50%', 80, 760, 700, 220, '#0d1117', { weight: 700, lineHeight: 1, name: 'Discount' }),
      T('OFF EVERYTHING', 80, 1000, 900, 64, '#0d1117', { weight: 700, name: 'Subhead' }),
      R(80, 1130, 420, 100, '#0d1117', { radius: 50, name: 'Button' }),
      T('Shop now', 80, 1158, 420, 44, '#FFFFFF', { align: 'center', weight: 600, name: 'Button Label' }),
    ],
  },
  {
    id: 'story-announcement',
    name: 'Story Announcement',
    description: 'Vertical story with a centered message.',
    category: 'story',
    tags: ['story', 'announcement', 'instagram', 'vertical', 'dark'],
    width: 1080, height: 1920, background: PANEL,
    elements: [
      R(0, 0, 1080, 14, CYAN, { name: 'Top Accent' }),
      C(140, 160, 400, 'transparent', { stroke: CYAN, strokeWidth: 5, opacity: 0.8, glow: { color: CYAN, blur: 28 }, name: 'Ring' }),
      C(300, 320, 240, VIOLET, { opacity: 0.35, name: 'Glow Disc' }),
      T('BIG NEWS', 90, 1010, 900, 40, CYAN, { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 12, name: 'Eyebrow' }),
      T('Something\nnew is\ncoming', 90, 1090, 900, 130, '#FFFFFF', { align: 'center', weight: 700, lineHeight: 1.05, name: 'Headline' }),
      T('Swipe up to be first in line', 90, 1520, 900, 42, MUTED, { align: 'center', name: 'Subhead' }),
      R(340, 1660, 400, 10, CYAN, { radius: 5, name: 'Swipe Bar' }),
    ],
  },
  {
    id: 'story-countdown',
    name: 'Story Countdown',
    description: 'Event countdown with big numerals.',
    category: 'story',
    tags: ['countdown', 'event', 'story', 'vertical', 'bold'],
    width: 1080, height: 1920, background: '#FFD60A',
    elements: [
      R(60, 60, 960, 1800, 'transparent', { stroke: '#0d1117', strokeWidth: 8, radius: 48, name: 'Frame' }),
      T('ONLY', 90, 300, 900, 60, '#0d1117', { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 14, name: 'Eyebrow' }),
      T('3', 90, 400, 900, 700, '#0d1117', { align: 'center', weight: 700, lineHeight: 1, name: 'Number' }),
      T('DAYS TO GO', 90, 1230, 900, 100, '#0d1117', { align: 'center', weight: 700, name: 'Label' }),
      R(240, 1420, 600, 110, '#0d1117', { radius: 55, name: 'Button' }),
      T('Save your spot', 240, 1452, 600, 46, '#FFD60A', { align: 'center', weight: 600, name: 'Button Label' }),
    ],
  },
  {
    id: 'event-poster',
    name: 'Event Poster',
    description: 'Clean editorial poster for a talk or meetup.',
    category: 'poster',
    tags: ['event', 'poster', 'meetup', 'conference', 'light'],
    width: 1200, height: 1800, background: '#F2EFE9',
    elements: [
      R(0, 0, 1200, 760, '#0d1117', { name: 'Hero Block' }),
      C(700, 120, 260, CYAN, { opacity: 0.95, name: 'Hero Disc' }),
      C(560, 300, 160, VIOLET, { opacity: 0.9, name: 'Hero Disc 2' }),
      T('DESIGN\nSUMMIT', 80, 880, 1040, 190, '#0d1117', { weight: 700, lineHeight: 0.95, name: 'Title' }),
      R(80, 1290, 140, 8, '#E8553D', { name: 'Accent Rule' }),
      T('A day of talks, workshops\nand honest feedback.', 80, 1330, 1040, 56, '#3A3A3A', { lineHeight: 1.25, name: 'Description' }),
      T('12 OCTOBER · 9:00 AM', 80, 1580, 1040, 40, '#0d1117', { font: 'JetBrains Mono', weight: 500, spacing: 4, name: 'Date' }),
      T('Studio Hall, Main Street', 80, 1640, 1040, 38, '#6B6B6B', { name: 'Venue' }),
    ],
  },
  {
    id: 'neon-concert',
    name: 'Neon Concert',
    description: 'Dark gig poster with glowing type.',
    category: 'poster',
    tags: ['concert', 'music', 'neon', 'poster', 'dark', 'night'],
    width: 1200, height: 1800, background: '#0B0C10',
    elements: [
      C(180, 190, 420, 'transparent', { stroke: '#FF2E88', strokeWidth: 6, glow: { color: '#FF2E88', blur: 36 }, name: 'Pink Ring' }),
      C(250, 290, 350, 'transparent', { stroke: CYAN, strokeWidth: 6, glow: { color: CYAN, blur: 36 }, name: 'Cyan Ring' }),
      T('LIVE', 100, 140, 1000, 48, '#FF2E88', { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 20, name: 'Eyebrow' }),
      T('MIDNIGHT\nSIGNAL', 100, 1060, 1000, 170, '#FFFFFF', { align: 'center', weight: 700, lineHeight: 1, glow: { color: CYAN, blur: 24 }, name: 'Title' }),
      T('+ Glass Harbor · Static Bloom', 100, 1440, 1000, 42, MUTED, { align: 'center', name: 'Support Acts' }),
      T('NOV 21  ·  DOORS 8 PM', 100, 1560, 1000, 44, CYAN, { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 4, name: 'Date' }),
      T('The Warehouse, Downtown', 100, 1630, 1000, 36, MUTED, { align: 'center', name: 'Venue' }),
    ],
  },
  {
    id: 'youtube-thumbnail',
    name: 'Bold Thumbnail',
    description: 'High-impact video thumbnail.',
    category: 'banner',
    tags: ['youtube', 'thumbnail', 'video', 'bold', 'landscape'],
    width: 1280, height: 720, background: '#0d1117',
    elements: [
      R(0, 0, 640, 720, '#FFD60A', { name: 'Color Block' }),
      C(760, 120, 220, CYAN, { opacity: 0.95, name: 'Disc' }),
      C(960, 380, 150, '#FF2E88', { opacity: 0.95, name: 'Disc 2' }),
      T('I TRIED', 60, 90, 620, 76, '#0d1117', { font: 'JetBrains Mono', weight: 500, spacing: 4, name: 'Eyebrow' }),
      T('30 DAYS\nOF\nDESIGN', 60, 200, 560, 112, '#0d1117', { weight: 700, lineHeight: 0.95, name: 'Title' }),
      R(60, 640, 300, 12, '#0d1117', { name: 'Underline' }),
    ],
  },
  {
    id: 'social-header',
    name: 'Profile Header',
    description: 'Wide banner for a profile or channel.',
    category: 'banner',
    tags: ['header', 'twitter', 'x', 'banner', 'profile', 'dark'],
    width: 1500, height: 500, background: PANEL,
    elements: [
      R(0, 0, 1500, 8, CYAN, { name: 'Top Accent' }),
      C(1040, -120, 380, 'transparent', { stroke: VIOLET, strokeWidth: 4, opacity: 0.9, name: 'Ring' }),
      C(1160, 0, 260, 'transparent', { stroke: CYAN, strokeWidth: 4, glow: { color: CYAN, blur: 24 }, name: 'Ring 2' }),
      T('Your Name', 100, 150, 900, 110, '#FFFFFF', { weight: 700, name: 'Name' }),
      T('Designer · Maker · Dreamer', 100, 285, 900, 46, CYAN, { font: 'JetBrains Mono', weight: 500, name: 'Tagline' }),
      T('yourhandle.com', 100, 370, 900, 36, MUTED, { name: 'Link' }),
    ],
  },
  {
    id: 'business-card',
    name: 'Business Card',
    description: 'Modern landscape card, front side.',
    category: 'cards',
    tags: ['business', 'card', 'contact', 'print', 'dark'],
    width: 1050, height: 600, background: INK,
    elements: [
      R(0, 0, 24, 600, CYAN, { name: 'Side Accent' }),
      C(720, -140, 260, 'transparent', { stroke: CYAN, strokeWidth: 3, opacity: 0.6, name: 'Ring' }),
      T('Alex Morgan', 90, 150, 700, 76, '#FFFFFF', { weight: 700, name: 'Name' }),
      T('CREATIVE DIRECTOR', 90, 245, 700, 28, CYAN, { font: 'JetBrains Mono', weight: 500, spacing: 6, name: 'Title' }),
      T('alex@studio.com\n+1 555 010 2030\nstudio.com', 90, 380, 700, 32, MUTED, { lineHeight: 1.5, name: 'Contact' }),
    ],
  },
  {
    id: 'invitation',
    name: 'Party Invitation',
    description: 'Playful portrait invitation card.',
    category: 'cards',
    tags: ['invitation', 'party', 'birthday', 'card', 'colorful'],
    width: 1050, height: 1470, background: '#FFF4E6',
    elements: [
      C(-160, -160, 380, '#FF2E88', { name: 'Corner Circle' }),
      C(700, 1060, 330, '#FFD60A', { name: 'Corner Circle 2' }),
      C(780, 120, 90, CYAN, { name: 'Dot' }),
      T("YOU'RE INVITED", 100, 480, 850, 38, '#0d1117', { align: 'center', font: 'JetBrains Mono', weight: 500, spacing: 8, name: 'Eyebrow' }),
      T('Sam’s\nBirthday\nBash', 100, 560, 850, 140, '#0d1117', { align: 'center', weight: 700, lineHeight: 1, name: 'Title' }),
      T('Saturday, June 14\n6:00 PM', 100, 1020, 850, 50, '#0d1117', { align: 'center', weight: 600, lineHeight: 1.3, name: 'Date' }),
      T('42 Garden Lane · RSVP by June 7', 100, 1210, 850, 34, '#6B4A2B', { align: 'center', name: 'Location' }),
    ],
  },
  {
    id: 'title-slide',
    name: 'Title Slide',
    description: 'Presentation opener in 16:9.',
    category: 'slides',
    tags: ['presentation', 'slide', 'title', 'deck', 'dark', '16:9'],
    width: 1920, height: 1080, background: INK,
    elements: [
      R(0, 0, 18, 1080, CYAN, { name: 'Side Accent' }),
      C(1180, 80, 420, 'transparent', { stroke: CYAN, strokeWidth: 5, glow: { color: CYAN, blur: 30 }, name: 'Ring' }),
      C(1320, 220, 280, 'transparent', { stroke: VIOLET, strokeWidth: 5, name: 'Ring 2' }),
      T('QUARTERLY REVIEW', 140, 330, 1100, 36, CYAN, { font: 'JetBrains Mono', weight: 500, spacing: 10, name: 'Eyebrow' }),
      T('Ideas worth\nbuilding', 140, 400, 1200, 160, '#FFFFFF', { weight: 700, lineHeight: 1.02, name: 'Title' }),
      T('Presented by Your Name · 2026', 140, 800, 1200, 40, MUTED, { name: 'Subtitle' }),
    ],
  },
];

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value as Record<string, unknown>).forEach(deepFreeze);
  }
  return value;
}

/** Read-only list of built-in templates. */
export const STARTER_TEMPLATES: readonly StarterTemplate[] = deepFreeze(TEMPLATES);

/** Templates highlighted on the Home tab. */
export const FEATURED_TEMPLATE_IDS = ['minimal-quote', 'neon-launch', 'daylight-market', 'story-announcement', 'editorial-poster', 'youtube-thumbnail', 'studio-card', 'title-slide'];

export function getFeaturedTemplates(): StarterTemplate[] {
  return FEATURED_TEMPLATE_IDS
    .map((id) => STARTER_TEMPLATES.find((t) => t.id === id))
    .filter((t): t is StarterTemplate => Boolean(t));
}

export function filterTemplates(query: string, category: TemplateCategory | 'all'): StarterTemplate[] {
  const q = query.trim().toLocaleLowerCase();
  return STARTER_TEMPLATES.filter((t) => {
    if (category !== 'all' && t.category !== category) return false;
    if (!q) return true;
    return (
      t.name.toLocaleLowerCase().includes(q) ||
      t.description.toLocaleLowerCase().includes(q) ||
      t.tags.some((tag) => tag.includes(q)) ||
      `${t.width}x${t.height}`.includes(q.replace(/\s/g, ''))
    );
  });
}

/* ── Fabric 7 JSON builder ─────────────────────────────────────────────── */

const FABRIC_VERSION = '7.3.1';

let uidCounter = 0;
function newUid(): string {
  uidCounter += 1;
  return `obj_${Date.now()}_${uidCounter}_${Math.random().toString(36).slice(2, 8)}`;
}

function commonProps(el: TemplateElement, type: string, defaultName: string, fill: string) {
  return {
    type,
    version: FABRIC_VERSION,
    originX: 'left',
    originY: 'top',
    left: el.x,
    top: el.y,
    fill,
    stroke: ('stroke' in el && el.stroke) || null,
    strokeWidth: ('strokeWidth' in el && el.strokeWidth) || 0,
    strokeDashArray: null,
    strokeLineCap: 'butt',
    strokeDashOffset: 0,
    strokeLineJoin: 'miter',
    strokeUniform: true,
    strokeMiterLimit: 4,
    scaleX: 1,
    scaleY: 1,
    angle: el.angle ?? 0,
    flipX: false,
    flipY: false,
    opacity: el.opacity ?? 1,
    shadow: el.glow
      ? { color: el.glow.color, blur: el.glow.blur, offsetX: 0, offsetY: 0, affectStroke: true, nonScaling: false }
      : null,
    visible: true,
    backgroundColor: '',
    fillRule: 'nonzero',
    paintFirst: 'fill',
    globalCompositeOperation: 'source-over',
    skewX: 0,
    skewY: 0,
    _uid: newUid(),
    _name: el.name ?? defaultName,
    _isCustomName: true,
  };
}

function elementToFabric(el: TemplateElement): Record<string, unknown> {
  switch (el.kind) {
    case 'rect':
      return {
        ...commonProps(el, 'Rect', 'Rectangle Shape', el.fill),
        width: el.w,
        height: el.h,
        rx: el.radius ?? 0,
        ry: el.radius ?? 0,
      };
    case 'circle':
      return {
        ...commonProps(el, 'Circle', 'Circle Shape', el.fill),
        radius: el.r,
      };
    case 'text': {
      const size = el.size;
      return {
        ...commonProps(el, 'Textbox', 'Heading Text', el.fill),
        width: el.w,
        text: el.text,
        fontSize: size,
        fontWeight: el.weight ?? 400,
        fontFamily: el.font ?? 'Inter',
        fontStyle: el.italic ? 'italic' : 'normal',
        lineHeight: el.lineHeight ?? 1.16,
        textAlign: el.align ?? 'left',
        charSpacing: el.spacing ? Math.round((el.spacing / size) * 1000) : 0,
        underline: false,
        overline: false,
        linethrough: false,
        textBackgroundColor: '',
        direction: 'ltr',
        splitByGrapheme: false,
        styles: [],
      };
    }
  }
}

/** A fresh, independent Fabric JSON document for the template. */
export function buildTemplateCanvasJSON(template: StarterTemplate): object {
  return {
    version: FABRIC_VERSION,
    objects: template.elements.map(elementToFabric),
    background: template.background,
  };
}

/* ── SVG preview ───────────────────────────────────────────────────────── */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgFill(fill: string): string {
  return fill === 'transparent' ? 'none' : esc(fill);
}

function elementToSvg(el: TemplateElement): string {
  const attrs: string[] = [];
  if (el.opacity !== undefined && el.opacity !== 1) attrs.push(`opacity="${el.opacity}"`);
  if (el.angle) attrs.push(`transform="rotate(${el.angle} ${el.x} ${el.y})"`);
  if (el.glow) attrs.push(`style="filter:drop-shadow(0 0 ${el.glow.blur / 2}px ${esc(el.glow.color)})"`);
  const common = attrs.join(' ');
  const stroke = 'stroke' in el && el.stroke ? ` stroke="${esc(el.stroke)}" stroke-width="${el.strokeWidth ?? 1}"` : '';

  if (el.kind === 'rect') {
    const rx = el.radius ? ` rx="${el.radius}"` : '';
    return `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}"${rx} fill="${svgFill(el.fill)}"${stroke} ${common}/>`;
  }
  if (el.kind === 'circle') {
    return `<circle cx="${el.x + el.r}" cy="${el.y + el.r}" r="${el.r}" fill="${svgFill(el.fill)}"${stroke} ${common}/>`;
  }

  const lh = el.lineHeight ?? 1.16;
  const mono = el.font === 'JetBrains Mono';
  const charW = el.size * (mono ? 0.6 : 0.56) + (el.spacing ?? 0);
  const maxChars = Math.max(1, Math.floor(el.w / charW));
  const lines: string[] = [];
  el.text.split('\n').forEach((paragraph) => {
    const words = paragraph.split(' ');
    let line = '';
    words.forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (next.length > maxChars && line) { lines.push(line); line = word; } else { line = next; }
    });
    lines.push(line);
  });
  const align = el.align ?? 'left';
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
  const tx = align === 'center' ? el.x + el.w / 2 : align === 'right' ? el.x + el.w : el.x;
  const family = mono ? "'JetBrains Mono',ui-monospace,monospace" : "Inter,system-ui,-apple-system,'Segoe UI',sans-serif";
  const spans = lines
    .map((line, i) => `<tspan x="${tx}" y="${el.y + el.size * lh * (i + 0.8)}">${esc(line) || '&#160;'}</tspan>`)
    .join('');
  const spacing = el.spacing ? ` letter-spacing="${el.spacing}"` : '';
  return `<text font-family="${family}" font-size="${el.size}" font-weight="${el.weight ?? 400}"${el.italic ? ' font-style="italic"' : ''} text-anchor="${anchor}"${spacing} fill="${esc(el.fill)}" ${common}>${spans}</text>`;
}

export function templatePreviewSvg(template: StarterTemplate): string {
  const { width: w, height: h } = template;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<defs><clipPath id="c"><rect width="${w}" height="${h}"/></clipPath></defs>` +
    `<g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="${esc(template.background)}"/>` +
    template.elements.map(elementToSvg).join('') +
    `</g></svg>`
  );
}

const previewCache = new Map<string, string>();

/** `data:` URL of the template's SVG preview (cached). Safe to use as <img src> or a project thumbnail. */
export function templatePreviewDataUrl(template: StarterTemplate): string {
  let url = previewCache.get(template.id);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(templatePreviewSvg(template))}`;
    previewCache.set(template.id, url);
  }
  return url;
}

/** Plain solid-color SVG thumbnail for a new blank design. */
export function blankPreviewDataUrl(width: number, height: number, background = '#ffffff'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${esc(background)}"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
