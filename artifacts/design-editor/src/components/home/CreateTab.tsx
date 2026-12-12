import { useMemo, useState } from 'react';
import { ArrowLeftRight, Clock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Project } from '@/hooks/useProjects';
import { getFeaturedTemplates, type StarterTemplate } from '@/data/templates';
import { MAX_CANVAS_PX, MIN_CANVAS_PX, clampCanvasDimension, type AppSettings } from '@/lib/appSettings';
import { EmptyState, HOME_COLORS, HomeTab, ProjectCard, SectionHeader, TemplateCard, panelStyle } from './shared';

interface CreateTabProps {
  settings: AppSettings;
  projects: Project[];
  projectsLoading: boolean;
  isDesktop: boolean;
  busy: boolean;
  onCreate: (width: number, height: number) => void;
  onOpenProject: (project: Project) => void;
  onUseTemplate: (template: StarterTemplate) => void;
  onGoTab: (tab: HomeTab) => void;
}

const PRESETS = [
  { label: '1:1', hint: 'Square', w: 1080, h: 1080 },
  { label: '4:5', hint: 'Portrait', w: 1080, h: 1350 },
  { label: '9:16', hint: 'Story', w: 1080, h: 1920 },
  { label: '16:9', hint: 'Wide', w: 1920, h: 1080 },
  { label: '4:3', hint: 'Classic', w: 1440, h: 1080 },
  { label: '3:2', hint: 'Photo', w: 1620, h: 1080 },
  { label: 'A4', hint: 'Print', w: 1240, h: 1754 },
] as const;

const inputStyle = {
  background: 'linear-gradient(180deg, #080b10 0%, #0b0f15 100%)',
  border: `1px solid ${HOME_COLORS.borderSoft}`,
  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.45)',
  color: HOME_COLORS.text,
} as const;

export function parseDimension(value: string, fallback: number): number {
  const n = parseInt(value, 10);
  return clampCanvasDimension(Number.isFinite(n) ? n : fallback);
}

