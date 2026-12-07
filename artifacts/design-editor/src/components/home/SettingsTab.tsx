import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, HardDrive, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { clearAllProjects, type Project } from '@/hooks/useProjects';
import { useToast } from '@/hooks/use-toast';
import {
  GRID_SIZE_OPTIONS,
  MAX_CANVAS_PX,
  MIN_CANVAS_PX,
  clampCanvasDimension,
  type AppSettings,
  type ExportScale,
} from '@/lib/appSettings';
import { HOME_COLORS, panelStyle } from './shared';

interface SettingsTabProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onReset: () => void;
  projects: Project[];
  onProjectsCleared: () => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function Group({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-4" style={panelStyle}>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {description && <p className="mt-0.5 text-[11px]" style={{ color: HOME_COLORS.muted }}>{description}</p>}
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm text-foreground">{label}</p>
        {hint && <p className="text-[11px]" style={{ color: HOME_COLORS.muted }}>{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="flex rounded-lg p-0.5" style={{ background: '#0B0E13', border: `1px solid ${HOME_COLORS.borderSoft}` }} role="group" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className="min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors"
            style={{ background: active ? 'rgba(0,245,255,0.16)' : 'transparent', color: active ? HOME_COLORS.accent : '#cbd5e1' }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function DimensionInput({ value, label, onCommit }: { value: number; label: string; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => {
    const n = parseInt(draft, 10);
    const next = clampCanvasDimension(Number.isFinite(n) ? n : value);
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <input
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      aria-label={label}
      className="h-10 w-24 rounded-lg px-3 text-base outline-none focus:ring-1"
      style={{ background: '#0B0E13', border: `1px solid ${HOME_COLORS.borderSoft}`, color: '#fff', '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
    />
  );
}

export default function SettingsTab({ settings, onUpdate, onReset, projects, onProjectsCleared }: SettingsTabProps) {
  const { toast } = useToast();
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadStorageStatus = useCallback(async () => {
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate && typeof estimate.usage === 'number') setUsage({ used: estimate.usage, quota: estimate.quota ?? 0 });
      else setUsage(null);
    } catch { setUsage(null); }
    try {
      setPersisted((await navigator.storage?.persisted?.()) ?? null);
    } catch { setPersisted(null); }
  }, []);

  useEffect(() => { void loadStorageStatus(); }, [loadStorageStatus, projects.length]);

  const handleClear = async () => {
    setConfirmClear(false);
    setClearing(true);
    try {
      await clearAllProjects();
      await onProjectsCleared();
      await loadStorageStatus();
      toast({ title: 'Local projects deleted', description: 'All saved designs were removed from this device.' });
    } catch {
      toast({ title: 'Couldn’t delete projects', description: 'Local storage could not be updated.', variant: 'destructive' });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4">
      <Group title="Default canvas size" description="Used to pre-fill the Create launchpad.">
        <div className="flex items-end gap-2">
          <label>
            <span className="mb-1 block text-[11px]" style={{ color: HOME_COLORS.muted }}>Width (px)</span>
            <DimensionInput value={settings.defaultWidth} label="Default width in pixels" onCommit={(n) => onUpdate({ defaultWidth: n })} />
          </label>
          <button
            type="button"
            onClick={() => onUpdate({ defaultWidth: settings.defaultHeight, defaultHeight: settings.defaultWidth })}
            className="mb-0.5 flex h-9 w-9 items-center justify-center rounded-lg"
            style={{ border: `1px solid ${HOME_COLORS.borderSoft}`, color: HOME_COLORS.accent }}
            aria-label="Swap default width and height"
          >
            <ArrowLeftRight size={15} />
          </button>
          <label>
            <span className="mb-1 block text-[11px]" style={{ color: HOME_COLORS.muted }}>Height (px)</span>
            <DimensionInput value={settings.defaultHeight} label="Default height in pixels" onCommit={(n) => onUpdate({ defaultHeight: n })} />
          </label>
        </div>
        <p className="text-[11px]" style={{ color: HOME_COLORS.muted }}>{MIN_CANVAS_PX}–{MAX_CANVAS_PX} px per side.</p>
      </Group>

      <Group title="Editor defaults" description="Applied when you start a new design.">
        <Row label="Show grid">
          <Switch checked={settings.gridEnabled} onCheckedChange={(checked) => onUpdate({ gridEnabled: checked })} aria-label="Show grid by default" />
        </Row>
        <Row label="Snap to grid">
          <Switch checked={settings.snapToGrid} onCheckedChange={(checked) => onUpdate({ snapToGrid: checked })} aria-label="Snap to grid by default" />
        </Row>
        <Row label="Grid size" hint="Pixels between grid lines">
          <Segmented
            label="Grid size"
            value={settings.gridSize}
            options={GRID_SIZE_OPTIONS.map((n) => ({ value: n as number, label: String(n) }))}
            onChange={(n) => onUpdate({ gridSize: n })}
          />
        </Row>
      </Group>

      <Group title="Export defaults" description="Pre-selected in the Export dialog.">
        <Row label="Format">
          <Segmented
            label="Export format"
            value={settings.exportFormat}
            options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }, { value: 'webp', label: 'WEBP' }, { value: 'svg', label: 'SVG' }, { value: 'pdf', label: 'PDF' }]}
            onChange={(v) => onUpdate({ exportFormat: v })}
          />
        </Row>
        <Row label="Resolution">
          <Segmented<ExportScale>
            label="Export scale"
            value={settings.exportScale}
            options={[{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '3', label: '3×' }, { value: '4', label: '4×' }]}
            onChange={(v) => onUpdate({ exportScale: v })}
          />
        </Row>
        {(settings.exportFormat === 'jpeg' || settings.exportFormat === 'webp') && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm text-foreground">{settings.exportFormat === 'webp' ? 'WEBP' : 'JPEG'} quality</p>
              <span className="text-xs tabular-nums" style={{ color: HOME_COLORS.accent }}>{settings.exportQuality}%</span>
            </div>
            <Slider
              value={[settings.exportQuality]}
              min={1}
              max={100}
              step={1}
              onValueChange={([v]) => onUpdate({ exportQuality: v })}
              aria-label="Export quality"
            />
          </div>
        )}
      </Group>

      <Group title="Local storage" description="Designs and settings never leave this device.">
        <div className="flex items-start gap-3 rounded-xl p-3" style={{ background: '#0B0E13', border: `1px solid ${HOME_COLORS.borderSoft}` }}>
          <HardDrive size={18} className="mt-0.5 shrink-0" style={{ color: HOME_COLORS.accent }} />
          <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            <dt style={{ color: HOME_COLORS.muted }}>Saved projects</dt>
            <dd className="text-right text-foreground" data-testid="storage-project-count">{projects.length}</dd>
            <dt style={{ color: HOME_COLORS.muted }}>Storage used</dt>
            <dd className="text-right text-foreground">
              {usage ? `${formatBytes(usage.used)}${usage.quota ? ` of ${formatBytes(usage.quota)}` : ''}` : 'Not reported'}
            </dd>
            <dt style={{ color: HOME_COLORS.muted }}>Persistent storage</dt>
            <dd className="text-right text-foreground">{persisted === null ? 'Unknown' : persisted ? 'Protected' : 'Standard'}</dd>
          </dl>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            className="h-10 flex-1 gap-2"
            onClick={() => { onReset(); toast({ title: 'Preferences reset', description: 'Settings are back to their defaults.' }); }}
            data-testid="button-reset-settings"
          >
            <RotateCcw size={15} /> Reset preferences
          </Button>
          <Button
            variant="outline"
            className="h-10 flex-1 gap-2 border-red-500/40 text-red-400 hover:bg-red-500/10 hover:text-red-400"
            onClick={() => setConfirmClear(true)}
            disabled={clearing || projects.length === 0}
            data-testid="button-delete-all-projects"
          >
            <Trash2 size={15} /> Delete all projects
          </Button>
        </div>
      </Group>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all projects?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {projects.length} saved design{projects.length === 1 ? '' : 's'} from this device. Your preferences are kept. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleClear()} className="bg-red-600 text-white hover:bg-red-700" data-testid="button-confirm-delete-all">
              Delete all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
