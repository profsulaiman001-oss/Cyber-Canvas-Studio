import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, FileUp, Loader2, MousePointer2, Presentation, Search, Send, X } from 'lucide-react';
import ReceiveTab from './ReceiveTab';
import LinkController from './LinkController';
import { HOME_COLORS, linkCard } from './shared';
import LinkSection from './LinkSection';
import { createProject, type Project } from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import { getStoredFonts } from '@/lib/fontStore';
import { getCreatorAuthor } from '@/lib/creatorProfile';
import { prepareSpxDesign } from '@/lib/incomingProject';
import { canReceiveFromPc, openSendToPc } from '@/lib/handoff';
import { buildSpx, readSpx } from '@/utils/spxProject';

const PANELS = [
  ['remote', 'Remote', 'Trackpad, jog dial and quick actions', MousePointer2],
  ['showcase', 'Showcase', 'Slide previews, timer and laser pointer', Presentation],
] as const;
const PILLS = {
  ready: ['Ready on local Wi-Fi', HOME_COLORS.accent],
  paired: ['Paired', '#3ddc84'],
  retry: ['Reconnecting', '#f5b942'],
  unsupported: ['Needs the Android app', HOME_COLORS.muted],
} as const;
/** How many projects the Send card lists before "Show all", so Remote stays in reach. */
const PREVIEW = 3;
/** "1080 × 1920", "1080*1920" and "1080x1920" all match the same project. */
const searchable = (text: string) => text.toLowerCase().replace(/\s*[×*]\s*/g, 'x').replace(/(\d)\s*x\s*(?=\d)/g, '$1x').trim();

let leaveView: (() => void) | null = null;
/** Android back button: returns from Remote or Showcase to the Link hub. */
export function closeLinkView(): boolean {
  if (!leaveView) return false;
  leaveView();
  return true;
}

const primary = 'flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40';
const primaryStyle = { background: HOME_COLORS.accent, color: '#041014', boxShadow: '0 10px 28px -10px rgba(0,245,255,0.65)' };
const muted = { color: HOME_COLORS.muted };

interface Props {
  projects: Project[];
  onOpen: (project: Project, bg: Partial<CanvasBgConfig> | null) => void;
}

interface Picked { bytes: ArrayBuffer; file: string; name: string; width: number; height: number; preview?: string }

