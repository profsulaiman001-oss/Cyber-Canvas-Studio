import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { labelHistory } from '@/lib/historyLabels';

/** Most entries listed at once; older ones are reachable after jumping back. */
const LIMIT = 60;

export default function HistoryDropdown({ controller }: { controller: CanvasController }) {
  const { state } = useEditor();
  const [open, setOpen] = useState(false);
  const { getHistoryTimeline, jumpToHistory, historyVersion } = controller;

  const view = useMemo(() => {
    if (!open) return null;
    const { snapshots, current } = getHistoryTimeline();
    const start = Math.max(0, Math.min(current - LIMIT / 2, snapshots.length - LIMIT));
    return { current, start, labels: labelHistory(snapshots, start, start + LIMIT) };
  }, [open, historyVersion, getHistoryTimeline]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-ml-0.5 h-8 w-4"
          disabled={!state.canUndo && !state.canRedo}
          aria-label="Undo history"
          title="Undo history"
          data-testid="button-history-menu"
        >
          <ChevronDown size={11} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-56 border-[#00F5FF]/25 bg-[#11141A]/95 p-1 backdrop-blur"
        // Escape closes only this list; it must not also clear the selection.
        onEscapeKeyDown={(event) => event.stopPropagation()}
        data-testid="history-dropdown"
      >
        <p className="px-2 py-1.5 text-[11px] font-semibold text-[#00F5FF]">History</p>
        <div className="max-h-72 overflow-y-auto">
          {view?.labels.map((label, offset) => {
            const index = view.start + offset;
            const active = index === view.current;
            return (
              <button
                key={index}
                type="button"
                ref={active ? (node) => node?.scrollIntoView({ block: 'nearest' }) : undefined}
                aria-current={active ? 'step' : undefined}
                onClick={() => void jumpToHistory(index)}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs ${
                  active
                    ? 'bg-[#00F5FF]/15 font-semibold text-[#00F5FF]'
                    : index > view.current
                      ? 'text-slate-500 hover:bg-[#161B22] hover:text-slate-200'
                      : 'text-slate-200 hover:bg-[#161B22]'
                }`}
              >
                <span className="w-6 text-right tabular-nums opacity-60">{index + 1}</span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
