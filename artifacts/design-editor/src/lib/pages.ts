/**
 * Multi-page (carousel / artboard) data model shared by the editor, the
 * project store and the `.spx` engine.
 *
 * A multi-page design is stored as an ordinary Fabric canvas JSON (the ACTIVE
 * page) plus a `spxPages` block. Because every existing storage path
 * (auto-save, Recents, desktop tabs, `.spx` import) already moves "a canvas
 * JSON" around, they all carry the extra pages without any change, and a
 * single-page design is byte-for-byte what it always was (no `spxPages`).
 */
import type { CanvasBgConfig } from '@/store/editorStore';
import { normalizeTransition, type PageTransition } from '@/lib/transitions';
import { DEFAULT_PAGE_DURATION, normalizePageDuration } from '@/lib/animation';

export const PAGES_KEY = 'spxPages';
export const MAX_PAGES = 30;
/** Canvas-JSON key carrying the page duration of a single-page design (omitted at the 3.0s default). */
export const PAGE_DURATION_KEY = 'spxDuration';

type Json = Record<string, unknown>;

/** Full page, as written to / read from a `.spx` archive. */
export interface DesignPage {
  id: string;
  name: string;
  background: CanvasBgConfig | null;
  canvasData: Json;
  thumbnailUrl?: string;
  /** Playback length in seconds (optional; 3.0s when absent). */
  duration?: number;
  transition?: PageTransition;
}

/** Page entry inside a project's canvas JSON. The active page's data is the JSON itself. */
export interface StoredPage {
  id: string;
  name: string;
  background: CanvasBgConfig | null;
  thumbnailUrl?: string;
  canvasData: Json | null;
  /** Playback length in seconds (optional; 3.0s when absent). */
  duration?: number;
  transition?: PageTransition;
}

export interface StoredPages {
  v: 1;
  activePageIndex: number;
  pages: StoredPage[];
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function newPageId(): string {
  return `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function autoPageName(index: number): string {
  return `Page ${index + 1}`;
}

/** "Page 3" style names follow the page's position; custom names never change. */
export function isAutoPageName(name: string): boolean {
  return /^page \d+$/i.test(name.trim());
}

export function isBgConfig(value: unknown): value is CanvasBgConfig {
  if (!isRecord(value)) return false;
  return (value.type === 'solid' || value.type === 'transparent' || value.type === 'gradient' || value.type === 'image')
    && typeof value.color === 'string'
    && Array.isArray(value.gradientStops);
}

/** Validate the `spxPages` block of a canvas JSON. Null when absent or unusable. */
export function readStoredPages(json: unknown): StoredPages | null {
  if (!isRecord(json)) return null;
  const raw = json[PAGES_KEY];
  if (!isRecord(raw) || !Array.isArray(raw.pages) || raw.pages.length === 0) return null;
  const pages: StoredPage[] = [];
  const seen = new Set<string>();
  raw.pages.slice(0, MAX_PAGES).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    let id = typeof entry.id === 'string' && entry.id ? entry.id : newPageId();
    if (seen.has(id)) id = newPageId();
    seen.add(id);
    pages.push({
      id,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 80) : autoPageName(index),
      background: isBgConfig(entry.background) ? entry.background : null,
      thumbnailUrl: typeof entry.thumbnailUrl === 'string' && entry.thumbnailUrl ? entry.thumbnailUrl : undefined,
      canvasData: isRecord(entry.canvasData) ? entry.canvasData : null,
      duration: typeof entry.duration === 'number' ? normalizePageDuration(entry.duration) : undefined,
      transition: normalizeTransition(entry.transition),
    });
  });
  if (pages.length === 0) return null;
  const index = typeof raw.activePageIndex === 'number' ? Math.round(raw.activePageIndex) : 0;
  return { v: 1, activePageIndex: Math.max(0, Math.min(pages.length - 1, index)), pages };
}

/** The canvas JSON without its `spxPages` block (what Fabric should load). */
export function stripStoredPages<T>(json: T): T {
  if (!isRecord(json) || !(PAGES_KEY in json)) return json;
  const { [PAGES_KEY]: _omit, ...rest } = json as Json;
  void _omit;
  return rest as T;
}

/** Page duration of a single-page design, or null when the file has none. */
export function readStoredDuration(json: unknown): number | null {
  if (!isRecord(json)) return null;
  const raw = json[PAGE_DURATION_KEY];
  return typeof raw === 'number' ? normalizePageDuration(raw) : null;
}

export function stripStoredDuration<T>(json: T): T {
  if (!isRecord(json) || !(PAGE_DURATION_KEY in json)) return json;
  const { [PAGE_DURATION_KEY]: _omit, ...rest } = json as Json;
  void _omit;
  return rest as T;
}

/** Adds the duration only when it differs from the default, so untouched designs serialize as before. */
export function attachStoredDuration<T extends Json>(json: T, duration: number | undefined): T {
  if (duration === undefined || duration === DEFAULT_PAGE_DURATION) return stripStoredDuration(json);
  return { ...json, [PAGE_DURATION_KEY]: normalizePageDuration(duration) };
}

export function attachStoredPages(json: Json, stored: StoredPages): Json {
  return { ...json, [PAGES_KEY]: stored };
}

export function cloneJson<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try { return structuredClone(value); } catch { /* fall through */ }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
