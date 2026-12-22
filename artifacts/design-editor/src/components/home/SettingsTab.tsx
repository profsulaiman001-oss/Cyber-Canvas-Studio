import CalibrateRuler from '@/components/truescale/CalibrateRuler';
import { Ruler as TrueScaleIcon } from 'lucide-react';
import { useState } from 'react';
import { FileOutput, Palette, RotateCcw } from 'lucide-react';
import { CsLogoMark } from '@/components/CyberStudioLogo';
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
import type { Project } from '@/hooks/useProjects';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useToast } from '@/hooks/use-toast';
import { SURFACES } from '@/lib/appearance';
import type { AppSettings, AppSurface, ExportFormat, ExportScale, PreviewQuality } from '@/lib/appSettings';
import { useCreatorProfile } from '@/lib/creatorProfile';
import { haptic, hapticsSupported } from '@/lib/haptics';
import { HOME_COLORS, panelStyle } from './shared';
import ProfileCard from './settings/ProfileCard';
import StatsCard from './settings/StatsCard';
import StorageCard from './settings/StorageCard';
import { Divider, Field, Segmented, SettingsCard, ToggleRow, insetStyle } from './settings/ui';

interface SettingsTabProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onReset: () => void;
  projects: Project[];
  /** Reload the project list (after import / delete). */
  onProjectsCleared: () => Promise<void> | void;
  /** Reload and rebuild previews after the thumbnail cache was cleared. */
  onThumbnailsCleared: () => Promise<void> | void;
}

const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.0';

