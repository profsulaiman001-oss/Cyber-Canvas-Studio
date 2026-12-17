import { useEffect, useRef, type PointerEvent } from 'react';

const MIN = 260;
const MAX = 440;
const KEY = 'spiexel:desktop-dock-width';

const clamp = (value: number) => Math.round(Math.min(MAX, Math.max(MIN, value)));
const defaultWidth = () => (window.innerWidth >= 1280 ? 360 : 320);

export function loadDockWidth(): number {
  try {
    const saved = Number(localStorage.getItem(KEY));
    if (saved) return clamp(saved);
  } catch { /* storage unavailable */ }
  return defaultWidth();
}

function saveDockWidth(width: number) {
  try { localStorage.setItem(KEY, String(width)); } catch { /* storage unavailable */ }
}

/** Drag handle on the dock's inner edge. Double-click resets the width. */
export default function DockResizeHandle({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const drag = useRef<{ x: number; width: number; last: number } | null>(null);

  const finish = () => {
    if (!drag.current) return;
    saveDockWidth(drag.current.last);
    drag.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };
  // Restore the body styles if the dock unmounts in the middle of a drag.
  useEffect(() => finish, []);

  const commit = (next: number) => { onResize(next); saveDockWidth(next); };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panels"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-testid="dock-resize-handle"
      className="group absolute inset-y-0 -left-1 z-30 w-2 cursor-col-resize touch-none outline-none"
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width, last: width };
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        drag.current.last = clamp(drag.current.width + drag.current.x - event.clientX);
        onResize(drag.current.last);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => commit(clamp(defaultWidth()))}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation(); // keep arrows from nudging the selected layer
        commit(clamp(width + (event.key === 'ArrowLeft' ? 10 : -10)));
      }}
    >
      <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-[#00F5FF]/60 group-focus-visible:bg-[#00F5FF] group-active:bg-[#00F5FF]" />
    </div>
  );
}
