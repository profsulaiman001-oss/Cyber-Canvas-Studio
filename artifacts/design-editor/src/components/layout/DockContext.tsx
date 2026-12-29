import { createContext, useContext } from 'react';

/**
 * Tells the existing sheet-style panels (Layers, Style, Colors, Text, ...)
 * whether they should render as a docked, non-modal panel inside the desktop
 * right dock instead of a modal bottom sheet.
 *
 * Outside a <DockContext.Provider> (or with docked=false) every panel keeps
 * its original mobile bottom-sheet behaviour.
 */
export interface DockContextValue {
  docked: boolean;
  /** DOM node the docked panels are portalled into. */
  container: HTMLElement | null;
}

export const DockContext = createContext<DockContextValue>({
  docked: false,
  container: null,
});

export function useDock(): DockContextValue {
  return useContext(DockContext);
}

/** Panels that can live in the desktop dock. Everything else stays a dialog. */
export const DOCKABLE_PANELS = [
  'layers',
  'properties',
  'colorStudio',
  'text',
  'vectors',
  'shapeModifiers',
  'alignment',
  'canvasBg',
  'add',
  'qrCode',
  'grid',
] as const;

export type DockablePanel = (typeof DOCKABLE_PANELS)[number];

export function isDockablePanel(panel: string | null): panel is DockablePanel {
  return panel !== null && (DOCKABLE_PANELS as readonly string[]).includes(panel);
}
