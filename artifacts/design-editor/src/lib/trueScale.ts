/**
 * True Scale (1:1): view-only calibration state. Nothing here touches project
 * pixels, layers, .spx serialization or export.
 */
import { useSyncExternalStore } from 'react';
import { MIN_ZOOM, MAX_ZOOM } from '@/lib/panGeometry';

const KEY = 'spiexel.trueScale.calibration.v1';
export const MIN_PPMM = 2;
export const MAX_PPMM = 12;

export const PRESETS = [
  { id: 'card', label: 'Business card 85×55 mm', w: 85, h: 55 },
  { id: 'a5', label: 'A5', w: 148, h: 210 },
  { id: 'a4', label: 'A4', w: 210, h: 297 },
  { id: 'sq', label: 'Square 100×100 mm', w: 100, h: 100 },
] as const;
export type PresetId = (typeof PRESETS)[number]['id'];

/** Rotation-independent display profile. */
function profile(): string {
  const a = window.screen.width, b = window.screen.height;
  return `${Math.min(a, b)}x${Math.max(a, b)}@${(window.devicePixelRatio || 1).toFixed(2)}`;
}

/** CSS px already folds in devicePixelRatio, so only the device class differs. */
function estimate(): number {
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (!touch) return 96 / 25.4;
  return (Math.min(window.screen.width, window.screen.height) < 600 ? 160 : 132) / 25.4;
}

function readAll(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

interface Snapshot {
  pxPerMm: number;
  calibrated: boolean;
  lock: { zoom: number; key: string } | null;
  overlay: PresetId | null;
}

/** Survives a blocked/full localStorage for the rest of the session. */
const memory: Record<string, number> = {};

function calibration() {
  const p = profile();
  const v = memory[p] ?? readAll()[p];
  const ok = typeof v === 'number' && v >= MIN_PPMM && v <= MAX_PPMM;
  return { pxPerMm: ok ? v : estimate(), calibrated: ok };
}

let snap: Snapshot | null = null;
const listeners = new Set<() => void>();
const get = () => (snap ??= { ...calibration(), lock: null, overlay: null });
function set(patch: Partial<Snapshot>) {
  snap = { ...get(), ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  const refresh = () => {
    const c = calibration();
    if (c.pxPerMm !== get().pxPerMm || c.calibrated !== get().calibrated) set(c);
  };
  window.addEventListener('resize', refresh);
  refresh();
  return () => {
    listeners.delete(l);
    window.removeEventListener('resize', refresh);
  };
}

export const useTrueScale = () => useSyncExternalStore(subscribe, get, get);
export const setLock = (lock: Snapshot['lock']) => set({ lock });
export const setOverlay = (overlay: PresetId | null) => set({ overlay });

export function saveCalibration(pxPerMm: number) {
  memory[profile()] = pxPerMm;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [profile()]: pxPerMm }));
  } catch {
    /* kept in memory only */
  }
  set({ pxPerMm, calibrated: true });
}

/** Zoom (CSS px per design px) at which the artboard prints-size matches the screen. */
export function trueScaleTarget(dpi: number, pxPerMm: number) {
  const raw = (25.4 / dpi) * pxPerMm;
  const zoom = Math.min(Math.max(raw, MIN_ZOOM), MAX_ZOOM);
  return { zoom, clamped: Math.abs(raw - zoom) > 1e-6, key: `${dpi}:${pxPerMm}` };
}
