import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Clock, House, LayoutTemplate, QrCode, Settings as SettingsIcon, type LucideIcon } from 'lucide-react';
import { CsLogoMark } from '@/components/CyberStudioLogo';
import CreateTab from '@/components/home/CreateTab';
import TemplatesTab from '@/components/home/TemplatesTab';
import RecentsTab from '@/components/home/RecentsTab';
import SettingsTab from '@/components/home/SettingsTab';
import { HOME_COLORS, type HomeTab } from '@/components/home/shared';
import { listAllProjects, type Project } from '@/hooks/useProjects';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useToast } from '@/hooks/use-toast';
import { useAppSettings } from '@/lib/appSettings';
import { createBlankProject, createProjectFromTemplate } from '@/lib/projectLaunch';
import type { StarterTemplate } from '@/data/templates';
import { canReceiveFromPc, closeReceiveFromPc, openReceiveFromPc } from '@/lib/handoff';

export type { HomeTab };

export interface OpenProjectOptions {
  /** True when the project was just created (blank or from a template). */
  isNew: boolean;
}

interface HomeScreenProps {
  tab: HomeTab;
  onTabChange: (tab: HomeTab) => void;
  onOpenProject: (project: Project, options: OpenProjectOptions) => void;
}

const TABS: { id: HomeTab; label: string; title: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', title: 'Create', icon: House },
  { id: 'templates', label: 'Templates', title: 'Templates', icon: LayoutTemplate },
  { id: 'recents', label: 'Recents', title: 'Recent Projects', icon: Clock },
  { id: 'settings', label: 'Settings', title: 'Settings', icon: SettingsIcon },
];

