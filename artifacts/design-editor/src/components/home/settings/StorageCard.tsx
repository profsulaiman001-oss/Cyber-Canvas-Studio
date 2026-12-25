import { useCallback, useEffect, useRef, useState } from 'react';
import { DatabaseBackup, FolderInput, HardDrive, ImageMinus, Trash2 } from 'lucide-react';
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
import { clearAllProjects, clearThumbnailCache, type Project } from '@/hooks/useProjects';
import { useToast } from '@/hooks/use-toast';
import { AUTO_SAVE_DELAYS, type AppSettings, type AutoSaveMode } from '@/lib/appSettings';
import { exportAllProjects, importProjectFiles, measureStorage, type StorageSnapshot } from '@/lib/backup';
import { haptic } from '@/lib/haptics';
import { spxFileAccept } from '@/utils/spxPlatform';
import { HOME_COLORS } from '../shared';
import { ActionButton, Divider, Field, SettingsCard, Segmented, insetStyle } from './ui';

interface StorageCardProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  projects: Project[];
  isDesktop: boolean;
  /** Reload the project list (after import / delete). */
  onProjectsCleared: () => Promise<void> | void;
  /** Reload and rebuild previews after the thumbnail cache was cleared. */
  onThumbnailsCleared: () => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(mb < 0.1 ? 2 : 1)} MB`;
}

const AUTO_SAVE_HINT: Record<AutoSaveMode, string> = {
  instant: 'Saves a moment after you stop editing.',
  '30s': 'Saves at most every 30 seconds while you work.',
  '2m': 'Saves at most every 2 minutes while you work.',
  off: 'Nothing is saved until you tap Save or leave the editor.',
};

export default function StorageCard({ settings, onUpdate, projects, isDesktop, onProjectsCleared, onThumbnailsCleared }: StorageCardProps) {
  const { toast } = useToast();
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [working, setWorking] = useState<null | 'thumbs' | 'export' | 'import' | 'delete'>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const runId = useRef(0);

  const measure = useCallback(async (list: Project[]) => {
    const id = ++runId.current;
    const next = await measureStorage(list, () => id !== runId.current);
    if (id === runId.current) setSnapshot(next);
  }, []);

  useEffect(() => {
    void measure(projects);
    return () => { runId.current += 1; };
  }, [measure, projects]);

  const clearThumbs = async () => {
    setWorking('thumbs');
    try {
      const freed = await clearThumbnailCache();
      await onThumbnailsCleared();
      haptic('medium');
      toast(
        freed > 0
          ? { title: 'Thumbnail cache cleared', description: `Released about ${formatBytes(freed)}. Previews rebuild in the background; your designs are untouched.` }
          : { title: 'Nothing to clear', description: 'There are no cached previews to remove.' },
      );
    } catch {
      toast({ title: 'Couldn’t clear thumbnails', description: 'Local storage could not be updated.', variant: 'destructive' });
    } finally {
      setWorking(null);
    }
  };

  const exportBackup = async () => {
    setWorking('export');
    setProgress({ done: 0, total: projects.length });
    try {
      const result = await exportAllProjects((done, total) => setProgress({ done, total }));
      const skipped = result.skipped.length;
      toast({
        title: result.outcome === 'share' ? 'Backup ready' : 'Backup exported',
        description:
          `${result.packed} design${result.packed === 1 ? '' : 's'} packed` +
          (skipped ? `; ${skipped} couldn’t be packaged (${result.skipped.slice(0, 2).join(', ')}${skipped > 2 ? '…' : ''}).` : '.') +
          (result.outcome === 'share' ? ' Choose where to save it.' : ''),
      });
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') return; // share sheet dismissed
      toast({ title: 'Backup failed', description: error instanceof Error ? error.message : 'Something went wrong.', variant: 'destructive' });
    } finally {
      setWorking(null);
      setProgress(null);
    }
  };

  const importFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setWorking('import');
    try {
      const result = await importProjectFiles(files, (done, total) => setProgress({ done, total }));
      await onProjectsCleared();
      if (result.imported > 0) haptic('medium');
      const failed = result.failed.length;
      toast({
        title: result.imported > 0 ? 'Projects imported' : 'Import failed',
        description:
          result.imported > 0
            ? `${result.imported} design${result.imported === 1 ? '' : 's'} added to Projects` + (failed ? `; ${failed} skipped (${result.failed[0].reason})` : '.')
            : result.failed[0]?.reason ?? 'No Spiexel projects were found in the selected files.',
        variant: result.imported > 0 ? undefined : 'destructive',
      });
    } catch (error) {
      toast({ title: 'Import failed', description: error instanceof Error ? error.message : 'Something went wrong.', variant: 'destructive' });
    } finally {
      setWorking(null);
      setProgress(null);
      if (importRef.current) importRef.current.value = '';
    }
  };

  const deleteAll = async () => {
    setConfirmDelete(false);
    setWorking('delete');
    try {
      await clearAllProjects();
      await onProjectsCleared();
      toast({ title: 'Local projects deleted', description: 'All saved designs were removed from this device.' });
    } catch {
      toast({ title: 'Couldn’t delete projects', description: 'Local storage could not be updated.', variant: 'destructive' });
    } finally {
      setWorking(null);
    }
  };

  const used = snapshot ? (snapshot.used ?? snapshot.thumbBytes + snapshot.designBytes) : 0;
  const percent = snapshot?.quota ? Math.min(100, (used / snapshot.quota) * 100) : null;
  const warn = percent !== null && percent >= 85;
  const progressText = progress && progress.total > 0 ? ` · ${Math.min(progress.done + 1, progress.total)}/${progress.total}` : '';

  return (
    <SettingsCard icon={HardDrive} title="Projects, Auto-Save & Storage" description="Everything stays on this device" testId="settings-storage">
      <Field label="Auto-save interval" hint={AUTO_SAVE_HINT[settings.autoSave]}>
        <Segmented<AutoSaveMode>
          label="Auto-save interval"
          value={settings.autoSave}
          options={[
            { value: 'instant', label: 'Instant' },
            { value: '30s', label: '30s' },
            { value: '2m', label: '2m' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(autoSave) => onUpdate({ autoSave })}
        />
        {AUTO_SAVE_DELAYS[settings.autoSave] === null && (
          <p className="mt-2 text-[11.5px] leading-snug" style={{ color: '#fbbf24' }}>
            With auto-save off, tap Save in the editor to keep your changes.
          </p>
        )}
      </Field>

      <Divider />

      <Field label="Local storage usage">
        <div className="rounded-2xl p-3.5" style={insetStyle}>
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <p className="text-[18px] font-semibold tabular-nums leading-none tracking-tight" style={{ color: HOME_COLORS.text }} data-testid="storage-used">
              {snapshot ? formatBytes(used) : '…'}
            </p>
            <p className="min-w-0 truncate text-[11.5px] tabular-nums" style={{ color: HOME_COLORS.muted }}>
              {snapshot?.quota ? `of ${formatBytes(snapshot.quota)} available` : snapshot ? 'Estimated from saved designs' : 'Measuring…'}
            </p>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full"
            style={{ background: 'rgba(255,255,255,0.07)' }}
            role="progressbar"
            aria-label="Local storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent === null ? undefined : Math.round(percent)}
          >
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: percent === null ? '0%' : `${Math.max(2.5, percent)}%`,
                background: warn ? 'linear-gradient(90deg, #f59e0b, #ef4444)' : `linear-gradient(90deg, ${HOME_COLORS.accentAlt}, ${HOME_COLORS.accent})`,
                boxShadow: warn ? undefined : '0 0 10px rgba(0,245,255,0.5)',
              }}
            />
          </div>
          <dl className="mt-3.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[12px]">
            <dt style={{ color: HOME_COLORS.muted }}>Saved designs</dt>
            <dd className="text-right tabular-nums" style={{ color: HOME_COLORS.text }} data-testid="storage-project-count">{projects.length}</dd>
            <dt style={{ color: HOME_COLORS.muted }}>Design data</dt>
            <dd className="text-right tabular-nums" style={{ color: HOME_COLORS.text }}>{snapshot ? formatBytes(snapshot.designBytes) : '…'}</dd>
            <dt style={{ color: HOME_COLORS.muted }}>Cached previews</dt>
            <dd className="text-right tabular-nums" style={{ color: HOME_COLORS.text }}>{snapshot ? formatBytes(snapshot.thumbBytes) : '…'}</dd>
            <dt style={{ color: HOME_COLORS.muted }}>Persistent storage</dt>
            <dd className="text-right" style={{ color: HOME_COLORS.text }}>
              {!snapshot || snapshot.persisted === null ? 'Unknown' : snapshot.persisted ? 'Protected' : 'Standard'}
            </dd>
          </dl>
        </div>
      </Field>

      <div className="space-y-2.5">
        <ActionButton
          icon={ImageMinus}
          label="Clear Thumbnail Cache"
          caption="Frees preview images only. No design is deleted."
          onClick={() => void clearThumbs()}
          busy={working === 'thumbs'}
          disabled={working !== null || !snapshot || snapshot.thumbBytes === 0}
          testId="button-clear-thumbnails"
        />
      </div>

      <Divider />

      <Field label="Backup" hint="Export your whole library as one ZIP of .spx files, or bring .spx projects back in. Imports are added as new designs.">
        <div className="space-y-2.5">
          <ActionButton
            icon={DatabaseBackup}
            label={working === 'export' ? `Packing designs${progressText}` : 'Export all projects'}
            caption={projects.length ? `${projects.length} design${projects.length === 1 ? '' : 's'} → Spiexel-Backup.zip` : 'Nothing to back up yet'}
            onClick={() => void exportBackup()}
            busy={working === 'export'}
            disabled={working !== null || projects.length === 0}
            testId="button-export-backup"
          />
          <ActionButton
            icon={FolderInput}
            label={working === 'import' ? `Importing${progressText}` : 'Import .spx projects'}
            caption="Pick one or more .spx files, or a backup ZIP"
            onClick={() => importRef.current?.click()}
            busy={working === 'import'}
            disabled={working !== null}
            testId="button-import-backup"
          />
          <input
            ref={importRef}
            type="file"
            multiple
            accept={spxFileAccept(isDesktop)}
            className="hidden"
            onChange={(event) => void importFiles(Array.from(event.target.files ?? []))}
            data-testid="input-import-backup"
          />
        </div>
      </Field>

      <Divider />

      <ActionButton
        icon={Trash2}
        tone="danger"
        label="Delete all projects"
        caption="Permanently removes every saved design from this device"
        onClick={() => setConfirmDelete(true)}
        busy={working === 'delete'}
        disabled={working !== null || projects.length === 0}
        testId="button-delete-all-projects"
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all projects?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {projects.length} saved design{projects.length === 1 ? '' : 's'} from this device. Your preferences and profile are kept. Export a backup first if you might want them back. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deleteAll()} className="bg-red-600 text-white hover:bg-red-700" data-testid="button-confirm-delete-all">
              Delete all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

