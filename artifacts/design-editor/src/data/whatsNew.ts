/** Newly added features only (no bug-fix logs). Edit this list for each release. */
export interface WhatsNewItem {
  title: string;
  description: string;
}

export const WHATS_NEW: WhatsNewItem[] = [
  {
    title: 'Quick Guides',
    description: 'A searchable, fully offline guide to every Spiexel tool, found under Help → Quick Guides.',
  },
  {
    title: 'Reset Workspace',
    description: 'Restore the default panel width and visibility from the Help menu without touching your projects.',
  },
  {
    title: 'Desktop studio layout',
    description: 'A full menu bar, docked inspector with a resizable width, collapsible tool rail and document tabs.',
  },
  {
    title: 'Multi-page projects & carousels',
    description: 'Build several pages in one project with a page filmstrip, then export them as a ZIP or a multi-page PDF.',
  },
  {
    title: '.spx project files',
    description: 'Import and export whole projects as a single .spx archive to back up or move your work.',
  },
  {
    title: 'Vector Node Editor',
    description: 'Edit vector points, curves and handles, with Fill and Stroke one tap away.',
  },
  {
    title: 'Install and run offline',
    description: 'Use Spiexel as an installable app on Android, Windows desktop and as a PWA, with no connection needed.',
  },
];
