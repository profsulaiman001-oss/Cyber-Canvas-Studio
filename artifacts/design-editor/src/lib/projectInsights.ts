import { readStoredPages } from '@/lib/pages';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import type { CanvasBgConfig } from '@/store/editorStore';

/** Fonts and colors used across every page of a design. */
export function collectInsights(canvasData: object, canvasBg: CanvasBgConfig) {
  const fonts = new Set<string>();
  const colors = new Set<string>();
  const context = document.createElement('canvas').getContext('2d');

  const addColor = (value: unknown) => {
    if (!context || typeof value !== 'string' || !value || value === 'transparent') return;
    if (!CSS.supports('color', value)) return;
    context.fillStyle = value;
    const normal = String(context.fillStyle);
    if (normal.startsWith('#')) return void colors.add(normal.toUpperCase());
    const [r, g, b, a = 1] = (normal.match(/[\d.]+/g) ?? []).map(Number);
    if (a > 0 && b !== undefined) {
      colors.add(`#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`.toUpperCase());
    }
  };
  const addBackground = (bg: CanvasBgConfig | null) => {
    if (bg?.type === 'solid') addColor(bg.color);
    if (bg?.type === 'gradient') bg.gradientStops.forEach((stop) => addColor(stop.color));
  };
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const item = node as Record<string, unknown>;
    if (typeof item.fontFamily === 'string' && item.fontFamily) fonts.add(item.fontFamily);
    if (item.strokeWidth !== 0) addColor(item.stroke);
    addColor(item.fill);
    if (Array.isArray(item.colorStops)) item.colorStops.forEach((stop) => addColor(stop?.color));
    Object.entries(item).forEach(([key, child]) => {
      if (key !== 'spxPages' && key !== 'spxAudio') walk(child);
    });
  };

  const stored = readStoredPages(canvasData);
  walk(canvasData);
  addBackground(resolveCanvasBackground(canvasBg, canvasData));
  stored?.pages.forEach((page, index) => {
    if (index === stored.activePageIndex) return;
    walk(page.canvasData);
    addBackground(page.background);
  });
  return { fonts: [...fonts].sort(), colors: [...colors] };
}
