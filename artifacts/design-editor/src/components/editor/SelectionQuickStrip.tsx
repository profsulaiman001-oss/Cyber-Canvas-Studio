import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { BoxSelect, MousePointer2 } from 'lucide-react';
import { useEditor, type SelectionMode } from '@/store/editorStore';

interface SelectionQuickStripProps {
  /** The Select tool button the popover is attached to (toolbar or palette). */
  anchorEl: HTMLElement | null;
  /**
   * `top` floats above a bottom toolbar button; `right` sits beside a left
   * palette button; `left` opens toward the canvas from the mobile landscape
   * side tool column.
   */
  placement?: 'top' | 'right' | 'left';
}

const ACCENT = '#00f2fe';
const STRIP_WIDTH = 276;
const STRIP_HEIGHT = 46;
const EDGE_GAP = 8;
const ANCHOR_GAP = 10;

const OPTIONS: { mode: SelectionMode; label: string; icon: typeof MousePointer2 }[] = [
  { mode: 'single', label: 'Single Selection', icon: MousePointer2 },
  { mode: 'multi', label: 'Multi Selection', icon: BoxSelect },
];

interface StripPosition {
  left: number;
  top?: number;
  bottom?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Compact dark-glass capsule for switching the Select tool between
 * Single Selection and Multi Selection.
 *
 * It is state-driven (`selectionStripOpen` in the editor store) and rendered
 * through a portal so the same component works above the mobile bottom toolbar
 * and beside the desktop tool palette without being clipped by their scroll
 * containers. Dismissal listens in the capture phase and never stops
 * propagation, so the tap that closes it still reaches the canvas.
 */
export default function SelectionQuickStrip({ anchorEl, placement = 'top' }: SelectionQuickStripProps) {
  const { state, dispatch } = useEditor();
  const open = state.selectionStripOpen && anchorEl !== null;
  const stripRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<StripPosition | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchorEl) {
      setPosition(null);
      return;
    }
    const place = () => {
      const rect = anchorEl.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      if (placement === 'right') {
        setPosition({
          left: rect.right + ANCHOR_GAP,
          top: clamp(rect.top + rect.height / 2 - STRIP_HEIGHT / 2, EDGE_GAP, viewportHeight - STRIP_HEIGHT - EDGE_GAP),
        });
      } else if (placement === 'left') {
        setPosition({
          left: clamp(rect.left - ANCHOR_GAP - STRIP_WIDTH, EDGE_GAP, viewportWidth - STRIP_WIDTH - EDGE_GAP),
          top: clamp(rect.top + rect.height / 2 - STRIP_HEIGHT / 2, EDGE_GAP, viewportHeight - STRIP_HEIGHT - EDGE_GAP),
        });
      } else {
        setPosition({
          left: clamp(rect.left + rect.width / 2 - STRIP_WIDTH / 2, EDGE_GAP, viewportWidth - STRIP_WIDTH - EDGE_GAP),
          bottom: viewportHeight - rect.top + ANCHOR_GAP,
        });
      }
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('orientationchange', place);
    };
  }, [open, anchorEl, placement]);

  useEffect(() => {
    if (!open) return;
    const close = () => dispatch({ type: 'SET_SELECTION_STRIP', payload: false });

    // Capture phase + no stopPropagation: the press that dismisses the strip is
    // still delivered to the canvas, so gestures are never swallowed.
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (stripRef.current?.contains(target) || anchorEl?.contains(target)) return;
      close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    // If something that contains the anchor scrolls (e.g. the toolbar row) the
    // popover would drift away from its button, so close it instead.
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && anchorEl && event.target.contains(anchorEl)) close();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, anchorEl, dispatch]);

  if (!open || !position) return null;

  const choose = (mode: SelectionMode) => {
    dispatch({ type: 'SET_SELECTION_MODE', payload: mode });
    dispatch({ type: 'SET_SELECTION_STRIP', payload: false });
  };

  return createPortal(
    <motion.div
      ref={stripRef}
      role="radiogroup"
      aria-label="Selection mode"
      data-testid="selection-quick-strip"
      initial={{ opacity: 0, scale: 0.96, y: placement === 'top' ? 6 : 0, x: placement === 'right' ? -6 : placement === 'left' ? 6 : 0 }}
      animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="fixed z-[10000] flex items-center gap-1 rounded-2xl border p-1 select-none"
      style={{
        left: position.left,
        top: position.top,
        bottom: position.bottom,
        width: STRIP_WIDTH,
        height: STRIP_HEIGHT,
        background: 'rgba(13,17,23,0.92)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        borderColor: 'rgba(0,242,254,0.3)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.6), 0 0 18px rgba(0,242,254,0.1)',
        touchAction: 'manipulation',
      }}
    >
      {OPTIONS.map(({ mode, label, icon: Icon }) => {
        const selected = state.selectionMode === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={`selection-mode-${mode}`}
            onClick={() => choose(mode)}
            className="relative flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-[11px] font-medium whitespace-nowrap transition-colors"
            style={{
              color: selected ? ACCENT : '#9ca3af',
              background: selected ? 'rgba(0,242,254,0.14)' : 'transparent',
              boxShadow: selected ? 'inset 0 0 0 1px rgba(0,242,254,0.4)' : undefined,
              filter: selected ? 'drop-shadow(0 0 5px rgba(0,242,254,0.35))' : undefined,
            }}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
            {selected && (
              <span
                className="absolute bottom-[3px] left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
                style={{ background: ACCENT, boxShadow: `0 0 4px ${ACCENT}` }}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </motion.div>,
    document.body,
  );
}
