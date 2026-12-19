import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useToast } from '@/hooks/use-toast';
import { loadAppSettings, type ExportFormat } from '@/lib/appSettings';
import { describeError, saveExportedBlob, type ExportOutcome } from '@/lib/saveExportedImage';
import { saveExportedFile } from '@/lib/saveExportedFile';
import { buildMultiPagePdf, dataUrlToBytes, rasterToPdf, rasterToPdfPage, type PdfImagePageOptions } from '@/lib/pdfExport';
import { renderPageToDataUrl } from '@/lib/renderProjectImage';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';

interface ExportDialogProps {
  controller: CanvasController;
}

const ACCENT = '#00F5FF';
const MUTED = '#9ca3af';

// Browsers cap canvas size; stay well inside the limits so mobile WebViews don't fail silently.
const MAX_SIDE_PX = 16384;
const MAX_AREA_PX = 120_000_000;

interface FormatMeta {
  id: ExportFormat;
  label: string;
  ext: string;
  raster: boolean;
  alpha: boolean;
  quality: boolean;
}

const FORMATS: FormatMeta[] = [
  { id: 'png', label: 'PNG', ext: 'png', raster: true, alpha: true, quality: false },
  { id: 'jpeg', label: 'JPEG', ext: 'jpg', raster: true, alpha: false, quality: true },
  { id: 'webp', label: 'WEBP', ext: 'webp', raster: true, alpha: true, quality: true },
  { id: 'svg', label: 'SVG', ext: 'svg', raster: false, alpha: true, quality: false },
  { id: 'pdf', label: 'PDF', ext: 'pdf', raster: true, alpha: false, quality: false },
];

const SCALES = ['1', '2', '3', '4'] as const;

type ExportScope = 'current' | 'zip' | 'pdf';
const ZIP_FORMATS: ExportFormat[] = ['png', 'jpeg', 'webp'];

/** Let the UI paint between heavy page renders. */
const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const EXT_BY_MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Rough size guess for the summary card; real files vary with content. */
function estimateBytes(format: ExportFormat, pixels: number, quality: number): number {
  const q = format === 'pdf' ? Math.max(0.85, quality / 100) : quality / 100;
  const jpeg = pixels * (0.05 + 0.6 * q * q);
  if (format === 'png') return pixels * 1.2;
  if (format === 'webp') return jpeg * 0.65;
  return jpeg;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'rgba(156,163,175,0.8)' }}>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value, options, onChange, label, testId, format, isDisabled,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label: string;
  testId: string;
  format?: (v: T) => string;
  isDisabled?: (v: T) => boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex rounded-lg p-0.5"
      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
    >
      {options.map((o) => {
        const on = o === value;
        const disabled = isDisabled?.(o) ?? false;
        return (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o)}
            data-testid={`${testId}-${o}`}
            className="h-7 flex-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              background: on ? 'rgba(0,245,255,0.14)' : 'transparent',
              color: on ? ACCENT : MUTED,
              boxShadow: on ? 'inset 0 0 0 1px rgba(0,245,255,0.4)' : undefined,
            }}
          >
            {format ? format(o) : o}
          </button>
        );
      })}
    </div>
  );
}

function safeName(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'untitled';
}

