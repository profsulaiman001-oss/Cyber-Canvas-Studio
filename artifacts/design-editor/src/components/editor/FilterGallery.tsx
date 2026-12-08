import { useEffect, useMemo, useRef, useState } from 'react';
import { FabricImage } from 'fabric';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useDock } from '@/components/layout/DockContext';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { GALLERY, SpiexelGallery, runFilter, type Params } from '@/lib/filterGallery';

const thumbCache = new WeakMap<object, Map<string, string>>();

function thumbnails(image: FabricImage) {
  const element = (image as any)._originalElement as HTMLImageElement;
  const key = `${image.cropX},${image.cropY},${image.width},${image.height}`;
  let byCrop = thumbCache.get(element);
  if (!byCrop) thumbCache.set(element, (byCrop = new Map()));
  const scale = 88 / Math.max(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return Object.fromEntries(GALLERY.map((f) => {
    let url = byCrop.get(key + f.id);
    if (!url) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(element, image.cropX, image.cropY, image.width, image.height, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      runFilter(data, f.id, f.defaults);
      ctx.putImageData(data, 0, 0);
      byCrop.set(key + f.id, (url = canvas.toDataURL()));
    }
    return [f.id, url];
  }));
}

const saved = (image: FabricImage) => image.filters.find((f) => f instanceof SpiexelGallery) as SpiexelGallery | undefined;

export default function FilterGallery({ controller }: { controller: CanvasController }) {
  const { docked } = useDock();
  const selected = controller.selectedObject;
  const image = selected?.type === 'image' ? (selected as FabricImage) : null;
  const [effect, setEffect] = useState<string | null>(null);
  const [params, setParams] = useState<Params>([50, 50, 50]);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(true);
  /** Filter stack as it was before the live preview; null when nothing is pending. */
  const pending = useRef<{ image: FabricImage; filters: FabricImage['filters'] } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commit = useRef(controller.commitChange);
  commit.current = controller.commitChange;

  const render = (target: FabricImage) => {
    target.applyFilters();
    target.dirty = true;
    target.canvas?.requestRenderAll();
  };

  const cancel = () => {
    window.clearTimeout(timer.current);
    const before = pending.current;
    if (!before) return;
    pending.current = null;
    before.image.filters = before.filters;
    render(before.image);
    commit.current(); // no-op unless another edit captured the preview in history
  };

  // Unapplied previews are discarded on selection change, tab switch or panel close.
  useEffect(() => {
    const current = image && saved(image);
    setEffect(current?.effect ?? null);
    if (current) setParams([...current.params]);
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image]);

  const thumbs = useMemo(() => (image ? thumbnails(image) : {}), [image]);

  const preview = (id: string, next: Params) => {
    if (!image) return;
    setEffect(id);
    setParams(next);
    pending.current ??= { image, filters: [...image.filters] };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // Gallery filter goes first so colour adjustments stay on top; one gallery filter at a time.
      image.filters = [new SpiexelGallery({ effect: id, params: next }), ...image.filters.filter((f) => !(f instanceof SpiexelGallery))];
      render(image);
    }, 120);
  };

  const flush = () => {
    if (!image || !effect || !pending.current) return;
    window.clearTimeout(timer.current);
    image.filters = [new SpiexelGallery({ effect, params }), ...image.filters.filter((f) => !(f instanceof SpiexelGallery))];
    render(image);
    pending.current = null;
    commit.current();
  };

  const reset = () => {
    cancel();
    setEffect(null);
    if (!image || !saved(image)) return;
    image.filters = image.filters.filter((f) => !(f instanceof SpiexelGallery));
    render(image);
    commit.current();
  };

  const rasterize = async () => {
    const canvas = controller.getCanvas();
    if (!canvas || !selected) return;
    const raster = await FabricImage.fromURL(selected.toCanvasElement({ multiplier: 2 }).toDataURL());
    raster.scale(0.5);
    raster.setPositionByOrigin(selected.getCenterPoint(), 'center', 'center');
    canvas.insertAt(canvas.getObjects().indexOf(selected), raster);
    canvas.remove(selected);
    canvas.setActiveObject(raster);
    canvas.requestRenderAll();
    commit.current();
  };

  const shell = 'w-full min-w-0 max-w-full rounded-2xl border border-[#00F5FF]/30 bg-[#11141A] p-2.5';
  const button = 'h-8 flex-1 rounded-lg border border-white/10 text-[11px] text-slate-300 hover:bg-white/[0.08] disabled:opacity-40';

  if (!image) {
    return (
      <div className={`${shell} text-center text-xs text-muted-foreground`}>
        {selected && selected.type !== 'activeSelection' ? (
          <>
            Filters work on pixels. Converting turns this layer into an image (Undo reverses it).
            <button type="button" className={`${button} mt-2 w-full`} onClick={() => void rasterize()}>Convert to image</button>
          </>
        ) : 'Select a single layer to use Filter Gallery.'}
      </div>
    );
  }

  const filter = GALLERY.find((f) => f.id === effect);
  const slider = (index: number) => (
    <Slider min={0} max={100} step={1} value={[params[index]]} aria-label={filter!.labels[index]} className="w-full"
      onValueChange={([v]) => preview(filter!.id, params.map((p, i) => (i === index ? v : p)) as Params)} />
  );
  const showGrid = docked || expanded || !filter;

  return (
    <div data-testid="filter-gallery" className="w-full min-w-0 max-w-full space-y-2">
      {showGrid && (
        <div className={`${shell} ${docked ? '' : 'max-h-[40vh] overflow-y-auto'}`}>
          {[...new Set(GALLERY.map((f) => f.category))].map((category) => (
            <section key={category} className="mb-2">
              <h3 className="mb-1 text-[11px] font-semibold text-[#00F5FF]">{category}</h3>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {GALLERY.filter((f) => f.category === category).map((f) => (
                  <button key={f.id} type="button" aria-pressed={f.id === effect}
                    onClick={() => { preview(f.id, [...f.defaults]); setActive(0); if (!docked) setExpanded(false); }}
                    className={`min-w-0 rounded-lg border bg-[#0d1117] p-1 ${f.id === effect ? 'border-[#00F5FF]' : 'border-white/10'}`}>
                    <img src={thumbs[f.id]} alt="" className="h-14 w-full rounded object-cover" />
                    <span className="block truncate text-[10px] text-slate-300">{f.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {filter && (docked ? [0, 1, 2] : [0, 1, 2].filter((i) => i !== active)).map((i) => (
            <div key={i} className="mb-2">
              <div className="flex justify-between text-[11px] text-slate-300">
                <span>{filter.labels[i]}</span><span className="tabular-nums text-[#00F5FF]">{params[i]}</span>
              </div>
              {slider(i)}
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" className={button} onClick={reset}>Reset</button>
            <button type="button" className={button} onClick={() => { cancel(); const s = saved(image); setEffect(s?.effect ?? null); if (s) setParams([...s.params]); }}>Cancel</button>
            {docked && <button type="button" className={`${button} !text-[#00F5FF]`} disabled={!filter} onClick={flush}>Apply</button>}
          </div>
        </div>
      )}
      {!docked && filter && (
        <div className={`${shell} flex items-center gap-2`}>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-8 max-w-[96px] shrink-0 items-center gap-0.5 rounded-lg border border-white/10 px-1.5 text-[10px] text-[#00F5FF]">
              <span className="truncate">{filter.labels[active]}</span><ChevronDown size={11} className="shrink-0" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="z-[10000] border-cyan-400/20 bg-[#11141A]">
              {filter.labels.map((label, i) => <DropdownMenuItem key={label} className="text-xs" onSelect={() => setActive(i)}>{label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="min-w-0 flex-1">{slider(active)}</div>
          <span className="w-7 shrink-0 text-right text-[10px] tabular-nums text-[#00F5FF]">{params[active]}</span>
          <button type="button" aria-label="Apply filter" onClick={flush} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00F5FF]/10 text-[#00F5FF]"><Check size={15} /></button>
          <button type="button" aria-label={expanded ? 'Hide filters' : 'Show filters'} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="flex h-8 w-8 shrink-0 items-center justify-center text-[#00F5FF]">
            {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      )}
    </div>
  );
}
