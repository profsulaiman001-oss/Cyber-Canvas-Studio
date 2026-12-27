import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download, FileDown, Info, Pencil, X, LogOut, Ruler, Save, Send } from 'lucide-react';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import MobilePageSheet, { MobilePagesCard } from '@/components/pages/MobilePageBar';

import ProjectDetails from '@/components/editor/MobileProjectDetails';
import { renameProjectById } from '@/hooks/useProjects';

interface Props {
  getProjectId: () => string | null;
  getCanvasData: () => object;
  onSave: () => Promise<unknown>;
  onDuplicate: () => Promise<void>;
  onExportSpx: () => void;
  onSendToPc?: () => void;
  onExit?: () => void;
}

/** Phone ☰ drawer: actions for the open design only. */
export default function MobileEditorDrawer({ getProjectId, getCanvasData, onSave, onDuplicate, onExportSpx, onSendToPc, onExit }: Props) {
  const { state, dispatch } = useEditor();
  const [busy, setBusy] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const rename = () => {
    const name = draft?.trim();
    setDraft(null);
    if (!name || name === state.projectName) return;
    dispatch({ type: 'SET_PROJECT_NAME', payload: name });
    const id = getProjectId();
    if (id) void renameProjectById(id, name);
    else dispatch({ type: 'SET_DIRTY', payload: true });
  };
  if (state.activePanel !== 'project' && (details || draft !== null)) {
    setDetails(false);
    setDraft(null);
  }
  const close = () => dispatch({ type: 'CLOSE_PANEL' });
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  };
  const groups = [
    { title: 'Project', items: [
      { label: 'Save', icon: Save, onClick: () => void run(onSave) },
      { label: 'Project Details', icon: Info, onClick: () => setDetails(true) },
      { label: 'Duplicate Project', icon: Copy, onClick: () => void run(onDuplicate) },
    ] },
    { title: 'Export & Transfer', items: [
      { label: 'Export', icon: Download, onClick: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'export' }) },
      { label: 'Export Project', icon: FileDown, onClick: () => { close(); onExportSpx(); } },
      { label: onSendToPc ? 'Send to PC' : 'Send to PC (Android app)', icon: Send, onClick: onSendToPc && (() => { close(); onSendToPc(); }) },
    ] },
    { title: 'Canvas', items: [
      { label: 'Canvas Properties', icon: Ruler, onClick: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasSize' }) },
    ] },
    { title: null, items: [{ label: 'Exit to Projects', icon: LogOut, onClick: onExit }] },
  ];
  const heading = 'px-1 text-[11px] font-medium text-muted-foreground';
  const iconButton = 'grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-300 active:bg-white/10';

  return (
    <>
    <Sheet open={state.activePanel === 'project'} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        showCloseButton={false}
        className="flex w-72 flex-col gap-0 border-white/10 bg-[#0d1017]/90 p-0 backdrop-blur-xl"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        data-testid="mobile-editor-drawer"
      >
        <div className="flex h-12 shrink-0 items-center border-b border-white/10 px-2">
          {details ? (
            <button type="button" className="flex h-11 items-center gap-1 rounded-xl pr-3 text-sm active:bg-white/10" onClick={() => setDetails(false)}>
              <ChevronLeft size={18} /> Back
            </button>
          ) : <span className={`${heading} pl-2`}>Project</span>}
          <SheetClose className={`${iconButton} ml-auto`} aria-label="Close"><X size={18} /></SheetClose>
        </div>
        <SheetTitle className="sr-only">{details ? 'Project details' : 'Project menu'}</SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {details ? (
            <ProjectDetails getProjectId={getProjectId} getCanvasData={getCanvasData} onSave={onSave} />
          ) : (
            <>
              <div className="rounded-2xl border border-cyan-400/25 bg-cyan-400/5 p-3">
                <div className="flex items-center gap-1">
                  {draft === null ? (
                    <>
                      <p className="min-w-0 flex-1 truncate text-base font-semibold">{state.projectName}</p>
                      <button type="button" className={iconButton} aria-label="Rename Project" onClick={() => setDraft(state.projectName)}>
                        <Pencil size={16} />
                      </button>
                    </>
                  ) : (
                    <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); rename(); }}>
                      <input
                        autoFocus
                        value={draft}
                        maxLength={120}
                        onChange={(e) => setDraft(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        aria-label="Project name"
                        className="h-11 min-w-0 flex-1 border-b border-[#00F5FF] bg-transparent text-base outline-none"
                      />
                      <button type="submit" className={iconButton} aria-label="Save name"><Check size={18} /></button>
                    </form>
                  )}
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">{state.canvasSize.width} × {state.canvasSize.height} px</p>
                <p className={`mt-1 text-xs ${state.isDirty ? 'text-amber-300' : 'text-[#00F5FF]'}`} role="status">
                  {state.isDirty ? 'Unsaved changes' : 'Saved'}
                </p>
              </div>
              <MobilePagesCard onOpenPages={() => { close(); setPagesOpen(true); }} />
              {groups.map(({ title, items }) => (
                <div key={title ?? 'exit'} className="mt-3 border-t border-white/10 pt-3">
                  {title && <p className={heading}>{title}</p>}
                  {items.map(({ label, icon: Icon, onClick }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={onClick}
                      disabled={busy || !onClick}
                      className="flex h-12 w-full items-center gap-3 rounded-xl px-2 text-sm font-medium active:bg-white/10 disabled:opacity-40"
                    >
                      <Icon size={18} strokeWidth={1.75} className="text-[#00F5FF]" /> {label}
                      {label === 'Project Details' && <ChevronRight size={16} className="ml-auto text-muted-foreground" />}
                    </button>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
    {/* Outside the drawer so it can cover the whole screen once the drawer closes. */}
    {pagesOpen && <MobilePageSheet onClose={() => setPagesOpen(false)} />}
    </>
  );
}
