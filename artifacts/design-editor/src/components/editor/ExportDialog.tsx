import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useToast } from '@/hooks/use-toast';
import { Capacitor } from '@capacitor/core';
import { AlertTriangle, Download, FileArchive, FileImage, FileText, Image as ImageIcon, ImageDown, Loader2, Share2, Shapes } from 'lucide-react';
import { loadAppSettings, type ExportFormat } from '@/lib/appSettings';
import { saveExportedImage } from '@/lib/saveExportedImage';
import { saveExportedFile } from '@/lib/saveExportedFile';
import { buildMultiPagePdf, dataUrlToBytes, rasterToPdf, rasterToPdfPage, type PdfImagePageOptions } from '@/lib/pdfExport';
import { renderPageToDataUrl } from '@/lib/renderProjectImage';
import { usePageManagerApi } from '@/components/pages/PageManagerContext';

interface ExportDialogProps {
  controller: CanvasController;
}

const ACCENT = '#00f2fe';
const SURFACE = '#0d1117';
const SURFACE_RAISED = '#11141A';
const BORDER = 'rgba(255,255,255,0.08)';

// Browsers cap canvas size; stay well inside the limits so mobile WebViews don't fail silently.
const MAX_SIDE_PX = 16384;
const MAX_AREA_PX = 120_000_000;

interface FormatMeta {
  id: ExportFormat;
  label: string;
  hint: string;
  ext: string;
  icon: typeof ImageIcon;
  raster: boolean;
  alpha: boolean;
  quality: boolean;
}

const FORMATS: FormatMeta[] = [
  { id: 'png', label: 'PNG', hint: 'Lossless', ext: 'png', icon: ImageIcon, raster: true, alpha: true, quality: false },
  { id: 'jpeg', label: 'JPEG', hint: 'Small file', ext: 'jpg', icon: FileImage, raster: true, alpha: false, quality: true },
  { id: 'webp', label: 'WEBP', hint: 'Web-optimised', ext: 'webp', icon: ImageIcon, raster: true, alpha: true, quality: true },
  { id: 'svg', label: 'SVG', hint: 'Vector', ext: 'svg', icon: Shapes, raster: false, alpha: true, quality: false },
  { id: 'pdf', label: 'PDF', hint: 'Document', ext: 'pdf', icon: FileText, raster: true, alpha: false, quality: false },
];

const SCALES = ['1', '2', '3', '4'] as const;

type ExportScope = 'current' | 'zip' | 'pdf';
const ZIP_FORMATS: ExportFormat[] = ['png', 'jpeg', 'webp'];

/** Let the UI paint between heavy page renders. */
const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function safeName(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'untitled';
}