function SurfacePicker({ value, onChange }: { value: AppSurface; onChange: (surface: AppSurface) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Studio surface">
      {SURFACES.map((surface) => {
        const active = surface.id === value;
        return (
          <button
            key={surface.id}
            type="button"
            aria-pressed={active}
            onClick={() => { if (!active) { onChange(surface.id); haptic('light'); } }}
            className="flex min-w-0 flex-col items-center gap-2 rounded-xl p-2 pb-2.5 transition-[box-shadow,background] duration-150 active:scale-[0.98]"
            style={{
              ...insetStyle,
              boxShadow: active ? 'inset 0 0 0 1px rgba(0,245,255,0.5), 0 0 16px -6px rgba(0,245,255,0.55)' : insetStyle.boxShadow,
              background: active ? 'rgba(0,245,255,0.06)' : HOME_COLORS.inset,
            }}
            data-testid={`surface-${surface.id}`}
          >
            <span
              className="relative block h-[46px] w-full overflow-hidden rounded-lg"
              style={{ background: surface.bg, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.1)' }}
              aria-hidden="true"
            >
              <span className="absolute inset-x-1.5 bottom-1.5 top-4 rounded-[5px]" style={{ background: surface.panel, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.07)' }} />
              <span className="absolute left-2.5 top-[22px] h-1 w-8 rounded-full" style={{ background: surface.raised }} />
              <span className="absolute left-2.5 top-[30px] h-1 w-5 rounded-full" style={{ background: active ? HOME_COLORS.accent : surface.raised }} />
            </span>
            <span className="whitespace-nowrap text-[12px] font-medium leading-none" style={{ color: active ? HOME_COLORS.accent : '#b6c1d1' }}>
              {surface.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function SettingsTab({ settings, onUpdate, onReset, projects, onProjectsCleared, onThumbnailsCleared }: SettingsTabProps) {
  const isDesktop = useIsDesktop();
  const { toast } = useToast();
  const { profile, update: updateProfile } = useCreatorProfile();
  const [confirmReset, setConfirmReset] = useState(false);
  const surface = SURFACES.find((s) => s.id === settings.surface) ?? SURFACES[0];
  const lossy = settings.exportFormat === 'jpeg' || settings.exportFormat === 'webp';

  const handleReset = () => {
    setConfirmReset(false);
    onReset();
    haptic('medium');
    toast({ title: 'Preferences reset', description: 'App preferences are back to their defaults. Your designs and profile are untouched.' });
  };

  return (
    <div className="space-y-4 pb-8 md:space-y-5" data-testid="settings-tab">
      <ProfileCard profile={profile} onChange={updateProfile} />
      <StatsCard projects={projects} />

      <div className="grid gap-4 md:gap-5 lg:grid-cols-2 lg:items-start">
        <div className="min-w-0 space-y-4 md:space-y-5">
          <SettingsCard icon={Palette} title="Workspace & Appearance" description="How Spiexel looks and feels" testId="settings-appearance">
            <Field label="Studio surface" hint={surface.hint}>
              <SurfacePicker value={settings.surface} onChange={(next) => onUpdate({ surface: next })} />
            </Field>

            <Divider />

            <ToggleRow
              label="Haptic feedback"
              hint={hapticsSupported() ? 'Subtle taps on controls and long-presses.' : 'This device doesn’t report haptic support.'}
            >
              <Switch
                checked={settings.haptics}
                onCheckedChange={(haptics) => { onUpdate({ haptics }); if (haptics) haptic('light'); }}
                aria-label="Haptic feedback"
                data-testid="switch-haptics"
              />
            </ToggleRow>

            <Divider />

            <Field
              label="Canvas preview quality"
              hint={settings.previewQuality === 'high' ? 'Sharpest canvas, rendered at your screen’s full density.' : 'Lighter on older devices. Applies the next time you open a design.'}
            >
              <Segmented<PreviewQuality>
                label="Canvas preview quality"
                value={settings.previewQuality}
                options={[{ value: 'standard', label: 'Standard' }, { value: 'high', label: 'High DPI' }]}
                onChange={(previewQuality) => onUpdate({ previewQuality })}
              />
            </Field>
          </SettingsCard>

          <SettingsCard icon={TrueScaleIcon} title="True scale" description="Match on-screen size to a real ruler" testId="settings-true-scale">
            <CalibrateRuler />
          </SettingsCard>

          <SettingsCard icon={FileOutput} title="Export Defaults" description="Pre-selected in the Export dialog" testId="settings-export">
            <Field label="Format">
              <Segmented<ExportFormat>
                label="Export format"
                value={settings.exportFormat}
                options={[
                  { value: 'png', label: 'PNG' },
                  { value: 'jpeg', label: 'JPEG' },
                  { value: 'webp', label: 'WEBP' },
                  { value: 'svg', label: 'SVG' },
                  { value: 'pdf', label: 'PDF' },
                ]}
                onChange={(exportFormat) => onUpdate({ exportFormat })}
              />
            </Field>
            <Field label="Resolution">
              <Segmented<ExportScale>
                label="Export scale"
                value={settings.exportScale}
                options={[{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '3', label: '3×' }, { value: '4', label: '4×' }]}
                onChange={(exportScale) => onUpdate({ exportScale })}
              />
            </Field>
            {lossy && (
              <div>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-[13px] font-medium" style={{ color: HOME_COLORS.text }}>{settings.exportFormat === 'webp' ? 'WEBP' : 'JPEG'} quality</p>
                  <span className="rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums" style={{ background: 'rgba(0,245,255,0.1)', color: HOME_COLORS.accent }}>
                    {settings.exportQuality}%
                  </span>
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
          </SettingsCard>
        </div>

        <div className="min-w-0 space-y-4 md:space-y-5">
          <StorageCard
            settings={settings}
            onUpdate={onUpdate}
            projects={projects}
            isDesktop={isDesktop}
            onProjectsCleared={onProjectsCleared}
            onThumbnailsCleared={onThumbnailsCleared}
          />

          <section
            className="relative min-w-0 overflow-hidden rounded-[20px] p-5"
            style={{
              ...panelStyle,
              background: `radial-gradient(110% 80% at 100% 0%, rgba(0,245,255,0.08) 0%, rgba(0,245,255,0) 60%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 40%), ${HOME_COLORS.panel}`,
              border: `1px solid ${HOME_COLORS.border}`,
            }}
            data-testid="settings-about"
          >
            <div className="pointer-events-none absolute inset-x-6 top-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(0,245,255,0.5), transparent)' }} />
            <div className="flex items-center gap-3.5">
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: 'rgba(0,245,255,0.07)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22), 0 0 24px -8px rgba(0,245,255,0.5)' }}
              >
                <CsLogoMark size={26} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[16px] font-semibold leading-tight tracking-tight" style={{ color: HOME_COLORS.text }}>Spiexel</h2>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums tracking-wide"
                    style={{ background: 'rgba(0,245,255,0.1)', color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22)' }}
                    data-testid="app-version"
                  >
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: HOME_COLORS.muted }}>Shape your vision. Fully offline, always on this device.</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl text-[13px] font-medium transition-[background,transform] duration-150 active:scale-[0.99] md:hover:bg-white/[0.04]"
              style={{ border: `1px solid ${HOME_COLORS.borderSoft}`, color: HOME_COLORS.text }}
              data-testid="button-reset-settings"
            >
              <RotateCcw size={15} style={{ color: HOME_COLORS.accent }} /> Reset App Preferences
            </button>
          </section>
        </div>
      </div>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset app preferences?</AlertDialogTitle>
            <AlertDialogDescription>
              Studio surface, haptics, preview quality, auto-save and export defaults go back to their original values. Your designs, creator profile and stats are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleReset} data-testid="button-confirm-reset">Reset</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
