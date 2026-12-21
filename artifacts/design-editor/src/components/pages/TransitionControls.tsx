import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Play, Plus, Repeat, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useEditor } from '@/store/editorStore';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';
import { createDeck } from '@/lib/deckRender';
import { TRANSITION_TYPES, normalizeTransition, type TransitionType } from '@/lib/transitions';

const PANEL = { background: 'rgba(13,17,23,0.96)', border: '1px solid rgba(0,245,255,0.2)', color: '#e2e8f0' };
const BTN = 'flex h-6 items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 text-[11px] text-slate-300 hover:bg-white/[0.08]';

export function TransitionFields({ index }: { index: number }) {
  const api = usePageManagerApi();
  const current = api.pages[index]?.transition;
  const set = (type: TransitionType, duration: number) => api.setTransition(index, normalizeTransition({ type, duration }));
  return (
    <div className="space-y-2 text-xs">
      <label className="flex items-center justify-between gap-2">
        Transition after page {index + 1}
        <select value={current?.type ?? 'none'} onChange={(e) => set(e.target.value as TransitionType, current?.duration ?? 0.5)} className="rounded border border-white/10 bg-[#0d1117] px-1 py-0.5 capitalize">
          {TRANSITION_TYPES.map((t) => <option key={t} value={t}>{t.replace('-', ' ')}</option>)}
        </select>
      </label>
      {current && (
        <label className="flex items-center gap-2">
          <input type="range" min={0.2} max={1.5} step={0.1} value={current.duration} onChange={(e) => set(current.type, Number(e.target.value))} className="flex-1 accent-[#00F5FF]" />
          <span className="font-mono">{current.duration.toFixed(1)}s</span>
        </label>
      )}
    </div>
  );
}

/** Small control between two page thumbnails. */
export function TransitionBadge({ index }: { index: number }) {
  const active = usePageManagerApi().pages[index]?.transition;
  return (
    <Popover>
      <PopoverTrigger aria-label={`Transition after page ${index + 1}`} className="mt-6 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/10" style={{ color: active ? '#00F5FF' : '#64748b' }}>
        {active ? <ArrowLeftRight size={11} /> : <Plus size={10} />}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-60" style={PANEL}><TransitionFields index={index} /></PopoverContent>
    </Popover>
  );
}

/** Full-deck preview in an overlay; the open page and its layers are never changed. */
export function PlayAllButton() {
  const { state } = useEditor();
  const api = usePageManagerApi();
  const [open, setOpen] = useState(false);
  const [loop, setLoop] = useState(false);
  const [status, setStatus] = useState('');
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const [target, setTarget] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || !target) return;
    const abort = new AbortController();
    let raf = 0;
    let dispose = () => {};
    setStatus('Loading pages...');
    void (async () => {
      const pages = await api.getPagesForExport();
      const size = state.canvasSize;
      const scale = Math.min(1, 960 / Math.max(size.width, size.height));
      const deck = await createDeck(pages, size, scale, abort.signal);
      if (abort.signal.aborted) return deck.dispose();
      dispose = deck.dispose;
      let start = performance.now();
      const tick = (now: number) => {
        let t = Math.max(0, (now - start) / 1000);
        if (t >= deck.duration && loopRef.current) { start = now; t = 0; }
        const frame = deck.frame(Math.min(t, deck.duration));
        target.width = frame.width;
        target.height = frame.height;
        target.getContext('2d')!.drawImage(frame, 0, 0);
        setStatus(`Page ${deck.pageAt(t) + 1} of ${pages.length}`);
        if (t < deck.duration) raf = requestAnimationFrame(tick);
        else setOpen(false);
      };
      raf = requestAnimationFrame(tick);
    })().catch(() => { if (!abort.signal.aborted) setStatus('Preview failed'); });
    return () => { abort.abort(); cancelAnimationFrame(raf); dispose(); };
    // Pages cannot change while the modal preview is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target]);

  if (api.pages.length < 2) return null;
  return (
    <>
      <button type="button" className={BTN} onClick={() => setOpen(true)} data-testid="play-all"><Play size={11} />Play All</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="z-[10000] max-w-3xl [&>button]:hidden" style={PANEL}>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="text-sm">{status}</DialogTitle>
            <div className="flex gap-1">
              <button type="button" className={BTN} aria-pressed={loop} onClick={() => setLoop(!loop)} style={loop ? { color: '#00F5FF' } : undefined}><Repeat size={11} />Loop</button>
              <button type="button" className={BTN} onClick={() => setOpen(false)} aria-label="Stop"><X size={11} />Stop</button>
            </div>
          </div>
          <canvas ref={setTarget} className="mx-auto max-h-[70vh] max-w-full" />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Animation Studio section, so mobile (which has no pages bar) gets the same controls. */
export function PageTransitionSection() {
  const api = usePageManagerApi();
  if (api.pages.length < 2) return null;
  return (
    <div className="space-y-2 border-b border-white/10 px-3 py-2 text-slate-200">
      {api.activePageIndex < api.pages.length - 1 && <TransitionFields index={api.activePageIndex} />}
      <PlayAllButton />
    </div>
  );
}
