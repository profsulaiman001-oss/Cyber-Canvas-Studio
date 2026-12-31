import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Presentation } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import { toast } from '@/hooks/use-toast';
import { renderPageToDataUrl } from '@/lib/renderProjectImage';
import { onLinkMessage, sendLinkMessage, useSpiexelLink } from '@/lib/spiexelLink';
import { useEditor } from '@/store/editorStore';
import ShowcaseStage, { type Laser, type Stroke } from './ShowcaseStage';

interface Deck { id: number; slides: string[]; thumbs: string[]; notes: string[]; startedAt: number }

const NOTES_KEY = 'spx-presenter-notes';
const loadNotes = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(NOTES_KEY) || '{}') || {}; } catch { return {}; }
};

const setFullscreen = (on: boolean) =>
  void (window as unknown as { spiexelDesktop?: { linkFullscreen?: (v: boolean) => Promise<void> } })
    .spiexelDesktop?.linkFullscreen?.(on);

export default function ShowcaseButton() {
  const api = usePageManagerApi();
  const { state } = useEditor();
  const { connectedDeviceCount } = useSpiexelLink();
  const [open, setOpen] = useState(false);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [view, setView] = useState({ index: 0, zoom: 1, blackout: false });
  const laser = useRef<Laser>({ x: 0, y: 0, active: false });
  // The refs are the live values: phone messages can arrive faster than React renders.
  const deckRef = useRef<Deck | null>(null);
  const viewRef = useRef(view);
  const starting = useRef(false);
  const ink = useRef<Record<number, Stroke[]>>({});
  const [notes, setNotes] = useState(loadNotes);
  const setNote = (id: string, text: string) => {
    const next = { ...notes, [id]: text };
    setNotes(next);
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(next)); } catch { /* storage full: keep in memory */ }
  };

  const pushState = () => {
    const d = deckRef.current;
    const v = viewRef.current;
    void sendLinkMessage('showcase', 'state', {
      isPresenting: !!d,
      deckId: d?.id ?? 0,
      slideIndex: v.index,
      totalSlides: d?.slides.length ?? 0,
      zoom: v.zoom,
      blackout: v.blackout,
      elapsed: d ? Date.now() - d.startedAt : 0,
    });
  };

  const pushThumbs = async () => {
    const d = deckRef.current;
    if (!d) return;
    // Current and next first, so the phone is usable at once.
    const i = viewRef.current.index;
    const order = [...new Set([i, i + 1, ...d.thumbs.keys()])].filter((n) => n < d.thumbs.length);
    for (const index of order) {
      if (deckRef.current !== d) return;
      await sendLinkMessage('showcase', 'thumb', { deckId: d.id, index, src: d.thumbs[index], note: d.notes[index] });
    }
  };

  const update = (patch: Partial<typeof view>) => {
    const d = deckRef.current;
    if (!d) return;
    const next = { ...viewRef.current, ...patch };
    next.index = Math.max(0, Math.min(d.slides.length - 1, next.index));
    next.zoom = Math.max(1, Math.min(4, next.zoom));
    if (next.index !== viewRef.current.index) laser.current.active = false;
    viewRef.current = next;
    setView(next);
    pushState();
  };

  const end = () => {
    if (!deckRef.current) return;
    deckRef.current = null;
    laser.current.active = false;
    setDeck(null);
    setFullscreen(false);
    pushState();
  };

  const start = async () => {
    if (starting.current || deckRef.current) return;
    starting.current = true;
    setBusy(true);
    try {
      const all = await api.getPagesForExport();
      const items = all.filter((p) => !skipped.includes(p.index));
      if (!items.length) throw new Error('Select at least one page.');
      const { width, height } = state.canvasSize || { width: 1080, height: 1080 };
      const fit = Math.min(screen.width / width, screen.height / height) * window.devicePixelRatio;
      const slides: string[] = [];
      const thumbs: string[] = [];
      for (const item of items) {
        slides.push(await renderPageToDataUrl(item.json, width, height, {
          format: 'png', quality: 1, multiplier: Math.min(4, fit),
        }));
        thumbs.push(await renderPageToDataUrl(item.json, width, height, {
          format: 'webp', quality: 0.7, multiplier: Math.min(1, 800 / Math.max(width, height)),
        }));
      }
      const saved = loadNotes();
      const slideNotes = items.map((item) => saved[api.pages[item.index]?.id] ?? '');
      ink.current = {};
      const next = { id: Date.now(), slides, thumbs, notes: slideNotes, startedAt: Date.now() };
      deckRef.current = next;
      viewRef.current = { index: 0, zoom: 1, blackout: false };
      setView(viewRef.current);
      setDeck(next);
      setOpen(false);
      setFullscreen(true);
      pushState();
      void pushThumbs();
    } catch (error) {
      toast({ title: 'Showcase could not start', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    } finally {
      starting.current = false;
      setBusy(false);
    }
  };

  const handle = useRef<(action: string, payload: unknown) => void>(() => {});
  handle.current = (action, payload) => {
    const v = viewRef.current;
    if (action === 'hello') { pushState(); void pushThumbs(); }
    else if (action === 'start') void start();
    else if (action === 'end') end();
    else if (action === 'next') update({ index: v.index + 1 });
    else if (action === 'prev') update({ index: v.index - 1 });
    else if (action === 'zoom-in') update({ zoom: v.zoom + 0.25 });
    else if (action === 'zoom-out') update({ zoom: v.zoom - 0.25 });
    else if (action === 'zoom-reset') update({ zoom: 1 });
    else if (action === 'blackout') update({ blackout: !v.blackout });
    else if (action === 'goto') {
      const index = (payload as { index?: unknown } | undefined)?.index;
      if (Number.isInteger(index)) update({ index: index as number });
    }
    else if (action === 'ink' || action === 'ink-clear') {
      const p = payload as (Partial<Stroke> & { i?: unknown }) | undefined;
      const i = p?.i as number;
      if (!Number.isInteger(i) || i < 0 || i >= (deckRef.current?.slides.length ?? 0)) return;
      if (action === 'ink-clear') { delete ink.current[i]; return; }
      if (!Array.isArray(p?.points) || p.points.length < 4 || p.points.length % 2 || p.points.length > 2000) return;
      const list = (ink.current[i] ??= []);
      if (list.length >= 5000) return;
      list.push({
        color: /^#[0-9a-f]{6}$/i.test(p.color ?? '') ? (p.color as string) : '#00e5ff',
        width: Math.max(0.001, Math.min(0.05, Number(p.width) || 0.006)),
        points: p.points.map((n) => Math.max(0, Math.min(1, Number(n) || 0))),
      });
    }
    else if (action === 'laser') {
      const p = payload as Partial<Laser> | undefined;
      const clamp = (n: unknown) => Math.max(0, Math.min(1, Number(n) || 0));
      laser.current = { x: clamp(p?.x), y: clamp(p?.y), active: p?.active === true };
    }
  };

  useEffect(() => onLinkMessage((m) => {
    if (m.channel === 'showcase') handle.current(m.action, m.payload);
  }), []);

  // A phone that drops mid-drag never sends the release.
  useEffect(() => { if (!connectedDeviceCount) laser.current.active = false; }, [connectedDeviceCount]);

  // Capture phase, so editor shortcuts (Delete, arrows...) never fire behind the stage.
  useEffect(() => {
    if (!deck) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') handle.current('end', null);
      else if (e.key === 'ArrowRight') handle.current('next', null);
      else if (e.key === 'ArrowLeft') handle.current('prev', null);
      else if (e.key.toLowerCase() === 'b' && !e.repeat) handle.current('blackout', null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [deck]);

  return (
    <>
      <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={() => { setSkipped([]); setOpen(true); }} data-testid="button-showcase">
        <Presentation size={14} />
        Showcase
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[360px] gap-3 border-cyan-400/20 bg-[#11141A]/95 backdrop-blur-xl">
          <DialogTitle className="text-base">Spiexel Showcase</DialogTitle>
          <DialogDescription className="text-xs">Choose pages to present. Arrows change slides, B blacks out, Esc exits.</DialogDescription>
          <div className="max-h-[45vh] space-y-1 overflow-y-auto">
            {api.pages.map((page, i) => (
              <div key={page.id} className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-cyan-400/20 p-2 text-sm">
                <input type="checkbox" className="accent-[#00e5ff]" checked={!skipped.includes(i)}
                  onChange={() => setSkipped((s) => (s.includes(i) ? s.filter((n) => n !== i) : [...s, i]))} />
                {page.name}
              </label>
              <textarea rows={1} maxLength={2000} value={notes[page.id] ?? ''} onChange={(e) => setNote(page.id, e.target.value)}
                placeholder="Presenter notes (optional)" aria-label={`Presenter notes for ${page.name}`}
                className="w-full resize-y rounded-lg border border-cyan-400/10 bg-black/30 p-2 text-xs" />
              </div>
            ))}
          </div>
          <Button className="bg-[#00e5ff] text-[#061014] hover:bg-[#00e5ff]/90" disabled={busy || skipped.length >= api.pages.length} onClick={() => void start()}>
            {busy ? 'Preparing…' : 'Start Presentation'}
          </Button>
        </DialogContent>
      </Dialog>
      {deck && createPortal(
        <ShowcaseStage src={deck.slides[view.index]} zoom={view.zoom} blackout={view.blackout} laser={laser} ink={ink} slide={viewRef} />,
        document.body,
      )}
    </>
  );
}
