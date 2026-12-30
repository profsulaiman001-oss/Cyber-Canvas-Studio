import { useCallback, useEffect, useState } from 'react';
import { applySurface } from '@/lib/appearance';

/**
 * App-level preferences for Spiexel, persisted in localStorage so they work
 * offline and survive restarts. Everything is validated on read, so a missing,
 * hand-edited or corrupt entry silently falls back to the defaults.
 *
 * Per-design editor options (grid, snapping, canvas size) are deliberately NOT
 * stored here — they live in the editor. Older saved entries that still carry
 * those keys are simply ignored and dropped on the next write.
 */
export const APP_SETTINGS_KEY = 'spiexel_app_settings';

export const MIN_CANVAS_PX = 16;
export const MAX_CANVAS_PX = 8000;

export type ExportFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf';
export type ExportScale = '1' | '2' | '3' | '4';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['png', 'jpeg', 'webp', 'svg', 'pdf'];

export type AppSurface = 'obsidian' | 'oled' | 'slate';
export const APP_SURFACES: readonly AppSurface[] = ['obsidian', 'oled', 'slate'];

export type PreviewQuality = 'standard' | 'high';

export type AutoSaveMode = 'instant' | '30s' | '2m' | 'off';
export const AUTO_SAVE_MODES: readonly AutoSaveMode[] = ['instant', '30s', '2m', 'off'];
/** Quiet time (ms) before a change is written. `null` means manual saving only. */
export const AUTO_SAVE_DELAYS: Record<AutoSaveMode, number | null> = {
  instant: 1500,
  '30s': 30_000,
  '2m': 120_000,
  off: null,
};

export interface AppSettings {
  /** Size (px) pre-filled in the Create launchpad and used for new blank designs. */
  defaultWidth: number;
  defaultHeight: number;
  /** Export dialog defaults. */
  exportFormat: ExportFormat;
  exportQuality: number; // 1–100, JPEG / WEBP (and PDF page image)
  exportScale: ExportScale;
  /** Studio surface theme (applied live through CSS variables). */
  surface: AppSurface;
  /** Light haptic ticks on touch devices that support them. */
  haptics: boolean;
  /** Friendly name shown on the PC when this phone is paired. */
  deviceName: string;
  /** `high` renders the editor canvas at the device pixel ratio; `standard` at 1×. */
  previewQuality: PreviewQuality;
  /** How soon edits are written to local storage. */
  autoSave: AutoSaveMode;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultWidth: 1080,
  defaultHeight: 1080,
  exportFormat: 'png',
  exportQuality: 95,
  exportScale: '2',
  surface: 'obsidian',
  haptics: true,
  deviceName: '',
  previewQuality: 'high',
  autoSave: 'instant',
};

export function clampCanvasDimension(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_APP_SETTINGS.defaultWidth;
  return Math.min(MAX_CANVAS_PX, Math.max(MIN_CANVAS_PX, Math.round(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeSettings(raw: unknown): AppSettings {
  const d = DEFAULT_APP_SETTINGS;
  if (!isRecord(raw)) return { ...d };
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    defaultWidth: clampCanvasDimension(num(raw.defaultWidth, d.defaultWidth)),
    defaultHeight: clampCanvasDimension(num(raw.defaultHeight, d.defaultHeight)),
    exportFormat: EXPORT_FORMATS.includes(raw.exportFormat as ExportFormat) ? (raw.exportFormat as ExportFormat) : 'png',
    exportQuality: Math.min(100, Math.max(1, Math.round(num(raw.exportQuality, d.exportQuality)))),
    exportScale: raw.exportScale === '1' || raw.exportScale === '3' || raw.exportScale === '4' ? raw.exportScale : '2',
    surface: APP_SURFACES.includes(raw.surface as AppSurface) ? (raw.surface as AppSurface) : d.surface,
    haptics: bool(raw.haptics, d.haptics),
    deviceName: typeof raw.deviceName === 'string' ? raw.deviceName.slice(0, 32) : '',
    previewQuality: raw.previewQuality === 'standard' ? 'standard' : 'high',
    autoSave: AUTO_SAVE_MODES.includes(raw.autoSave as AutoSaveMode) ? (raw.autoSave as AutoSaveMode) : d.autoSave,
  };
}

/** In-memory copy so hot paths (every canvas change) never re-parse localStorage. */
let cached: AppSettings | null = null;

if (typeof window !== 'undefined') {
  // Another tab / window changed the preferences.
  window.addEventListener('storage', (event) => {
    if (event.key === APP_SETTINGS_KEY || event.key === null) cached = null;
  });
}

export function loadAppSettings(): AppSettings {
  if (!cached) {
    try {
      const stored = localStorage.getItem(APP_SETTINGS_KEY);
      cached = sanitizeSettings(stored ? JSON.parse(stored) : null);
    } catch {
      cached = { ...DEFAULT_APP_SETTINGS };
    }
  }
  return { ...cached };
}

const CHANGED = 'spx:settings';

export function saveAppSettings(settings: AppSettings): void {
  cached = { ...settings };
  queueMicrotask(() => window.dispatchEvent(new Event(CHANGED)));
  try {
    localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be full or blocked; the in-memory value still applies this session.
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);

  useEffect(() => {
    const sync = () => setSettings(loadAppSettings());
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, []);

  const update = useCallback((patch: Partial<AppSettings>) => {
    const next = sanitizeSettings({ ...loadAppSettings(), ...patch });
    setSettings(next);
    saveAppSettings(next);
    applySurface(next.surface);
  }, []);

  const reset = useCallback(() => {
    const next = { ...DEFAULT_APP_SETTINGS };
    setSettings(next);
    saveAppSettings(next);
    applySurface(next.surface);
  }, []);

  return { settings, update, reset };
}
