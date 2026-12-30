import type { ReactNode } from 'react';
import { ChevronRight, ImageIcon } from 'lucide-react';
import type { Project } from '@/hooks/useProjects';
import { templatePreviewDataUrl, type StarterTemplate } from '@/data/templates';

export const HOME_COLORS = {
  // Surfaces follow Settings → Studio Surface through CSS variables (index.css);
  // the fallbacks are the Obsidian defaults.
  bg: 'var(--sx-bg, #090c11)',
  panel: 'var(--sx-panel, #0e1218)',
  panelRaised: 'var(--sx-raised, #141a23)',
  inset: 'var(--sx-inset, #0B0E13)',
  border: 'rgba(0,245,255,0.12)',
  borderSoft: 'rgba(255,255,255,0.07)',
  hairline: 'rgba(255,255,255,0.06)',
  accent: '#00F5FF',
  accentAlt: '#00f2fe',
  muted: '#8B98AB',
  text: '#E8EDF4',
} as const;

export type HomeTab = 'home' | 'templates' | 'recents' | 'settings' | 'receive';

/** Layered dark surface: soft top sheen, hairline border, inner highlight and depth shadow. */
export const panelStyle = {
  background: `linear-gradient(180deg, rgba(255,255,255,0.025) 0%, rgba(255,255,255,0) 38%), ${HOME_COLORS.panel}`,
  border: `1px solid ${HOME_COLORS.hairline}`,
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.4), 0 14px 32px -18px rgba(0,0,0,0.65)',
} as const;

const cardHover =
  'transition-[transform,box-shadow,border-color] duration-200 ease-out md:hover:-translate-y-0.5 md:hover:[border-color:rgba(0,245,255,0.28)] md:hover:[box-shadow:inset_0_1px_0_rgba(255,255,255,0.05),0_0_0_1px_rgba(0,245,255,0.08),0_18px_36px_-16px_rgba(0,0,0,0.8),0_0_28px_-12px_rgba(0,245,255,0.35)]';

/** Link hub card: the panel surface with a cyan hairline. */
export const linkCard = { ...panelStyle, border: `1px solid ${HOME_COLORS.border}` } as const;

/** "Just now", "5 min ago", "Yesterday", or a short date. */
export function formatUpdated(ts: number): string {
  if (!ts) return 'Never saved';
  const diff = Date.now() - ts;
  const minute = 60_000;
  if (diff < minute) return 'Just now';
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} min ago`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} hr ago`;
  if (diff < 48 * 60 * minute) return 'Yesterday';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="mb-3.5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold leading-tight tracking-tight" style={{ color: HOME_COLORS.text }}>{title}</h2>
        {subtitle && <p className="mt-0.5 truncate text-[11.5px]" style={{ color: HOME_COLORS.muted }}>{subtitle}</p>}
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="flex min-h-[32px] shrink-0 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium transition-colors hover:bg-white/5"
          style={{ color: HOME_COLORS.accent }}
        >
          {actionLabel}
          <ChevronRight size={14} />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center"
      style={{ ...panelStyle, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.1)' }}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full" style={{ background: 'rgba(0,245,255,0.07)', color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.18)' }}>
        {icon}
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-xs" style={{ color: HOME_COLORS.muted }}>{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * A clean studio "stage" that frames a design at its own aspect ratio.
 * The artwork fills its frame (object-cover on a frame that already matches the
 * design's ratio), so no checkerboard or letterbox shows around it.
 */
function ArtboardStage({
  src,
  width,
  height,
  stageAspect = '4 / 3',
  pad = 14,
  fallback,
}: {
  src?: string;
  width: number;
  height: number;
  stageAspect?: string;
  pad?: number;
  fallback?: ReactNode;
}) {
  const ratio = Math.max(0.2, Math.min(5, width / height));
  const wide = ratio >= 1;
  return (
    <div
      className="relative flex w-full items-center justify-center overflow-hidden"
      style={{
        aspectRatio: stageAspect,
        padding: pad,
        background:
          'radial-gradient(120% 90% at 50% 0%, rgba(0,245,255,0.07) 0%, rgba(0,245,255,0) 55%), linear-gradient(180deg, #121821 0%, #0b0f15 100%)',
      }}
    >
      {src ? (
        <div
          className="relative overflow-hidden"
          style={{
            aspectRatio: `${ratio}`,
            width: wide ? '100%' : undefined,
            height: wide ? undefined : '100%',
            maxWidth: '100%',
            maxHeight: '100%',
            borderRadius: 4,
            background: '#ffffff',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 10px 24px -6px rgba(0,0,0,0.75), 0 2px 6px rgba(0,0,0,0.5)',
          }}
        >
          <img
            src={src}
            alt=""
            draggable={false}
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
            style={{ imageRendering: 'auto' }}
            onError={(event) => { event.currentTarget.style.display = 'none'; }}
          />
        </div>
      ) : (
        fallback
      )}
      <div className="pointer-events-none absolute inset-0" style={{ boxShadow: 'inset 0 -1px 0 rgba(255,255,255,0.04)' }} />
    </div>
  );
}

export function ProjectCard({
  project,
  onOpen,
  menu,
  disabled,
}: {
  project: Project;
  onOpen: () => void;
  /** Rendered in the bottom-right corner (e.g. an actions menu). */
  menu?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={`group relative min-w-0 overflow-hidden rounded-2xl ${cardHover}`} style={panelStyle} data-testid={`project-card-${project.id}`}>
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className="block w-full text-left active:opacity-80 disabled:opacity-60"
        aria-label={`Open ${project.name}`}
      >
        <ArtboardStage
          src={project.thumbnail || undefined}
          width={project.canvasWidth}
          height={project.canvasHeight}
          fallback={<ImageIcon size={26} style={{ color: HOME_COLORS.muted, opacity: 0.45 }} />}
        />
        <div className="px-3.5 pb-3.5 pt-3 pr-11" style={{ borderTop: `1px solid ${HOME_COLORS.hairline}` }}>
          <p className="truncate text-[13px] font-medium leading-tight" style={{ color: HOME_COLORS.text }}>{project.name}</p>
          <p className="mt-1 truncate text-[11px] tabular-nums" style={{ color: HOME_COLORS.muted }}>
            {project.canvasWidth} × {project.canvasHeight} · {formatUpdated(project.updatedAt)}
          </p>
        </div>
      </button>
      {menu && <div className="absolute bottom-2 right-1.5">{menu}</div>}
    </div>
  );
}

export function TemplateCard({
  template,
  onUse,
  disabled,
}: {
  template: StarterTemplate;
  onUse: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onUse}
      disabled={disabled}
      className={`min-w-0 overflow-hidden rounded-2xl text-left active:scale-[0.98] disabled:opacity-60 ${cardHover}`}
      style={panelStyle}
      data-testid={`template-card-${template.id}`}
      aria-label={`Use template ${template.name}`}
    >
      <ArtboardStage
        src={templatePreviewDataUrl(template)}
        width={template.width}
        height={template.height}
        stageAspect="1 / 1"
        pad={16}
      />
      <div className="px-3.5 pb-3.5 pt-3" style={{ borderTop: `1px solid ${HOME_COLORS.hairline}` }}>
        <p className="truncate text-[13px] font-medium leading-tight" style={{ color: HOME_COLORS.text }}>{template.name}</p>
        <p className="mt-1 truncate text-[11px] tabular-nums" style={{ color: HOME_COLORS.muted }}>
          {template.width} × {template.height} px
        </p>
      </div>
    </button>
  );
}
