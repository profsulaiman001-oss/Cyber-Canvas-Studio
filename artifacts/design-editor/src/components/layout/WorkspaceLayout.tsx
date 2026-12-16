import type { ReactNode } from 'react';

interface WorkspaceLayoutProps {
  /** true on laptop / desktop viewports (see useIsDesktop). */
  isDesktop: boolean;

  /** Mobile: the existing compact top bar. */
  mobileTopBar: ReactNode;
  /** Desktop: File / Edit / Image / ... menu bar. */
  desktopMenuBar: ReactNode;
  /** Desktop: secondary action & context toolbar directly under the menu bar. */
  desktopSecondaryToolbar: ReactNode;

  /** Desktop only: multi-canvas document tab strip under the toolbar. */
  desktopDocumentTabs?: ReactNode;

  /** Desktop: bottom filmstrip of pages (multi-page / carousel projects). */
  desktopPageStrip?: ReactNode;
  /** Mobile: compact floating page pill, positioned over the top of the canvas area. */
  mobilePageBar?: ReactNode;

  /** Desktop: left vertical tool palette. */
  desktopToolPalette: ReactNode;
  /** Desktop: right docked inspector. */
  desktopRightDock: ReactNode;

  /** Mobile: tool tray overlays + bottom toolbar. */
  mobileBottom: ReactNode;
  /**
   * Mobile landscape only: tool column docked on the right edge of the body
   * row, so the canvas gets the wide left / centre area. Never rendered on
   * desktop (the right dock owns that slot there).
   */
  mobileSideDock?: ReactNode;

  /**
   * The Fabric canvas workspace. It is passed in as an element created once by
   * the editor page and always rendered at the same position of the same
   * parent, so switching layouts never unmounts it.
   */
  canvas: ReactNode;
}

/**
 * Responsive workspace switcher.
 *
 * Mobile:   top bar, canvas, bottom toolbar.
 * Desktop:  menu bar, secondary toolbar, then
 *           [tool palette | canvas | docked inspector].
 *
 * Why this is one component with fixed slots instead of two separate
 * <MobileWorkspace>/<DesktopWorkspace> components: React unmounts a subtree
 * when the component type at its position changes. Swapping two different
 * wrappers that each contain the canvas would destroy and recreate the Fabric
 * canvas (losing history and selection) every time the window crosses the
 * breakpoint. Here the canvas lives in a body row that exists in both layouts;
 * only the chrome around it appears or disappears, so the canvas, the undo
 * history and the active selection stay exactly as they are.
 */
export default function WorkspaceLayout({
  isDesktop,
  mobileTopBar,
  desktopMenuBar,
  desktopSecondaryToolbar,
  desktopDocumentTabs,
  desktopPageStrip,
  mobilePageBar,
  desktopToolPalette,
  desktopRightDock,
  mobileBottom,
  mobileSideDock,
  canvas,
}: WorkspaceLayoutProps) {
  return (
    <>
      {isDesktop ? desktopMenuBar : mobileTopBar}
      {isDesktop ? desktopSecondaryToolbar : null}
      {isDesktop ? desktopDocumentTabs ?? null : null}

      <div className="relative flex min-h-0 min-w-0 flex-1" data-testid="workspace-body">
        {isDesktop ? desktopToolPalette : null}
        {canvas}
        {isDesktop ? desktopRightDock : mobileSideDock ?? null}
        {isDesktop ? null : mobilePageBar ?? null}
      </div>
      {isDesktop ? desktopPageStrip ?? null : null}

      {isDesktop ? null : mobileBottom}
    </>
  );
}