export default function ExportDialog({ controller }: ExportDialogProps) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const isOpen = state.activePanel === 'export';
  const isNative = Capacitor.isNativePlatform();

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
  const visibleFormats = effectiveScope === 'zip' ? FORMATS.filter((f) => ZIP_FORMATS.includes(f.id)) : FORMATS;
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
    if (effectiveScope === 'zip') return isNative ? `Save / Share ZIP (${pageCount} pages)` : `Download ZIP (${pageCount} pages)`;
    if (effectiveScope === 'pdf') return isNative ? `Save / Share PDF (${pageCount} pages)` : `Download PDF (${pageCount} pages)`;
    if (isNative) {
      return format === 'png' || format === 'jpeg' ? `Save ${meta.label} to Gallery` : `Save / Share ${meta.label}`;
    }
    return `Download ${meta.label}`;
  })();

  const handleExport = async () => {
    if (tooLarge || isSaving) return;
    setIsSaving(true);
    const filename = `${safeName(state.projectName || 'untitled')}_design.${meta.ext}`;
    try {
      let outcome: 'gallery' | 'download' | 'share';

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
        const dataUrl = controller.exportCanvas(format, quality / 100, multiplier, { transparent: transparent && meta.alpha });
        if (!dataUrl) throw new Error('The design could not be rendered');
        outcome = await saveExportedImage(dataUrl, filename);
      }

      const batchLabel = effectiveScope === 'zip' ? 'ZIP' : meta.label;
      toast(
        outcome === 'gallery'
          ? { title: 'Saved to Gallery', description: 'Exported to the Spiexel album' }
          : outcome === 'share'
            ? { title: `${batchLabel} ready`, description: 'Choose where to save or share it.' }
            : { title: `${batchLabel} exported`, description: effectiveScope === 'current' ? filename : `${pageCount} pages` },
      );
      dispatch({ type: 'CLOSE_PANEL' });
    } catch (error) {
      // Dismissing the Android share sheet is not a failure.
      if ((error as { name?: string })?.name === 'AbortError') return;
      toast({
        title: 'Export failed',
        description: error instanceof Error ? error.message : 'Allow storage access and try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
      setProgress(null);
    }
  };

  const sectionLabel = 'text-[10px] font-semibold uppercase tracking-[0.14em]';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSaving && dispatch({ type: 'CLOSE_PANEL' })}>
      <DialogContent
        className="w-[calc(100%-1.5rem)] max-w-[26rem] max-h-[90dvh] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-[28rem] [&>button]:text-white/70"
        style={{ background: SURFACE, border: `1px solid ${BORDER}`, boxShadow: `0 24px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,242,254,0.06)` }}
        data-testid="dialog-export"
      >
        <DialogHeader className="space-y-0.5 px-4 pb-3 pt-4 pr-10" style={{ borderBottom: `1px solid ${BORDER}` }}>
          <DialogTitle className="text-sm font-semibold text-white">Export Design</DialogTitle>
          <DialogDescription className="text-[11px] text-white/50">
            Works offline — nothing leaves this device.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-4 py-4">
          {/* Scope */}
          <section className="space-y-2" aria-label="Pages to export">
            <p className={sectionLabel} style={{ color: 'rgba(255,255,255,0.45)' }}>Pages</p>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Export scope" data-testid="toggle-group-scope">
              {([
                { id: 'current', label: 'Current page', hint: `Page ${pageApi.activePageIndex + 1}`, icon: ImageIcon },
                { id: 'zip', label: 'All · ZIP', hint: `${pageCount} images`, icon: FileArchive },
                { id: 'pdf', label: 'All · PDF', hint: `${pageCount} pages`, icon: FileText },
              ] as const).map((opt) => {
                const active = effectiveScope === opt.id;
                const disabled = opt.id !== 'current' && pageCount < 2;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled || isSaving}
                    onClick={() => setScope(opt.id)}
                    className="flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition-colors disabled:opacity-40"
                    style={{
                      background: active ? 'rgba(0,242,254,0.12)' : SURFACE_RAISED,
                      border: `1px solid ${active ? ACCENT : BORDER}`,
                      color: active ? ACCENT : 'rgba(255,255,255,0.8)',
                      boxShadow: active ? '0 0 14px rgba(0,242,254,0.18)' : 'none',
                    }}
                    data-testid={`toggle-scope-${opt.id}`}
                  >
                    <opt.icon size={14} />
                    <span className="text-[11px] font-bold leading-none">{opt.label}</span>
                    <span className="text-[9px] leading-none" style={{ color: active ? 'rgba(0,242,254,0.75)' : 'rgba(255,255,255,0.4)' }}>{opt.hint}</span>
                  </button>
                );
              })}
            </div>
            {pageCount < 2 && (
              <p className="text-[10px] text-white/45">Add more pages to export a whole carousel as a ZIP or a multi-page PDF.</p>
            )}
            {effectiveScope === 'zip' && (
              <p className="text-[10px] text-white/45">Files are named {safeName(state.projectName || 'untitled')}_Page_1, _Page_2 …</p>
            )}
          </section>

          {/* Format */}
          {effectiveScope !== 'pdf' && (
          <section className="space-y-2" aria-label="Format">
            <p className={sectionLabel} style={{ color: 'rgba(255,255,255,0.45)' }}>Format</p>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${visibleFormats.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label="Export format" data-testid="toggle-group-format">
              {visibleFormats.map((f) => {
                const active = f.id === effectiveFormat;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setFormat(f.id)}
                    className="flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition-colors"
                    style={{
                      background: active ? 'rgba(0,242,254,0.12)' : SURFACE_RAISED,
                      border: `1px solid ${active ? ACCENT : BORDER}`,
                      color: active ? ACCENT : 'rgba(255,255,255,0.8)',
                      boxShadow: active ? '0 0 14px rgba(0,242,254,0.18)' : 'none',
                    }}
                    data-testid={`toggle-item-${f.id}`}
                  >
                    <span className="text-xs font-bold leading-none">{f.label}</span>
                    <span className="text-[9px] leading-none" style={{ color: active ? 'rgba(0,242,254,0.75)' : 'rgba(255,255,255,0.4)' }}>{f.hint}</span>
                  </button>
                );
              })}
            </div>
          </section>
          )}

          {/* Resolution */}
          <section className="space-y-2" aria-label="Resolution">
            <p className={sectionLabel} style={{ color: 'rgba(255,255,255,0.45)' }}>Resolution</p>
            {meta.raster ? (
              <>
                <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Export scale" data-testid="select-scale-preset">
                  {[...SCALES, 'custom'].map((s) => {
                    const active = scalePreset === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setScalePreset(s)}
                        className="h-9 rounded-lg text-xs font-semibold transition-colors"
                        style={{
                          background: active ? 'rgba(0,242,254,0.12)' : SURFACE_RAISED,
                          border: `1px solid ${active ? ACCENT : BORDER}`,
                          color: active ? ACCENT : 'rgba(255,255,255,0.8)',
                        }}
                      >
                        {s === 'custom' ? 'Custom' : `${s}x`}
                      </button>
                    );
                  })}
                </div>
                {scalePreset === 'custom' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-white/60">Multiplier</span>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0.1"
                      max="8"
                      step="0.5"
                      value={customScale}
                      onChange={(e) => setCustomScale(e.target.value)}
                      className="h-8 w-24 border-white/10 bg-[#11141A] text-xs text-white"
                      data-testid="input-custom-scale"
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="rounded-lg px-3 py-2 text-xs text-white/60" style={{ background: SURFACE_RAISED, border: `1px solid ${BORDER}` }}>
                SVG is resolution-independent and scales to any size without losing quality.
              </p>
            )}
          </section>

          {/* Format options */}
          {(meta.quality || meta.alpha || effectiveFormat === 'pdf') && (
            <section className="space-y-3" aria-label="Format options">
              <p className={sectionLabel} style={{ color: 'rgba(255,255,255,0.45)' }}>{meta.label} options</p>

              {meta.quality && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-white/70">Quality</span>
                    <span className="font-mono text-xs" style={{ color: ACCENT }}>{quality}%</span>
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

              {meta.alpha && (
                <label
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                  style={{ background: SURFACE_RAISED, border: `1px solid ${BORDER}` }}
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-white">Transparent background</span>
                    <span className="block text-[10px] text-white/45">Removes the canvas background colour</span>
                  </span>
                  <Switch checked={transparent} onCheckedChange={setTransparent} data-testid="switch-transparent" />
                </label>
              )}

              {effectiveFormat === 'jpeg' && (
                <p className="text-[10px] text-white/45">JPEG has no transparency — empty areas export as the canvas background.</p>
              )}
              {effectiveFormat === 'pdf' && (
                <p className="text-[10px] text-white/45">
                  {effectiveScope === 'pdf'
                    ? 'One PDF page per design page, each at the design’s size and rendered at the selected resolution. Transparent areas print white.'
                    : 'One page at the design’s size, with the image rendered at the selected resolution. Transparent areas print white.'}
                </p>
              )}
            </section>
          )}

          {/* Live output summary */}
          <section
            className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
            style={{ background: SURFACE_RAISED, border: `1px solid ${tooLarge ? '#ff6b6b' : BORDER}` }}
            aria-live="polite"
            data-testid="export-summary"
          >
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.14em] text-white/45">Output</p>
              <p className="font-mono text-sm text-white" data-testid="text-export-size">
                {meta.raster ? `${exportW} × ${exportH} px` : `${canvasSize.width} × ${canvasSize.height} (vector)`}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold" style={{ color: ACCENT }}>
                {effectiveScope === 'zip' ? 'ZIP · ' : ''}{meta.label}{meta.raster ? ` · ${multiplier % 1 === 0 ? multiplier : multiplier.toFixed(1)}x` : ''}
              </p>
              <p className="text-[10px] text-white/45">
                {effectiveScope !== 'current' ? `${pageCount} pages · ` : ''}{meta.raster ? `${megapixels} MP` : 'Scalable'}
                {meta.quality ? ` · ${quality}%` : ''}
                {meta.alpha && transparent ? ' · alpha' : ''}
              </p>
            </div>
          </section>

          {tooLarge && (
            <p className="flex items-start gap-2 text-[11px]" style={{ color: '#ff8a8a' }}>
              <AlertTriangle size={14} className="mt-px shrink-0" />
              This size exceeds what the device can render safely. Choose a smaller scale.
            </p>
          )}
        </div>

        <div className="px-4 pb-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <button
            type="button"
            onClick={handleExport}
            disabled={isSaving || tooLarge}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-opacity disabled:opacity-50"
            style={{ background: ACCENT, color: SURFACE, boxShadow: '0 0 20px rgba(0,242,254,0.3)' }}
            data-testid="button-export"
          >
            {isSaving ? (
              <Loader2 size={16} className="animate-spin" />
            ) : isNative ? (
              effectiveScope === 'current' && (format === 'png' || format === 'jpeg') ? <ImageDown size={16} /> : <Share2 size={16} />
            ) : (
              <Download size={16} />
            )}
            {actionLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
