import { useCallback, useRef, useState } from 'react';

/**
 * App-level preferences for Spiexel, persisted in localStorage so they work
 * offline and survive restarts. Everything is validated on read, so a missing,
 * hand-edited or corrupt entry silently falls back to the defaults.
 */
export const APP_SETTINGS_KEY = 'spiexel_app_settings';

export const MIN_CANVAS_PX = 16;
export const MAX_CANVAS_PX = 8000;

export type ExportFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf';
export type ExportScale = '1' | '2' | '3' | '4';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['png', 'jpeg', 'webp', 'svg', 'pdf'];

export interface AppSettings {
  /** Size (px) pre-filled in the Create launchpad and used for new blank designs. */
  defaultWidth: number;
  defaultHeight: number;
  /** Editor grid / snap defaults, applied whenever a new design is opened. */
  gridEnabled: boolean;
  snapToGrid: boolean;
  gridSize: number;
  /** Export dialog defaults. */
  exportFormat: ExportFormat;
  exportQuality: number; // 1–100, JPEG / WEBP (and PDF page image)
  exportScale: ExportScale;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultWidth: 1080,
  defaultHeight: 1080,
  gridEnabled: false,
  snapToGrid: false,
  gridSize: 20,
  exportFormat: 'png',
  exportQuality: 95,
  exportScale: '2',
};

export const GRID_SIZE_OPTIONS = [10, 20, 25, 40, 50] as const;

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
    gridEnabled: bool(raw.gridEnabled, d.gridEnabled),
    snapToGrid: bool(raw.snapToGrid, d.snapToGrid),
    gridSize: Math.min(200, Math.max(2, Math.round(num(raw.gridSize, d.gridSize)))),
    exportFormat: EXPORT_FORMATS.includes(raw.exportFormat as ExportFormat) ? (raw.exportFormat as ExportFormat) : 'png',
    exportQuality: Math.min(100, Math.max(1, Math.round(num(raw.exportQuality, d.exportQuality)))),
    exportScale: raw.exportScale === '1' || raw.exportScale === '3' || raw.exportScale === '4' ? raw.exportScale : '2',
  };
}

export function loadAppSettings(): AppSettings {
  try {
    const stored = localStorage.getItem(APP_SETTINGS_KEY);
    return sanitizeSettings(stored ? JSON.parse(stored) : null);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be full or blocked; the in-memory value still applies this session.
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);
  const latest = useRef(settings);

  const update = useCallback((patch: Partial<AppSettings>) => {
    const next = sanitizeSettings({ ...latest.current, ...patch });
    latest.current = next;
    setSettings(next);
    saveAppSettings(next);
  }, []);

  const reset = useCallback(() => {
    const next = { ...DEFAULT_APP_SETTINGS };
    latest.current = next;
    setSettings(next);
    saveAppSettings(next);
  }, []);

  return { settings, update, reset };
}