export default function CreateTab({
  settings,
  projects,
  projectsLoading,
  isDesktop,
  busy,
  onCreate,
  onOpenProject,
  onUseTemplate,
  onGoTab,
}: CreateTabProps) {
  const [width, setWidth] = useState(String(settings.defaultWidth));
  const [height, setHeight] = useState(String(settings.defaultHeight));

  const w = parseInt(width, 10);
  const h = parseInt(height, 10);
  const valid = Number.isFinite(w) && Number.isFinite(h) && w >= MIN_CANVAS_PX && h >= MIN_CANVAS_PX && w <= MAX_CANVAS_PX && h <= MAX_CANVAS_PX;
  const megapixels = valid ? (w * h) / 1_000_000 : 0;
  const featured = useMemo(() => getFeaturedTemplates(), []);
  const recent = projects.slice(0, isDesktop ? 4 : 6);

  const swap = () => { setWidth(height); setHeight(width); };
  const orientation = !valid ? '' : w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait';

  // Longest preview side in the stage, keeping the aspect ratio.
  const previewScale = valid ? 104 / Math.max(w, h) : 0;

  const createCard = (
    <section
      className="relative overflow-hidden rounded-[20px] p-5"
      style={{
        ...panelStyle,
        background: `radial-gradient(130% 70% at 50% -10%, rgba(0,245,255,0.075) 0%, rgba(0,245,255,0) 60%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 40%), ${HOME_COLORS.panel}`,
        border: `1px solid ${HOME_COLORS.border}`,
      }}
      data-testid="create-new-design"
    >
      <div className="pointer-events-none absolute inset-x-6 top-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(0,245,255,0.55), transparent)' }} />

      <div className="mb-4 flex items-center gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: 'rgba(0,245,255,0.09)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22)' }}>
          <Plus size={15} style={{ color: HOME_COLORS.accent }} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight tracking-tight" style={{ color: HOME_COLORS.text }}>Create New Design</h2>
          <p className="mt-0.5 text-[11.5px]" style={{ color: HOME_COLORS.muted }}>Pick a size or start from a ratio</p>
        </div>
      </div>

      <div
        className="relative flex h-[148px] items-center justify-center overflow-hidden rounded-xl"
        style={{
          background:
            'radial-gradient(90% 90% at 50% 40%, rgba(0,245,255,0.06) 0%, rgba(0,245,255,0) 70%), linear-gradient(180deg, #0b0f15 0%, #080b10 100%)',
          boxShadow: `inset 0 0 0 1px ${HOME_COLORS.hairline}, inset 0 8px 24px rgba(0,0,0,0.35)`,
        }}
        aria-hidden="true"
        data-testid="create-aspect-preview"
      >
        {valid ? (
          <div
            style={{
              width: Math.max(10, w * previewScale),
              height: Math.max(10, h * previewScale),
              background: 'linear-gradient(160deg, #ffffff 0%, #eef2f7 100%)',
              borderRadius: 3,
              boxShadow: `0 0 0 1px ${HOME_COLORS.accent}88, 0 0 26px ${HOME_COLORS.accent}2e, 0 12px 24px -6px rgba(0,0,0,0.7)`,
              transition: 'width 180ms ease, height 180ms ease',
            }}
          />
        ) : (
          <span className="text-[11px]" style={{ color: HOME_COLORS.muted }}>—</span>
        )}
        <span
          className="absolute bottom-2 right-2.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium tabular-nums"
          style={{ background: 'rgba(255,255,255,0.05)', color: valid ? '#c4cedc' : '#ff7b7b', boxShadow: `inset 0 0 0 1px ${HOME_COLORS.hairline}` }}
        >
          {valid ? `${orientation} · ${megapixels.toFixed(megapixels < 10 ? 1 : 0)} MP` : `${MIN_CANVAS_PX}–${MAX_CANVAS_PX} px`}
        </span>
      </div>

      <div className="mt-4 flex items-end gap-2">
        <label className="min-w-0 flex-1">
          <span className="mb-1.5 block text-[11px] font-medium tracking-wide" style={{ color: HOME_COLORS.muted }}>Width (px)</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={width}
            onChange={(e) => setWidth(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onBlur={() => setWidth(String(parseDimension(width, settings.defaultWidth)))}
            className="h-11 w-full rounded-xl px-3.5 text-base font-medium tabular-nums outline-none transition-shadow focus:ring-1"
            style={{ ...inputStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
            data-testid="input-create-width"
            aria-label="Width in pixels"
          />
        </label>
        <button
          type="button"
          onClick={swap}
          className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-white/5 active:bg-white/10"
          style={{ border: `1px solid ${HOME_COLORS.borderSoft}`, color: HOME_COLORS.accent }}
          aria-label="Swap width and height"
          data-testid="button-swap-orientation"
        >
          <ArrowLeftRight size={16} />
        </button>
        <label className="min-w-0 flex-1">
          <span className="mb-1.5 block text-[11px] font-medium tracking-wide" style={{ color: HOME_COLORS.muted }}>Height (px)</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={height}
            onChange={(e) => setHeight(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onBlur={() => setHeight(String(parseDimension(height, settings.defaultHeight)))}
            className="h-11 w-full rounded-xl px-3.5 text-base font-medium tabular-nums outline-none transition-shadow focus:ring-1"
            style={{ ...inputStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
            data-testid="input-create-height"
            aria-label="Height in pixels"
          />
        </label>
      </div>

      {!valid && (
        <p className="mt-2 text-[11px]" style={{ color: '#ff7b7b' }}>
          Enter {MIN_CANVAS_PX}–{MAX_CANVAS_PX} px for each side
        </p>
      )}

      <div className="-mx-5 mt-4 overflow-x-auto px-5 pb-1" style={{ scrollbarWidth: 'none' }}>
        <div className="flex gap-2">
          {PRESETS.map((preset) => {
            const active = valid && (w * preset.h === h * preset.w || w * preset.w === h * preset.h);
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => { setWidth(String(preset.w)); setHeight(String(preset.h)); }}
                className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-white/5"
                style={{
                  background: active ? 'rgba(0,245,255,0.12)' : 'transparent',
                  border: `1px solid ${active ? 'rgba(0,245,255,0.7)' : HOME_COLORS.borderSoft}`,
                  color: active ? HOME_COLORS.accent : '#c4cedc',
                  boxShadow: active ? '0 0 14px -4px rgba(0,245,255,0.45)' : undefined,
                }}
                data-testid={`preset-${preset.label.replace(':', 'x')}`}
                aria-pressed={active}
              >
                {preset.label} <span style={{ opacity: 0.55 }}>· {preset.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      {megapixels > 25 && (
        <p className="mt-2 text-[11px]" style={{ color: '#ffb454' }}>
          Very large canvases can be slow on phones and tablets.
        </p>
      )}

      <Button
        type="button"
        className="mt-5 h-[52px] w-full gap-2 rounded-xl text-[15px] font-semibold tracking-tight transition-[filter,box-shadow,transform] hover:brightness-110 active:scale-[0.985]"
        style={{
          background: `linear-gradient(180deg, #5cf9ff 0%, ${HOME_COLORS.accent} 55%, #00dbe6 100%)`,
          color: '#04161a',
          boxShadow: '0 0 0 1px rgba(0,245,255,0.35), 0 10px 28px -10px rgba(0,245,255,0.55), inset 0 1px 0 rgba(255,255,255,0.45)',
        }}
        disabled={!valid || busy}
        onClick={() => onCreate(w, h)}
        data-testid="button-create-design"
      >
        <Plus size={18} strokeWidth={2.5} />
        {busy ? 'Opening…' : 'Create Design'}
      </Button>
    </section>
  );

  const recentSection = (
    <section>
      <SectionHeader title="Recent Projects" subtitle="Pick up where you left off" actionLabel={projects.length > 0 ? 'See all' : undefined} onAction={() => onGoTab('recents')} />
      {projectsLoading ? (
        <p className="py-6 text-center text-xs" style={{ color: HOME_COLORS.muted }}>Loading projects…</p>
      ) : recent.length === 0 ? (
        <EmptyState
          icon={<Clock size={20} />}
          title="No projects yet"
          body="Your designs are saved on this device automatically. Create one to get started."
        />
      ) : isDesktop ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(176px, 1fr))' }}>
          {recent.map((p) => <ProjectCard key={p.id} project={p} onOpen={() => onOpenProject(p)} disabled={busy} />)}
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
          <div className="flex gap-3">
            {recent.map((p) => (
              <div key={p.id} className="w-[176px] shrink-0">
                <ProjectCard project={p} onOpen={() => onOpenProject(p)} disabled={busy} />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );

  const featuredSection = (
    <section>
      <SectionHeader title="Starter Templates" subtitle="Ready-made layouts, fully editable" actionLabel="Browse all" onAction={() => onGoTab('templates')} />
      {isDesktop ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(176px, 1fr))' }}>
          {featured.map((t) => <TemplateCard key={t.id} template={t} onUse={() => onUseTemplate(t)} disabled={busy} />)}
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
          <div className="flex gap-3">
            {featured.map((t) => (
              <div key={t.id} className="w-[176px] shrink-0">
                <TemplateCard template={t} onUse={() => onUseTemplate(t)} disabled={busy} />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );

  if (isDesktop) {
    return (
      <div className="grid items-start gap-10" style={{ gridTemplateColumns: 'minmax(360px, 420px) minmax(0, 1fr)' }}>
        <div className="sticky top-0">{createCard}</div>
        <div className="space-y-10">
          {recentSection}
          {featuredSection}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {createCard}
      {recentSection}
      {featuredSection}
    </div>
  );
}
