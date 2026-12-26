import { useState } from 'react';
import { Copy, Download, FileDown, LogOut, Ruler, Save, Send } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import MobilePageSheet, { MobilePagesCard } from '@/components/pages/MobilePageBar';

interface Props {
  onSave: () => Promise<unknown>;
  onDuplicate: () => Promise<void>;
  onExportSpx: () => void;
  onSendToPc?: () => void;
  onExit?: () => void;
}

/** Phone ☰ drawer: actions for the open design only. */
export default function MobileEditorDrawer({ onSave, onDuplicate, onExportSpx, onSendToPc, onExit }: Props) {
  const { state, dispatch } = useEditor();
  const [busy, setBusy] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const close = () => dispatch({ type: 'CLOSE_PANEL' });
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  };
  const groups = [
    [
      { label: 'Save', icon: Save, onClick: () => void run(onSave) },
      { label: onSendToPc ? 'Send to PC' : 'Send to PC (Android app)', icon: Send, onClick: onSendToPc && (() => { close(); onSendToPc(); }) },
    ],
    [
      { label: 'Export', icon: Download, onClick: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'export' }) },
      { label: 'Export Project (.spx)', icon: FileDown, onClick: () => { close(); onExportSpx(); } },
    ],
    [
      { label: 'Duplicate', icon: Copy, onClick: () => void run(onDuplicate) },
      { label: 'Canvas Properties', icon: Ruler, onClick: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasSize' }) },
    ],
    [{ label: 'Exit to Projects', icon: LogOut, onClick: onExit }],
  ];

  return (
    <>
    <Sheet open={state.activePanel === 'project'} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        className="flex w-72 flex-col overflow-y-auto border-cyan-400/15 bg-[#0d1017]/95 p-3 backdrop-blur-xl"
        style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 16px)' }}
        data-testid="mobile-editor-drawer"
      >
        <div className="rounded-2xl border border-cyan-400/25 bg-cyan-400/5 p-3 pr-9">
          <SheetTitle className="truncate text-base">{state.projectName}</SheetTitle>
          <p className="text-xs tabular-nums text-muted-foreground">{state.canvasSize.width} × {state.canvasSize.height} px</p>
          <p className={`mt-1 text-xs ${state.isDirty ? 'text-amber-300' : 'text-[#00F5FF]'}`} role="status">
            {state.isDirty ? 'Unsaved changes' : 'Saved'}
          </p>
        </div>
        <MobilePagesCard onOpenPages={() => { close(); setPagesOpen(true); }} />
        {groups.map((items, index) => (
          <div key={index} className="border-b border-white/10 py-1.5 last:border-0">
            {items.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                disabled={busy || !onClick}
                className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium active:bg-white/10 disabled:opacity-40"
              >
                <Icon size={18} strokeWidth={1.75} className="text-[#00F5FF]" /> {label}
              </button>
            ))}
          </div>
        ))}
      </SheetContent>
    </Sheet>
    {/* Outside the drawer so it can cover the whole screen once the drawer closes. */}
    {pagesOpen && <MobilePageSheet onClose={() => setPagesOpen(false)} />}
    </>
  );
}