export default function TransferTab({ projects, onOpen }: Props) {
  const { state, dispatch } = useEditor();
  const [view, setView] = useState<'hub' | 'remote' | 'showcase'>('hub');
  // Set on first visit and then kept, so the socket survives going back to the hub.
  const [controller, setController] = useState<'remote' | 'showcase' | null>(null);
  const [status, setStatus] = useState<'ready' | 'paired' | 'retry'>('ready');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const hubScroll = useRef(0);

  const needle = searchable(query);
  const matches = needle ? projects.filter((p) => searchable(`${p.name}\n${p.canvasWidth}x${p.canvasHeight}`).includes(needle)) : projects;
  const listed = needle || showAll ? matches : matches.slice(0, PREVIEW);
  // Only a project that is on screen can be sent.
  const project = listed.find((p) => p.id === selected);
  const [pill, dot] = PILLS[canReceiveFromPc() ? status : 'unsupported'];

  const openView = (next: 'remote' | 'showcase') => {
    hubScroll.current = root.current?.closest('main')?.scrollTop ?? 0;
    setController(next);
    setView(next);
  };

  useLayoutEffect(() => {
    const main = root.current?.closest('main');
    if (main) main.scrollTop = view === 'hub' ? hubScroll.current : 0;
  }, [view]);

  useEffect(() => {
    leaveView = view === 'hub' ? null : () => setView('hub');
    return () => { leaveView = null; };
  }, [view]);

  /** Same archive the editor builds, made from the stored record. */
  const send = (p: Project) => openSendToPc(async () => ({
    name: p.name,
    bytes: await buildSpx({
      name: p.name,
      notes: p.notes,
      width: p.canvasWidth,
      height: p.canvasHeight,
      background: resolveCanvasBackground(state.canvasBg, p.canvasJSON),
      canvasData: p.canvasJSON,
      previewDataUrl: p.thumbnail,
      fonts: await getStoredFonts(),
      author: getCreatorAuthor(),
    }),
  }));

  const pick = async (file?: File) => {
    if (!file) return;
    setError('');
    setPicked(null);
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const spx = await readSpx(bytes); // validates; nothing is stored yet
      setPicked({ bytes, file: file.name, name: spx.name, width: spx.width, height: spx.height, preview: spx.previewDataUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That file isn’t a readable .spx project.');
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (!picked || busy) return;
    setBusy(true);
    try {
      const design = await prepareSpxDesign(picked.bytes);
      design.fonts.forEach((name) => dispatch({ type: 'ADD_CUSTOM_FONT', payload: name }));
      const record = await createProject({
        notes: design.notes,
        name: design.name,
        canvasJSON: design.canvasJSON,
        thumbnail: design.thumbnail,
        canvasWidth: design.width,
        canvasHeight: design.height,
      });
      onOpen(record, design.canvasBg);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project couldn’t be opened.');
      setBusy(false);
    }
  };

  const statusPill = (
    <p className="flex h-7 shrink-0 items-center gap-2 rounded-full px-3 text-xs font-medium" role="status" data-testid="link-status"
      style={{ color: HOME_COLORS.text, background: HOME_COLORS.inset, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.18)' }}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: dot, boxShadow: `0 0 8px ${dot}` }} />
      {pill}
    </p>
  );

  return (
    <div ref={root} className="relative mx-auto w-full max-w-md pb-4" data-testid="transfer-hub">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-4 -top-4 h-72"
        style={{ background: 'radial-gradient(60% 55% at 50% 12%, rgba(0,245,255,0.11) 0%, rgba(0,245,255,0) 100%)' }}
      />

      {view !== 'hub' && (
        <header className="sticky -top-4 z-10 -mt-4 mb-4 flex items-center justify-between gap-2 py-3" style={{ background: HOME_COLORS.bg }}>
          <button type="button" onClick={() => setView('hub')} className="-ml-2 flex h-11 items-center gap-1 rounded-full pl-1.5 pr-3 text-sm font-semibold active:bg-white/10" style={{ color: HOME_COLORS.accent }} aria-label="Back to Link" data-testid="link-back">
            <ChevronLeft size={20} aria-hidden="true" /> Link
          </button>
          {statusPill}
        </header>
      )}
      {view !== 'hub' && <h2 className="relative mb-3 text-[22px] font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>{view === 'remote' ? 'Remote' : 'Showcase'}</h2>}

      {controller && <LinkController mode={controller} visible={view !== 'hub'} onStatus={setStatus} />}

      {view === 'hub' && (
        <div className="relative space-y-5">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-xs" style={muted}>Use the same network as your PC</p>
            {statusPill}
          </div>

          <ReceiveTab />

          <LinkSection id="send" icon={Send} title="Send" hint="Share a saved project or open a .spx file">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={muted} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search projects"
                enterKeyHint="search"
                className="h-11 w-full select-text appearance-none rounded-xl pl-9 pr-9 text-base outline-none focus:ring-1 [&::-webkit-search-cancel-button]:hidden"
                style={{ background: HOME_COLORS.inset, border: `1px solid ${HOME_COLORS.borderSoft}`, color: HOME_COLORS.text, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
                data-testid="input-link-search"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md" style={muted} aria-label="Clear search">
                  <X size={15} />
                </button>
              )}
            </div>

            {projects.length === 0 && <p className="py-4 text-center text-sm" style={muted}>No saved projects yet. Create a design to send it.</p>}
            {projects.length > 0 && matches.length === 0 && (
              <p className="py-4 text-center text-sm" style={muted} role="status" data-testid="link-search-empty">
                No projects match “{query.trim()}”. Try a title or a size like 1080x1920.
              </p>
            )}
            {listed.length > 0 && (
              <ul className="space-y-2">
                {listed.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={p.id === selected}
                  onClick={() => setSelected(p.id)}
                  className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left"
                  style={{ background: HOME_COLORS.inset, border: `1px solid ${p.id === selected ? HOME_COLORS.accent : HOME_COLORS.borderSoft}` }}
                >
                  {p.thumbnail
                    ? <img src={p.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-lg object-contain" />
                    : <span className="h-14 w-14 shrink-0 rounded-lg" style={{ background: HOME_COLORS.panelRaised }} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" style={{ color: HOME_COLORS.text }}>{p.name}</span>
                    <span className="block text-xs" style={muted}>{p.canvasWidth} × {p.canvasHeight}</span>
                    <span className="block text-xs" style={muted}>Updated {new Date(p.updatedAt).toLocaleDateString()}</span>
                  </span>
                  {p.id === selected && <Check size={18} style={{ color: HOME_COLORS.accent }} />}
                </button>
              </li>
                ))}
              </ul>
            )}
            {!needle && projects.length > PREVIEW && (
              <button type="button" onClick={() => setShowAll((all) => !all)} className="h-10 w-full rounded-xl text-xs font-semibold active:bg-white/5" style={{ color: HOME_COLORS.accent }}>
                {showAll ? 'Show fewer' : `Show all ${projects.length} projects`}
              </button>
            )}
            {listed.length > 0 && (
              <button type="button" className={primary} style={primaryStyle} disabled={!project || !canReceiveFromPc()} onClick={() => project && send(project)}>
                <Send size={17} /> {!canReceiveFromPc() ? 'Sending needs the Android app' : project ? 'Connect and send' : 'Select a project to send'}
              </button>
            )}

            <input ref={input} type="file" accept=".spx,application/octet-stream,application/zip" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => input.current?.click()} disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-cyan-400/40 text-sm font-semibold disabled:opacity-40" style={{ background: HOME_COLORS.inset, color: HOME_COLORS.text }}>
              {busy ? <Loader2 size={17} className="animate-spin" style={{ color: HOME_COLORS.accent }} /> : <FileUp size={17} style={{ color: HOME_COLORS.accent }} />}
              Import .spx
            </button>
            {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
            {picked && (
              <div className="space-y-3 rounded-2xl p-3" style={{ background: HOME_COLORS.inset, border: `1px solid ${HOME_COLORS.border}` }}>
                {picked.preview && <img src={picked.preview} alt="Project preview" className="mx-auto max-h-48 rounded-lg" />}
                <div>
                  <p className="truncate text-sm font-semibold" style={{ color: HOME_COLORS.text }}>{picked.name}</p>
                  <p className="truncate text-xs" style={muted}>{picked.width} × {picked.height}, {picked.file}</p>
                </div>
                <button type="button" className={primary} style={primaryStyle} disabled={busy} onClick={() => void open()}>Open in editor</button>
              </div>
            )}
          </LinkSection>

          {PANELS.map(([id, title, hint, Icon]) => (
            <button key={id} type="button" onClick={() => openView(id)} className="flex w-full items-center gap-3.5 rounded-3xl p-4 text-left active:scale-[0.99]" style={linkCard} data-testid={`link-open-${id}`}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: 'rgba(0,245,255,0.07)', color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.18)' }}>
                <Icon size={19} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>{title}</span>
                <span className="block text-[11.5px]" style={muted}>{hint}</span>
              </span>
              <ChevronRight size={18} style={muted} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
