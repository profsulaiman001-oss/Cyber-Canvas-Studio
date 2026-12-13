/**
 * Lightweight, local-only usage counters shown on the Settings stats card.
 * Nothing here ever leaves the device.
 */
const ACTIVITY_KEY = 'spiexel_activity';

export interface ActivityStats {
  exports: number;
  /** Epoch ms of the most recent export, or 0. */
  lastExportAt: number;
}

export function loadActivity(): ActivityStats {
  try {
    const raw = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || 'null') as Record<string, unknown> | null;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    return { exports: num(raw?.exports), lastExportAt: num(raw?.lastExportAt) };
  } catch {
    return { exports: 0, lastExportAt: 0 };
  }
}

/** Call once per successful export (image, PDF, ZIP, SVG, `.spx` or backup). Never throws. */
export function recordExport(): void {
  try {
    const current = loadActivity();
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify({ exports: current.exports + 1, lastExportAt: Date.now() }));
  } catch {
    // Counters are cosmetic; a blocked write must never break an export.
  }
}
