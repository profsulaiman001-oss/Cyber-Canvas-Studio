import type { AppSurface } from '@/lib/appSettings';

/**
 * Studio surfaces. The palettes themselves live in index.css as CSS variables
 * keyed on `html[data-surface]`; this table only describes them for the picker
 * (swatch colours) and keeps the browser / PWA `theme-color` in sync.
 */
export interface SurfaceInfo {
  id: AppSurface;
  label: string;
  hint: string;
  bg: string;
  panel: string;
  raised: string;
}

export const SURFACES: readonly SurfaceInfo[] = [
  { id: 'obsidian', label: 'Obsidian', hint: 'Deep graphite — the signature Spiexel look', bg: '#090c11', panel: '#0e1218', raised: '#141a23' },
  { id: 'oled', label: 'OLED Black', hint: 'True black that switches OLED pixels off', bg: '#000000', panel: '#07090c', raised: '#0d1015' },
  { id: 'slate', label: 'Slate', hint: 'Softer blue-grey with a little more lift', bg: '#121821', panel: '#19212d', raised: '#212b3a' },
];

export function applySurface(surface: AppSurface): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.surface = surface;
  const info = SURFACES.find((s) => s.id === surface) ?? SURFACES[0];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', info.bg);
}
