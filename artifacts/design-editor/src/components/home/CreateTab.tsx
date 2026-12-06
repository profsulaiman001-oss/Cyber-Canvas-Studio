import { useMemo, useState } from 'react';
import { ArrowLeftRight, Clock, Plus, Sparkles } from 'lucide-react';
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
  background: '#0B0E13',
  border: `1px solid ${HOME_COLORS.borderSoft}`,
  color: '#fff',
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

  // Longest preview side 96px, keeping the aspect ratio.
  const previewScale = valid ? 96 / Math.max(w, h) : 0;

  const createCard = (
    <section className="rounded-2xl p-4" style={panelStyle} data-testid="create-new-design">
      <div className="mb-3 flex items-center gap-2">
        <Plus size={16} style={{ color: HOME_COLORS.accent }} />
        <h2 className="text-sm font-semibold text-foreground">Create New Design</h2>
      </div>

      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-[11px] font-medium" style={{ color: HOME_COLORS.muted }}>Width (px)</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={width}
            onChange={(e) => setWidth(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onBlur={() => setWidth(String(parseDimension(width, settings.defaultWidth)))}
            className="h-11 w-full rounded-lg px-3 text-base outline-none focus:ring-1"
            style={{ ...inputStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
            data-testid="input-create-width"
            aria-label="Width in pixels"
          />
        </label>
        <button
          type="button"
          onClick={swap}
          className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors active:bg-white/10"
          style={{ border: `1px solid ${HOME_COLORS.borderSoft}`, color: HOME_COLORS.accent }}
          aria-label="Swap width and height"
          data-testid="button-swap-orientation"
        >
          <ArrowLeftRight size={16} />
        </button>
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-[11px] font-medium" style={{ color: HOME_COLORS.muted }}>Height (px)</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={height}
            onChange={(e) => setHeight(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onBlur={() => setHeight(String(parseDimension(height, settings.defaultHeight)))}
            className="h-11 w-full rounded-lg px-3 text-base outline-none focus:ring-1"
            style={{ ...inputStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
            data-testid="input-create-height"
            aria-label="Height in pixels"
          />
        </label>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11px]" style={{ color: valid ? HOME_COLORS.muted : '#ff7b7b' }}>
          {valid
            ? `${orientation} · ${megapixels.toFixed(megapixels < 10 ? 1 : 0)} MP`
            : `Enter ${MIN_CANVAS_PX}–${MAX_CANVAS_PX} px for each side`}
        </p>
        {valid && (
          <div className="flex h-24 w-24 shrink-0 items-center justify-center" aria-hidden="true">
            <div
              style={{
                width: Math.max(8, w * previewScale),
                height: Math.max(8, h * previewScale),
                background: '#fff',
                borderRadius: 3,
                boxShadow: `0 0 0 1px ${HOME_COLORS.accent}66, 0 0 18px ${HOME_COLORS.accent}33`,
              }}
            />
          </div>
        )}
      </div>

      <div className="-mx-4 mt-1 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
        <div className="flex gap-2">
          {PRESETS.map((preset) => {
            const active = valid && (w * preset.h === h * preset.w || w * preset.w === h * preset.h);
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => { setWidth(String(preset.w)); setHeight(String(preset.h)); }}
                className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors"
                style={{
                  background: active ? 'rgba(0,245,255,0.14)' : 'transparent',
                  border: `1px solid ${active ? HOME_COLORS.accent : HOME_COLORS.borderSoft}`,
                  color: active ? HOME_COLORS.accent : '#cbd5e1',
                }}
                data-testid={`preset-${preset.label.replace(':', 'x')}`}
                aria-pressed={active}
              >
                {preset.label} <span style={{ opacity: 0.6 }}>· {preset.hint}</span>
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
        className="mt-4 h-12 w-full gap-2 text-sm font-semibold"
        style={{ background: HOME_COLORS.accent, color: HOME_COLORS.bg }}
        disabled={!valid || busy}
        onClick={() => onCreate(w, h)}
        data-testid="button-create-design"
      >
        <Plus size={18} />
        {busy ? 'Opening…' : 'Create Design'}
      </Button>
    </section>
  );

  const recentSection = (
    <section>
      <SectionHeader title="Recent Projects" actionLabel={projects.length > 0 ? 'See all' : undefined} onAction={() => onGoTab('recents')} />
      {projectsLoading ? (
        <p className="py-6 text-center text-xs" style={{ color: HOME_COLORS.muted }}>Loading projects…</p>
      ) : recent.length === 0 ? (
        <EmptyState
          icon={<Clock size={20} />}
          title="No projects yet"
          body="Your designs are saved on this device automatically. Create one to get started."
        />
      ) : isDesktop ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
          {recent.map((p) => <ProjectCard key={p.id} project={p} onOpen={() => onOpenProject(p)} disabled={busy} />)}
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
          <div className="flex gap-3">
            {recent.map((p) => (
              <div key={p.id} className="w-[168px] shrink-0">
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
      <SectionHeader title="Starter Templates" actionLabel="Browse all" onAction={() => onGoTab('templates')} />
      {isDesktop ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
          {featured.map((t) => <TemplateCard key={t.id} template={t} onUse={() => onUseTemplate(t)} disabled={busy} />)}
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
          <div className="flex gap-3">
            {featured.map((t) => (
              <div key={t.id} className="w-[168px] shrink-0">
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
      <div className="grid items-start gap-8" style={{ gridTemplateColumns: 'minmax(340px, 420px) minmax(0, 1fr)' }}>
        <div className="sticky top-0">{createCard}</div>
        <div className="space-y-8">
          {recentSection}
          {featuredSection}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {createCard}
      {recentSection}
      {featuredSection}
      <p className="flex items-center justify-center gap-1.5 pb-2 text-[11px]" style={{ color: HOME_COLORS.muted }}>
        <Sparkles size={12} /> Everything works offline and stays on your device.
      </p>
    </div>
  );
}
