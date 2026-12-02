import * as SheetPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { SheetContent } from '@/components/ui/sheet';
import { useDock } from '@/components/layout/DockContext';
import { cn } from '@/lib/utils';

type ResponsiveDrawerWrapperProps = Omit<
  React.ComponentPropsWithoutRef<typeof SheetContent>,
  'side'
>;

/**
 * Shared layout wrapper for bottom sheets.
 *
 * Mobile keeps the existing full-width bottom-sheet layout. At the sm
 * breakpoint, the drawer becomes a centered floating panel so controls do not
 * stretch across desktop viewports.
 *
 * On the desktop studio layout (DockContext.docked) the very same panel content
 * is rendered inline inside the right dock instead: no overlay, no focus trap,
 * no slide animation, and clicking the canvas does not dismiss it.
 */
export function ResponsiveDrawerWrapper({
  className,
  children,
  showCloseButton = true,
  style,
  ...props
}: ResponsiveDrawerWrapperProps) {
  const { docked, container } = useDock();

  if (docked && container) {
    return (
      <SheetPrimitive.Portal container={container}>
        <SheetPrimitive.Content
          {...props}
          className={cn('dock-sheet-panel relative w-full', className)}
          style={{ ...style, maxHeight: 'none', borderRadius: 0 }}
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {showCloseButton && (
            <SheetPrimitive.Close className="absolute right-3 top-3 z-30 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </SheetPrimitive.Close>
          )}
          {children}
        </SheetPrimitive.Content>
      </SheetPrimitive.Portal>
    );
  }

  return (
    <SheetContent
      side="bottom"
      className={cn(
        'w-full sm:max-w-2xl sm:mx-auto sm:left-0 sm:right-0 sm:bottom-4 sm:rounded-2xl sm:shadow-2xl',
        className,
      )}
      showCloseButton={showCloseButton}
      style={style}
      {...props}
    >
      {children}
    </SheetContent>
  );
}
