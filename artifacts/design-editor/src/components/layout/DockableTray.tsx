import { forwardRef, type HTMLAttributes } from 'react';
import { useDock } from '@/components/layout/DockContext';
import { cn } from '@/lib/utils';

/**
 * Shared mobile geometry for the single-row tool bars (Nudge, Color Eraser,
 * Brush, Radius, Perspective), so their outer edges line up.
 */
export const MINI_TRAY_FLOATING =
  'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2';

interface DockableTrayProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * Mobile / non-docked positioning classes (the floating tray above the bottom
   * toolbar). Only applied when the tray is NOT inside the desktop right dock.
   */
  floatingClassName: string;
}

/**
 * Root wrapper shared by the tool trays (3D, Shadow, Adjust, Transform,
 * Typography, ...).
 *
 * - Mobile (not docked): renders the original floating classes, unchanged.
 * - Desktop (docked): renders a plain in-flow block that fills the dock body.
 *   No `absolute`, `left-1/2`, `-translate-x-1/2`, `z-[9999]` or viewport-based
 *   width is ever emitted, so the tray can never be shifted, detached or wider
 *   than the dock, regardless of which CSS overrides happen to match.
 *
 * `dock-reset` stays on both variants so the existing nested dock rules in
 * index.css (capsule wrapping, studio drawers, ...) keep applying.
 */
const DockableTray = forwardRef<HTMLDivElement, DockableTrayProps>(function DockableTray(
  { floatingClassName, className, children, ...props },
  ref,
) {
  const { docked } = useDock();
  return (
    <div
      ref={ref}
      {...props}
      className={cn(
        'dock-reset',
        docked ? 'dock-tray relative block w-full min-w-0 max-w-full' : floatingClassName,
        className,
      )}
      data-docked={docked ? 'true' : undefined}
    >
      {children}
    </div>
  );
});

export default DockableTray;
