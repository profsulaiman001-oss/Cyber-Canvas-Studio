import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Capacitor } from '@capacitor/core';
import { Download, ImageDown } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import type { Project } from '@/hooks/useProjects';
import { loadAppSettings } from '@/lib/appSettings';
import { renderProjectToDataUrl } from '@/lib/renderProjectImage';
import { saveExportedImage } from '@/lib/saveExportedImage';

interface ProjectExportDialogProps {
  project: Project | null;
  onClose: () => void;
  /**
   * Optional live-canvas renderer, used when the project is the one currently
   * open so unsaved edits are included. Receives (format, quality 0–1, multiplier).
   */
  renderActive?: (format: 'png' | 'jpeg' | 'webp', quality: number, multiplier: number) => string;
}

function safeName(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'untitled';
}

export default function ProjectExportDialog({ project, onClose, renderActive }: ProjectExportDialogProps) {
  const { toast } = useToast();
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [quality, setQuality] = useState(95);
  const [scale, setScale] = useState('2');
  const [busy, setBusy] = useState(false);

  // Re-seed from Settings each time the dialog opens for a project.
  useEffect(() => {
    if (!project) return;
    const settings = loadAppSettings();
    setFormat(settings.exportFormat === 'jpeg' || settings.exportFormat === 'webp' ? settings.exportFormat : 'png');
    setQuality(settings.exportQuality);
    setScale(settings.exportScale);
  }, [project]);

  const multiplier = parseFloat(scale) || 1;
  const isNative = Capacitor.isNativePlatform();

  const handleExport = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const dataUrl = renderActive
        ? renderActive(format, quality / 100, multiplier)
        : await renderProjectToDataUrl(project, format, quality / 100, multiplier);
      if (!dataUrl) throw new Error('The project could not be rendered');
      const ext = format === 'jpeg' ? 'jpg' : format;
      const result = await saveExportedImage(dataUrl, `${safeName(project.name)}_design.${ext}`);
      toast(
        result === 'gallery'
          ? { title: 'Saved to Gallery', description: 'Exported to the Spiexel album' }
          : { title: 'Export ready', description: `"${project.name}" was downloaded.` },
      );
      onClose();
    } catch (error) {
      toast({
        title: isNative ? 'Gallery export failed' : 'Export failed',
        description: error instanceof Error ? error.message : 'The project could not be exported.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={project !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md gap-4 p-4" data-testid="dialog-project-export">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold truncate">Export “{project?.name}”</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Format</Label>
            <ToggleGroup
              type="single"
              value={format}
              onValueChange={(val) => val && setFormat(val as 'png' | 'jpeg' | 'webp')}
              className="justify-start gap-2"
            >
              <ToggleGroupItem value="png" className="h-8 text-xs px-4">PNG</ToggleGroupItem>
              <ToggleGroupItem value="jpeg" className="h-8 text-xs px-4">JPEG</ToggleGroupItem>
              <ToggleGroupItem value="webp" className="h-8 text-xs px-4">WEBP</ToggleGroupItem>
            </ToggleGroup>
          </div>

          {(format === 'jpeg' || format === 'webp') && (
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <Label className="text-xs text-muted-foreground">Quality</Label>
                <span className="text-xs font-mono">{quality}%</span>
              </div>
              <Slider value={[quality]} onValueChange={(v) => setQuality(v[0])} min={10} max={100} step={1} className="py-2" />
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Size</Label>
            <Select value={scale} onValueChange={setScale}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {project && (['1', '2', '3'] as const).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}x ({Math.round(project.canvasWidth * Number(s))}×{Math.round(project.canvasHeight * Number(s))})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleExport} disabled={busy} className="w-full gap-2" data-testid="button-project-export">
            {isNative ? <ImageDown size={14} /> : <Download size={14} />}
            {busy ? 'Exporting…' : isNative ? `Save to Gallery (${format.toUpperCase()})` : `Download ${format.toUpperCase()}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