export default function ExportDialog({ controller }: ExportDialogProps) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const isOpen = state.activePanel === 'export';

  // Defaults come from Home → Settings (localStorage); the dialog can still override them per export.
  const [format, setFormat] = useState<ExportFormat>(() => loadAppSettings().exportFormat);
  const [quality, setQuality] = useState(() => loadAppSettings().exportQuality);
  const [scalePreset, setScalePreset] = useState<string>(() => loadAppSettings().exportScale);
  const [customScale, setCustomScale] = useState('2');
  const [transparent, setTransparent] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const pageApi = usePageManagerApi();
  const pageCount = pageApi.pages.length;
  const [scope, setScope] = useState<ExportScope>('current');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const effectiveScope: ExportScope = pageCount > 1 || scope === 'current' ? scope : 'current';

  // Batch PDF is always PDF; batch ZIP holds raster images only.
  const effectiveFormat: ExportFormat = effectiveScope === 'pdf'
    ? 'pdf'
    : effectiveScope === 'zip' && !ZIP_FORMATS.includes(format) ? 'png' : format;
  const meta = FORMATS.find((f) => f.id === effectiveFormat) ?? FORMATS[0];
  const canvasSize = state.canvasSize || { width: 1080, height: 1080 };

  const multiplier = meta.raster
    ? Math.min(8, Math.max(0.1, scalePreset === 'custom' ? parseFloat(customScale) || 1 : parseFloat(scalePreset) || 1))
    : 1;
  const exportW = Math.round(canvasSize.width * multiplier);
  const exportH = Math.round(canvasSize.height * multiplier);
  const tooLarge = meta.raster && (exportW > MAX_SIDE_PX || exportH > MAX_SIDE_PX || exportW * exportH > MAX_AREA_PX);

  const megapixels = useMemo(() => ((exportW * exportH) / 1_000_000).toFixed(exportW * exportH >= 10_000_000 ? 0 : 1), [exportW, exportH]);

  const actionLabel = (() => {
    if (isSaving) return progress ? `Rendering ${Math.min(progress.done + 1, progress.total)} / ${progress.total}…` : 'Exporting…';
    if (effectiveScope === 'zip') return 'Export ZIP';
    if (effectiveScope === 'pdf') return 'Export PDF';
    return `Export ${meta.label}`;
  })();

  const handleExport = async () => {
    if (tooLarge || isSaving) return;
    setIsSaving(true);
    const filename = `${safeName(state.projectName || 'untitled')}_design.${meta.ext}`;
    try {
      let outcome: ExportOutcome;
      let location: string | undefined;
      let usedScale = multiplier;

      if (effectiveScope !== 'current') {
        const base = safeName(state.projectName || 'untitled');
        const items = await pageApi.getPagesForExport();
        setProgress({ done: 0, total: items.length });
        const fillAlpha = transparent && meta.alpha;

        if (effectiveScope === 'zip') {
          const JSZip = (await import('jszip')).default;
          const zip = new JSZip();
          for (const [i, item] of items.entries()) {
            const url = await renderPageToDataUrl(item.json, canvasSize.width, canvasSize.height, {
              format: effectiveFormat as 'png' | 'jpeg' | 'webp',
              quality: quality / 100,
              multiplier,
              transparent: fillAlpha,
            });
            if (!url.startsWith('data:image/')) throw new Error(`Page ${i + 1} could not be rendered`);
            zip.file(`${base}_Page_${i + 1}.${meta.ext}`, dataUrlToBytes(url));
            setProgress({ done: i + 1, total: items.length });
            await nextFrame();
          }
          // Images are already compressed, so store them as-is (fast, works offline everywhere).
          const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
          outcome = await saveExportedFile(bytes, `${base}_Pages.zip`, 'application/zip');
        } else {
          const pdfPages: PdfImagePageOptions[] = [];
          for (const [i, item] of items.entries()) {
            const raster = await renderPageToDataUrl(item.json, canvasSize.width, canvasSize.height, {
              format: 'png', quality: 1, multiplier,
            });
            if (!raster.startsWith('data:image/')) throw new Error(`Page ${i + 1} could not be rendered`);
            pdfPages.push(await rasterToPdfPage(raster, {
              designWidth: canvasSize.width,
              designHeight: canvasSize.height,
              quality: Math.max(0.85, quality / 100),
            }));
            setProgress({ done: i + 1, total: items.length });
            await nextFrame();
          }
          const pdf = buildMultiPagePdf(pdfPages, state.projectName || 'Untitled');
          outcome = await saveExportedFile(pdf, `${base}_Pages.pdf`, 'application/pdf');
        }
      } else if (format === 'svg') {
        const svg = controller.exportSVG({ transparent });
        if (!svg) throw new Error('The design could not be serialised to SVG');
        outcome = await saveExportedFile(svg, filename, 'image/svg+xml');
      } else if (format === 'pdf') {
        // Render at the chosen scale; the page keeps the design's physical size.
        const raster = controller.exportCanvas('png', 1, multiplier);
        if (!raster) throw new Error('The design could not be rendered');
        const pdf = await rasterToPdf(raster, {
          designWidth: canvasSize.width,
          designHeight: canvasSize.height,
          quality: Math.max(0.85, quality / 100),
          title: state.projectName || 'Untitled',
        });
        outcome = await saveExportedFile(pdf, filename, 'application/pdf');
      } else {
        // Blob export: no giant data: URL, and the scale steps down if the device can't allocate the canvas.
        const rendered = await controller.exportCanvasBlob(format as 'png' | 'jpeg' | 'webp', quality / 100, multiplier, {
          transparent: transparent && meta.alpha,
        });
        usedScale = rendered.multiplier;
        // Some browsers (older Safari) can't encode WEBP and hand back PNG: name the file after what we got.
        const actualExt = EXT_BY_MIME[rendered.blob.type] ?? meta.ext;
        const imageName = `${safeName(state.projectName || 'untitled')}_design.${actualExt}`;
        const saved = await saveExportedBlob(rendered.blob, imageName);
        outcome = saved.outcome;
        location = saved.location ?? imageName;
      }

      const batchLabel = effectiveScope === 'zip' ? 'ZIP' : meta.label;
      const scaleNote = usedScale < multiplier
        ? ` Exported at ${Number.isInteger(usedScale) ? usedScale : usedScale.toFixed(2)}x, the largest this device could render.`
        : '';
      toast(
        outcome === 'gallery'
          ? { title: 'Saved to Gallery', description: `Exported to the Spiexel album.${scaleNote}` }
          : outcome === 'saved'
            ? { title: `${batchLabel} saved`, description: `${location ?? 'Documents/Spiexel'}${scaleNote ? ` —${scaleNote}` : ''}` }
            : outcome === 'share'
              ? { title: `${batchLabel} ready`, description: `Choose where to save or share it.${scaleNote}` }
              : { title: `${batchLabel} exported`, description: effectiveScope === 'current' ? `${location ?? filename}${scaleNote ? ` —${scaleNote}` : ''}` : `${pageCount} pages` },
      );
      dispatch({ type: 'CLOSE_PANEL' });
    } catch (error) {
      // Dismissing the Android share sheet is not a failure.
      if ((error as { name?: string })?.name === 'AbortError') return;
      toast({
        title: 'Export failed',
        description: describeError(error) || 'Allow storage access and try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
      setProgress(null);
    }
  };

  const handleClose = () => {
    if (!isSaving) dispatch({ type: 'CLOSE_PANEL' });
  };

  const formatDisabled = (id: ExportFormat) =>
    isSaving || (effectiveScope === 'pdf' && id !== 'pdf') || (effectiveScope === 'zip' && !ZIP_FORMATS.includes(id));
  const showOptions = meta.quality || meta.alpha;
  const pixels = exportW * exportH * (effectiveScope === 'current' ? 1 : pageCount);
  const preview = useMemo(() => {
    const box = 56;
    const r = exportW / Math.max(1, exportH);
    return r >= 1 ? { w: box, h: Math.max(6, box / r) } : { w: Math.max(6, box * r), h: box };
  }, [exportW, exportH]);
  const scaleLabel = meta.raster ? `${multiplier % 1 === 0 ? multiplier : multiplier.toFixed(1)}x` : 'Vector';
  const sizeEstimate = meta.raster ? formatBytes(estimateBytes(effectiveFormat, pixels, quality)) : null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        className="flex w-[92vw] max-w-4xl max-h-[84dvh] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-4xl sm:rounded-2xl"
        style={{
          background: '#0d1117',
          border: '1px solid rgba(0,242,254,0.22)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,242,254,0.06)',
        }}
        data-testid="dialog-export"
      >
        {/* Pinned header (the built-in × sits at its right edge) */}
        <DialogHeader
          className="shrink-0 space-y-0.5 py-3.5 pl-5 pr-12 text-left"
          style={{ background: '#11141A', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
          data-testid="export-header"
        >
          <DialogTitle className="text-sm font-semibold tracking-wide">Export Design</DialogTitle>
          <DialogDescription className="sr-only">Export options</DialogDescription>
        </DialogHeader>

        {/* Body: 2 columns from md up; a single scrolling column on phones */}
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="export-body">
          <div className="grid grid-cols-1 md:grid-cols-2">
            {/* Left: format + pages */}
            <div className="space-y-4 p-4 md:border-r" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
              <section aria-label="Format">
                <SectionLabel>Format</SectionLabel>
                <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Export format" data-testid="toggle-group-format">
                  {FORMATS.map((f) => {
                    const on = f.id === effectiveFormat;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={formatDisabled(f.id)}
                        onClick={() => setFormat(f.id)}
                        className="h-9 rounded-lg px-1 text-xs font-semibold transition-colors hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
                        style={{
                          background: on ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                          border: on ? '1px solid rgba(0,245,255,0.45)' : '1px solid rgba(255,255,255,0.05)',
                          color: on ? ACCENT : MUTED,
                        }}
                        data-testid={`toggle-item-${f.id}`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section aria-label="Pages to export">
                <SectionLabel>Pages</SectionLabel>
                <div data-testid="toggle-group-scope">
                  <Segmented<ExportScope>
                    value={effectiveScope}
                    options={['current', 'zip', 'pdf'] as const}
                    onChange={setScope}
                    label="Export scope"
                    testId="toggle-scope"
                    format={(v) => (v === 'current' ? 'Current page' : v === 'zip' ? 'All · ZIP' : 'All · PDF')}
                    isDisabled={(v) => isSaving || (v !== 'current' && pageCount < 2)}
                  />
                </div>
              </section>
            </div>

            {/* Right: resolution, options, output summary */}
            <div className="space-y-4 p-4">
              <section aria-label="Resolution" className={meta.raster ? undefined : 'pointer-events-none opacity-40'}>
                <SectionLabel>Resolution</SectionLabel>
                <div data-testid="select-scale-preset">
                  <Segmented<string>
                    value={scalePreset}
                    options={[...SCALES, 'custom']}
                    onChange={setScalePreset}
                    label="Export scale"
                    testId="scale"
                    format={(v) => (v === 'custom' ? 'Custom' : `${v}x`)}
                    isDisabled={() => isSaving || !meta.raster}
                  />
                </div>
                {meta.raster && scalePreset === 'custom' && (
                  <div className="mt-2 flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0.1"
                      max="8"
                      step="0.5"
                      value={customScale}
                      onChange={(e) => setCustomScale(e.target.value)}
                      aria-label="Custom scale multiplier"
                      className="h-8 w-24 text-sm"
                      style={{ background: '#0d1117', border: '1px solid rgba(255,255,255,0.1)', color: '#e5e7eb' }}
                      data-testid="input-custom-scale"
                    />
                    <span className="text-xs" style={{ color: MUTED }}>×</span>
                  </div>
                )}
              </section>

              {showOptions && (
                <section aria-label="Options" className="space-y-2.5">
                  <SectionLabel>Options</SectionLabel>

                  {meta.alpha && (
                    <label
                      className="flex h-8 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-xs"
                      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)', color: MUTED }}
                    >
                      <span className="truncate">Transparent background</span>
                      <Switch checked={transparent} onCheckedChange={setTransparent} aria-label="Transparent background" data-testid="switch-transparent" />
                    </label>
                  )}

                  {meta.quality && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span style={{ color: MUTED }}>Quality</span>
                        <span className="font-mono" style={{ color: ACCENT }}>{quality}%</span>
                      </div>
                      <Slider
                        value={[quality]}
                        onValueChange={(vals) => setQuality(vals[0])}
                        min={1}
                        max={100}
                        step={1}
                        className="py-2"
                        aria-label="Export quality"
                        data-testid="slider-quality"
                      />
                    </div>
                  )}
                </section>
              )}

              {/* Output summary */}
              <div
                className="flex items-center gap-3 rounded-lg px-3 py-2"
                style={{ background: '#11141A', border: `1px solid ${tooLarge ? 'rgba(248,113,113,0.7)' : 'rgba(255,255,255,0.06)'}` }}
                aria-live="polite"
                data-testid="export-summary"
              >
                <div className="flex h-[60px] w-[60px] flex-shrink-0 items-center justify-center">
                  <div
                    style={{
                      width: preview.w,
                      height: preview.h,
                      border: '1px solid rgba(0,245,255,0.6)',
                      background: 'rgba(0,245,255,0.08)',
                      borderRadius: 2,
                    }}
                  />
                </div>
                <div className="min-w-0 text-xs">
                  <div className="font-medium" style={{ color: ACCENT }} data-testid="text-export-size">
                    {meta.raster ? `${exportW} × ${exportH} px` : `${canvasSize.width} × ${canvasSize.height} px`}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{ background: 'rgba(0,245,255,0.12)', border: '1px solid rgba(0,245,255,0.4)', color: ACCENT }}
                    >
                      {effectiveScope === 'zip' ? 'ZIP · ' : ''}{meta.label} · {scaleLabel}
                    </span>
                    {effectiveScope !== 'current' && (
                      <span className="text-[11px]" style={{ color: MUTED }}>{pageCount} pages</span>
                    )}
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: MUTED }}>
                    {meta.raster ? `${megapixels} MP` : 'Scalable'}
                    {sizeEstimate ? ` · ~${sizeEstimate}` : ''}
                    {meta.alpha && transparent ? ' · alpha' : ''}
                  </div>
                  {tooLarge && (
                    <div className="mt-1 flex items-center gap-1 text-[11px]" style={{ color: '#f87171' }}>
                      <AlertTriangle size={12} className="shrink-0" />
                      Too large for this device. Lower the scale.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pinned footer */}
        <DialogFooter
          className="shrink-0 flex-row items-center justify-end gap-2 px-5 py-3 sm:space-x-0"
          style={{ background: '#11141A', borderTop: '1px solid rgba(255,255,255,0.06)', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          data-testid="export-footer"
        >
          <Button variant="ghost" onClick={handleClose} disabled={isSaving} data-testid="button-cancel-export" className="h-8 text-xs text-muted-foreground">
            Cancel
          </Button>
          <Button
            onClick={handleExport}
            disabled={isSaving || tooLarge}
            data-testid="button-export"
            className="h-8 min-w-[120px] gap-1.5 text-xs font-semibold"
            style={{ background: ACCENT, color: '#0d1117' }}
          >
            {isSaving && <Loader2 size={14} className="animate-spin" />}
            {actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
