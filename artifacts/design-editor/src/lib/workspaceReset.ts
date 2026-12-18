/**
 * Desktop "Reset Workspace" support.
 *
 * Restores only the desktop chrome (right dock width + visibility, tool rail
 * collapsed state, page strip visibility). It never touches projects, pages,
 * layers, canvas state or any saved `.spx` data.
 *
 * Each layout component keeps owning its own state; it just listens for the
 * event below and falls back to its default. The persisted keys are cleared
 * here so the next launch also starts from the defaults.
 */

export const WORKSPACE_RESET_EVENT = 'spiexel:workspace-reset';

/** localStorage keys owned by the desktop layout chrome (and nothing else). */
const LAYOUT_STORAGE_KEYS = ['spiexel:desktop-dock-width', 'spx_tool_rail_collapsed'];

export function resetWorkspaceLayout(): void {
  for (const key of LAYOUT_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable: the in-memory reset below still applies */
    }
  }
  window.dispatchEvent(new CustomEvent(WORKSPACE_RESET_EVENT));
}