export default function HomeScreen({ tab, onTabChange, onOpenProject }: HomeScreenProps) {
  const isDesktop = useIsDesktop();
  const { toast } = useToast();
  const { settings, update, reset } = useAppSettings();
  const [projects, setProjects] = useState<Project[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      setProjects(await listAllProjects());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // Quietly re-render soft legacy thumbnails (one at a time, when idle).
  const upgradeAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (status !== 'ready' || projects.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const { needsThumbnailUpgrade, upgradeStaleThumbnails } = await import('@/lib/thumbnailUpgrade');
        if (!projects.some((p) => needsThumbnailUpgrade(p) && !upgradeAttemptedRef.current.has(p.id))) return;
        const changed = await upgradeStaleThumbnails(projects, upgradeAttemptedRef.current, () => cancelled);
        if (changed && !cancelled) setProjects(await listAllProjects());
      } catch { /* thumbnails are cosmetic */ }
    })();
    return () => { cancelled = true; };
  }, [status, projects]);

  // After "Clear Thumbnail Cache": forget earlier attempts so every cleared
  // preview is rebuilt in the background by the idle upgrade pass above.
  const handleThumbnailsCleared = useCallback(async () => {
    upgradeAttemptedRef.current.clear();
    await refresh();
  }, [refresh]);

  /** Create a project record, then hand it to the editor. Guards against double taps. */
  const launch = useCallback(async (factory: () => Promise<Project>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const project = await factory();
      onOpenProject(project, { isNew: true });
    } catch {
      toast({ title: 'Couldn’t create design', description: 'Local storage isn’t available. Please try again.', variant: 'destructive' });
      busyRef.current = false;
      setBusy(false);
    }
    // On success the Home screen unmounts, so busy state is intentionally left set.
  }, [onOpenProject, toast]);

  const handleCreate = useCallback((w: number, h: number) => { void launch(() => createBlankProject(w, h)); }, [launch]);
  const handleTemplate = useCallback((t: StarterTemplate) => { void launch(() => createProjectFromTemplate(t)); }, [launch]);
  const handleOpen = useCallback((project: Project) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    onOpenProject(project, { isNew: false });
  }, [onOpenProject]);

  // Android hardware back: return to the Home tab first, then leave the app.
  const backRef = useRef({ tab, onTabChange });
  backRef.current = { tab, onTabChange };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;
    CapacitorApp.addListener('backButton', () => {
      if (closeReceiveFromPc()) return;
      const { tab: current, onTabChange: change } = backRef.current;
      if (current !== 'home') change('home');
      else void CapacitorApp.exitApp();
    }).then((h) => {
      if (disposed) void h.remove(); else handle = h;
    }).catch(() => { /* listener unavailable (web / shim) */ });
    return () => { disposed = true; if (handle) void handle.remove(); };
  }, []);

  const active = TABS.find((t) => t.id === tab) ?? TABS[0];

  const content = (
    <div key={tab} className="animate-in fade-in duration-200">
      {tab === 'home' && (
        <CreateTab
          settings={settings}
          projects={projects}
          projectsLoading={status === 'loading'}
          isDesktop={isDesktop}
          busy={busy}
          onCreate={handleCreate}
          onOpenProject={handleOpen}
          onUseTemplate={handleTemplate}
          onGoTab={onTabChange}
        />
      )}
      {tab === 'templates' && <TemplatesTab isDesktop={isDesktop} busy={busy} onUseTemplate={handleTemplate} />}
      {tab === 'recents' && (
        <RecentsTab
          projects={projects}
          status={status}
          isDesktop={isDesktop}
          busy={busy}
          onRefresh={refresh}
          onOpenProject={handleOpen}
          onCreateNew={() => onTabChange('home')}
        />
      )}
      {tab === 'settings' && (
        <SettingsTab
          settings={settings}
          onUpdate={update}
          onReset={reset}
          projects={projects}
          onProjectsCleared={refresh}
          onThumbnailsCleared={handleThumbnailsCleared}
        />
      )}
    </div>
  );

  const shellStyle = {
    background: HOME_COLORS.bg,
    height: 'var(--app-height, 100dvh)',
  } as const;

  if (isDesktop) {
    return (
      <div className="flex w-full overflow-hidden select-none" style={shellStyle} data-testid="home-screen" data-layout="desktop">
        <nav
          className="flex w-[232px] shrink-0 flex-col px-3 py-5"
          style={{
            background: `linear-gradient(180deg, rgba(0,245,255,0.035) 0%, rgba(0,245,255,0) 30%), ${HOME_COLORS.panel}`,
            borderRight: `1px solid ${HOME_COLORS.hairline}`,
          }}
          aria-label="Main"
        >
          <div className="mb-9 flex items-center gap-2.5 px-2.5">
            <CsLogoMark size={28} />
            <span className="text-[17px] font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>Spiexel</span>
          </div>
          <div className="flex flex-col gap-1" role="tablist" aria-orientation="vertical">
            {TABS.map(({ id, label, icon: Icon }) => {
              const selected = id === tab;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onTabChange(id)}
                  className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-white/5"
                  style={{
                    background: selected ? 'linear-gradient(90deg, rgba(0,245,255,0.12) 0%, rgba(0,245,255,0.04) 100%)' : undefined,
                    color: selected ? HOME_COLORS.accent : '#b6c1d1',
                    boxShadow: selected ? 'inset 0 0 0 1px rgba(0,245,255,0.16), 0 0 18px -8px rgba(0,245,255,0.5)' : undefined,
                  }}
                  data-testid={`tab-${id}`}
                >
                  <Icon size={18} />
                  {label}
                </button>
              );
            })}
          </div>
          {canReceiveFromPc() && (
            <button
          type="button"
          onClick={openReceiveFromPc}
          className="mt-auto flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium active:bg-white/10"
          style={{ color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.3)' }}
          data-testid="home-receive-from-pc"
        >
          <QrCode size={15} /> Receive from PC
        </button>
          )}
        </nav>

        <main
          className="min-w-0 flex-1 overflow-y-auto"
          style={{
            touchAction: 'pan-y',
            background: 'radial-gradient(80% 50% at 70% -8%, rgba(0,245,255,0.045) 0%, rgba(0,245,255,0) 60%)',
          }}
        >
          <div className="mx-auto w-full max-w-[1120px] px-12 py-10">
            <h1 className="mb-8 text-[26px] font-semibold leading-none tracking-tight" style={{ color: HOME_COLORS.text }}>{active.title}</h1>
            {content}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col overflow-hidden select-none" style={shellStyle} data-testid="home-screen" data-layout="mobile">
      <header
        className="flex shrink-0 items-center gap-2.5 px-4 pb-3"
        style={{
          background: HOME_COLORS.panel,
          borderBottom: `1px solid ${HOME_COLORS.hairline}`,
          paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)',
          paddingLeft: 'max(env(safe-area-inset-left, 0px), 16px)',
          paddingRight: 'max(env(safe-area-inset-right, 0px), 16px)',
        }}
      >
        <CsLogoMark size={26} />
        <h1 className="text-base font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>{tab === 'home' ? 'Spiexel' : active.title}</h1>
        {canReceiveFromPc() && (
          <button
          type="button"
          onClick={openReceiveFromPc}
          className="ml-auto flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium active:bg-white/10"
          style={{ color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.3)' }}
          data-testid="home-receive-from-pc"
        >
          <QrCode size={15} /> Receive from PC
        </button>
        )}
      </header>

      <main
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        style={{
          touchAction: 'pan-y',
          overscrollBehavior: 'contain',
          paddingLeft: 'max(env(safe-area-inset-left, 0px), 16px)',
          paddingRight: 'max(env(safe-area-inset-right, 0px), 16px)',
        }}
      >
        {content}
      </main>

      <nav
        className="grid shrink-0 grid-cols-4"
        style={{
          background: HOME_COLORS.panel,
          borderTop: `1px solid ${HOME_COLORS.hairline}`,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
        role="tablist"
        aria-label="Main"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const selected = id === tab;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onTabChange(id)}
              className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors"
              style={{ color: selected ? HOME_COLORS.accent : HOME_COLORS.muted }}
              data-testid={`tab-${id}`}
            >
              <Icon size={20} style={{ filter: selected ? `drop-shadow(0 0 4px ${HOME_COLORS.accent}80)` : undefined }} />
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
