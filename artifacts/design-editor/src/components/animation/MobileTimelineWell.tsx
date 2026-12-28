import { useEffect, useRef, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useAnimation } from '@/components/animation/AnimationContext';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import { writeLayerAnimation, type LayerAnimation } from '@/lib/animation';

type Animated = { _uid?: string; animation?: LayerAnimation };

const copy = (value: LayerAnimation | undefined): LayerAnimation =>
  value ? (JSON.parse(JSON.stringify(value)) as LayerAnimation) : {};

/**
 * Mobile only: the docked "hole" below the canvas that holds the Animation Studio.
 * It sits in normal flow, so the canvas area shrinks and refits instead of being covered.
 * ✓ keeps the edits; ✕ puts layer animations and page duration back to how they were on open.
 */
export default function MobileTimelineWell({
  controller, collapsed, onClose, footer, children,
}: {
  controller: CanvasController;
  collapsed: boolean;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const animation = useAnimation();
  const pages = usePageManagerApi();
  const pageId = pages.pages[pages.activePageIndex]?.id;
  const opened = useRef<{ pageId: typeof pageId; duration: number; layers: Map<string, LayerAnimation> } | null>(null);

  useEffect(() => {
    if (opened.current) return;
    const layers = new Map<string, LayerAnimation>();
    for (const obj of (controller.getCanvas()?.getObjects() ?? []) as unknown as Animated[]) {
      if (obj._uid) layers.set(obj._uid, copy(obj.animation));
    }
    opened.current = { pageId, duration: animation.pageDuration, layers };
  }, [controller, animation.pageDuration, pageId]);

  const finish = () => {
    animation.stop();
    animation.stopPresetPreview();
    onClose();
  };

  const cancel = () => {
    const before = opened.current;
    const canvas = controller.getCanvas();
    animation.stop();
    animation.stopPresetPreview();
    if (before && canvas && before.pageId === pageId) {
      let changed = false;
      for (const obj of canvas.getObjects() as unknown as (Animated & object)[]) {
        const saved = obj._uid ? before.layers.get(obj._uid) : undefined;
        if (!saved || JSON.stringify(saved) === JSON.stringify(copy(obj.animation))) continue;
        writeLayerAnimation(obj, saved);
        changed = true;
      }
      if (animation.pageDuration !== before.duration) animation.setPageDuration(before.duration);
      if (changed) {
        animation.markOwnCommit();
        canvas.requestRenderAll();
        controller.commitChange();
        animation.suspendPreview();
      }
    }
    onClose();
  };

  const railButton = 'flex h-9 w-9 items-center justify-center rounded-lg border transition-colors';

  return (
    <div
      className={`flex w-full min-h-0 overflow-hidden ${collapsed ? '' : 'h-[min(42dvh,380px)] landscape:h-[48dvh]'}`}
      style={{ background: '#11141A', borderTop: '1px solid rgba(0,245,255,0.25)' }}
      data-testid="mobile-timeline-well"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!collapsed && (
          <div
            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
            style={{ overscrollBehavior: 'contain', touchAction: 'pan-y' }}
            data-testid="mobile-timeline-well-scroller"
          >
            {children}
          </div>
        )}
        <div className="shrink-0">{footer}</div>
      </div>
      <div className="flex w-11 shrink-0 flex-col items-center justify-center gap-2 border-l border-white/10 py-1">
        <button type="button" onClick={finish} aria-label="Confirm animation changes" data-testid="animation-well-confirm"
          className={`${railButton} border-[#00F5FF]/50 bg-[#00F5FF]/10 text-[#00F5FF]`}>
          <Check size={17} />
        </button>
        <button type="button" onClick={cancel} aria-label="Cancel animation changes" data-testid="animation-well-cancel"
          className={`${railButton} border-white/10 bg-white/[0.04] text-slate-300`}>
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
