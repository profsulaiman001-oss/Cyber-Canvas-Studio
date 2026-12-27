import { useEffect, useRef, useState } from 'react';
import { useEditor } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import { loadProjectById, projectCreatedAt, updateProjectNotes, type Project } from '@/hooks/useProjects';
import { SYSTEM_FONTS } from '@/components/editor/FontPicker';
import { getStoredFonts } from '@/lib/fontStore';
import { collectInsights } from '@/lib/projectInsights';

interface Props {
  getProjectId: () => string | null;
  getCanvasData: () => object;
  onSave: () => Promise<unknown>;
}

const formatDate = (time?: number | null) =>
  time ? new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded';

/** "Project Details" sub-view of the phone drawer. */
export default function MobileProjectDetails({ getProjectId, getCanvasData, onSave }: Props) {
  const { state } = useEditor();
  const { toast } = useToast();
  const [record, setRecord] = useState<Project | null>(null);
  const [ready, setReady] = useState(false);
  const [notes, setNotes] = useState('');
  const [stored, setStored] = useState<string[] | null>(null);
  const [{ fonts, colors }] = useState(() => collectInsights(getCanvasData(), state.canvasBg));
  const pending = useRef<{ id: string; text: string } | null>(null);
  const timer = useRef<number>(undefined);

  const flush = () => {
    window.clearTimeout(timer.current);
    const change = pending.current;
    pending.current = null;
    if (change) {
      updateProjectNotes(change.id, change.text).catch(() => toast({ title: 'Notes not saved', variant: 'destructive' }));
    }
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      // A design that was never saved has no record to hold notes yet.
      if (!getProjectId()) await onSave();
      const id = getProjectId();
      const found = id ? await loadProjectById(id) : null;
      if (!live) return;
      setRecord(found);
      setNotes(found?.notes ?? '');
      setReady(true);
    })().catch(() => live && setReady(true));
    void getStoredFonts().then((list) => live && setStored(list.map((font) => font.name))).catch(() => live && setStored([]));
    window.addEventListener('pagehide', flush);
    return () => {
      live = false;
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const fontStatus = (name: string) => {
    if (stored?.includes(name)) return 'Custom';
    if (!stored || SYSTEM_FONTS.includes(name)) return '';
    const loaded = Array.from(document.fonts).some((face) => face.family.replace(/["']/g, '') === name);
    return loaded || /^(serif|sans-serif|monospace|cursive)$/.test(name) ? '' : 'Missing';
  };

  const copy = (hex: string) => {
    navigator.clipboard.writeText(hex).then(
      () => toast({ title: `Copied ${hex}` }),
      () => toast({ title: 'Copy failed', variant: 'destructive' }),
    );
  };

  const section = 'mt-4 border-t border-white/10 pt-3';
  const title = 'mb-2 text-[11px] font-medium text-muted-foreground';

  return (
    <div data-testid="mobile-project-details">
      <h2 className="text-base font-semibold">Project Details</h2>
      <dl className="mt-2 space-y-1 text-xs">
        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Created</dt><dd>{formatDate(record && projectCreatedAt(record))}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Last modified</dt><dd>{formatDate(record?.updatedAt)}</dd></div>
      </dl>
      {state.isDirty && <p className="mt-1 text-xs text-amber-300">There are unsaved changes.</p>}

      <section className={section}>
        <h3 className={title}>Fonts Used</h3>
        {fonts.length === 0 && <p className="text-xs text-muted-foreground">Add text to see its fonts here.</p>}
        {fonts.map((name) => {
          const status = fontStatus(name);
          return (
            <p key={name} className="flex justify-between gap-2 py-1 text-sm">
              <span className="truncate" style={{ fontFamily: `"${name}"` }}>{name}</span>
              <span className={`text-xs ${status === 'Missing' ? 'text-amber-300' : 'text-muted-foreground'}`}>{status}</span>
            </p>
          );
        })}
      </section>

      <section className={section}>
        <h3 className={title}>Color Palette</h3>
        {colors.length === 0 && <p className="text-xs text-muted-foreground">No colors in this project yet.</p>}
        <div className="grid grid-cols-3 gap-2">
          {colors.map((hex) => (
            <button key={hex} type="button" onClick={() => copy(hex)} aria-label={`Copy ${hex}`} className="rounded-lg active:bg-white/10">
              <span className="block h-10 rounded-lg border border-white/20" style={{ background: hex }} />
              <span className="text-[11px] tabular-nums">{hex}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={section}>
        <h3 className={title}>Notes / Brief</h3>
        <textarea
          value={notes}
          disabled={!ready || !record}
          maxLength={5000}
          rows={5}
          aria-label="Project notes"
          placeholder={ready && !record ? 'Save the project to add notes.' : 'Client, goal, sizes, deadline…'}
          onChange={(e) => {
            setNotes(e.target.value);
            if (!record) return;
            pending.current = { id: record.id, text: e.target.value };
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(flush, 600);
          }}
          onBlur={flush}
          className="w-full rounded-xl border border-white/15 bg-white/5 p-2 text-sm outline-none focus:border-[#00F5FF] disabled:opacity-50"
        />
      </section>
    </div>
  );
}
