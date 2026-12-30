import { useRef, useState } from 'react';
import { Check, Download, FileUp, FolderInput, Loader2, MousePointer2, Presentation, Send } from 'lucide-react';
import ReceiveTab from './ReceiveTab';
import LinkController from './LinkController';
import { HOME_COLORS, linkCard } from './shared';
import { createProject, type Project } from '@/hooks/useProjects';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';
import { resolveCanvasBackground } from '@/lib/canvasBackground';
import { getStoredFonts } from '@/lib/fontStore';
import { getCreatorAuthor } from '@/lib/creatorProfile';
import { prepareSpxDesign } from '@/lib/incomingProject';
import { canReceiveFromPc, openSendToPc } from '@/lib/handoff';
import { buildSpx, readSpx } from '@/utils/spxProject';

const MODES = [['receive', 'Receive', Download], ['send', 'Send', Send], ['remote', 'Remote', MousePointer2], ['showcase', 'Showcase', Presentation]] as const;
const SEND_VIEWS = [[false, 'Send to PC', 'Share a saved project', Send], [true, 'Import .spx', 'Open a file on this phone', FolderInput]] as const;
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
  const [mode, setMode] = useState<(typeof MODES)[number][0]>('receive');
  const [importing, setImporting] = useState(false);
  const [linked, setLinked] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const project = projects.find((p) => p.id === selected);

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

  return (
    <div className="mx-auto w-full max-w-md space-y-4 pb-4" data-testid="transfer-hub">
      <div className="grid grid-cols-4 border-b border-white/[0.06]" role="tablist" aria-label="Link mode">
        {MODES.map(([id, label, Icon]) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => { setMode(id); if (id === 'remote' || id === 'showcase') setLinked(true); }}
              className={`-mb-px flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 border-b-2 py-2 text-[11px] font-semibold leading-none transition-colors ${active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
              style={active ? { textShadow: '0 0 8px rgba(0,245,255,0.55)' } : undefined}
            >
              <Icon size={17} aria-hidden="true" />
              <span className="max-w-full truncate">{label}</span>
              <span className={`h-1 w-1 rounded-full ${active ? 'bg-primary shadow-[0_0_6px_rgba(0,245,255,0.9)]' : ''}`} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {mode === 'receive' && <ReceiveTab />}

      {linked && <LinkController mode={mode === 'showcase' ? 'showcase' : 'remote'} visible={mode === 'remote' || mode === 'showcase'} />}

      {mode === 'send' && (
        <div className="grid grid-cols-2 gap-2">
          {SEND_VIEWS.map(([value, title, hint, Icon]) => (
            <button
              key={title}
              type="button"
              aria-pressed={importing === value}
              onClick={() => setImporting(value)}
              className="min-w-0 rounded-2xl p-3 text-left"
              style={{ ...linkCard, ...(importing === value && { border: `1px solid ${HOME_COLORS.accent}` }) }}
            >
              <Icon size={16} aria-hidden="true" style={{ color: HOME_COLORS.accent }} />
              <span className="mt-2 block text-sm font-semibold" style={{ color: HOME_COLORS.text }}>{title}</span>
              <span className="block text-[11px]" style={muted}>{hint}</span>
            </button>
          ))}
        </div>
      )}

      {mode === 'send' && !importing && (
        <>
          {projects.length === 0 && <p className="py-8 text-center text-sm" style={muted}>No saved projects yet. Create a design to send it.</p>}
          <ul className="space-y-2">
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={p.id === selected}
                  onClick={() => setSelected(p.id)}
                  className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left"
                  style={{ ...linkCard, border: `1px solid ${p.id === selected ? HOME_COLORS.accent : HOME_COLORS.border}` }}
                >
                  {p.thumbnail
                    ? <img src={p.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-lg object-contain" />
                    : <span className="h-14 w-14 shrink-0 rounded-lg" style={{ background: HOME_COLORS.inset }} />}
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
          <div className="sticky bottom-0">
            <button type="button" className={primary} style={primaryStyle} disabled={!project || !canReceiveFromPc()} onClick={() => project && send(project)}>
              <Send size={17} /> {canReceiveFromPc() ? 'Connect and send' : 'Sending needs the Android app'}
            </button>
          </div>
        </>
      )}

      {mode === 'send' && importing && (
        <>
          <input ref={input} type="file" accept=".spx,application/octet-stream,application/zip" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" onClick={() => input.current?.click()} disabled={busy} className="flex w-full flex-col items-center gap-2 rounded-3xl border border-dashed border-cyan-400/40 px-4 py-8" style={{ background: HOME_COLORS.panel }}>
            {busy ? <Loader2 className="animate-spin" style={{ color: HOME_COLORS.accent }} /> : <FileUp style={{ color: HOME_COLORS.accent }} />}
            <span className="text-sm font-semibold" style={{ color: HOME_COLORS.text }}>Choose a .spx file</span>
          </button>
          {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
          {picked && (
            <div className="space-y-3 rounded-3xl p-4" style={linkCard}>
              {picked.preview && <img src={picked.preview} alt="Project preview" className="mx-auto max-h-48 rounded-lg" />}
              <div>
                <p className="truncate text-sm font-semibold" style={{ color: HOME_COLORS.text }}>{picked.name}</p>
                <p className="truncate text-xs" style={muted}>{picked.width} × {picked.height}, {picked.file}</p>
              </div>
              <button type="button" className={primary} style={primaryStyle} disabled={busy} onClick={() => void open()}>Open in editor</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
