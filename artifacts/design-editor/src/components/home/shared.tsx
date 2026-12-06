import type { ReactNode } from 'react';
import { ChevronRight, ImageIcon } from 'lucide-react';
import type { Project } from '@/hooks/useProjects';
import { templatePreviewDataUrl, type StarterTemplate } from '@/data/templates';

export const HOME_COLORS = {
  bg: '#0d1117',
  panel: '#11141A',
  panelRaised: '#161B22',
  border: 'rgba(0,245,255,0.12)',
  borderSoft: 'rgba(255,255,255,0.07)',
  accent: '#00F5FF',
  accentAlt: '#00f2fe',
  muted: '#9AA7B8',
} as const;

export type HomeTab = 'home' | 'templates' | 'recents' | 'settings';

export const panelStyle = {
  background: HOME_COLORS.panel,
  border: `1px solid ${HOME_COLORS.border}`,
} as const;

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
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-sm font-semibold tracking-wide text-foreground/90">{title}</h2>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="flex min-h-[32px] items-center gap-0.5 rounded-md px-1 text-xs font-medium"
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
      className="flex flex-col items-center justify-center rounded-2xl px-6 py-10 text-center"
      style={{ ...panelStyle, borderStyle: 'dashed' }}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full" style={{ background: 'rgba(0,245,255,0.08)', color: HOME_COLORS.accent }}>
        {icon}
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-xs" style={{ color: HOME_COLORS.muted }}>{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const thumbBox = {
  aspectRatio: '4 / 3',
  background: 'repeating-conic-gradient(#12161d 0% 25%, #0f1319 0% 50%) 50% / 16px 16px',
} as const;

export function ProjectCard({
  project,
  onOpen,
  menu,
  disabled,
}: {
  project: Project;
  onOpen: () => void;
  /** Rendered in the top-right corner (e.g. an actions menu). */
  menu?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl" style={panelStyle} data-testid={`project-card-${project.id}`}>
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className="block w-full text-left transition-opacity active:opacity-80 disabled:opacity-60"
        aria-label={`Open ${project.name}`}
      >
        <div className="flex w-full items-center justify-center overflow-hidden" style={thumbBox}>
          {project.thumbnail ? (
            <img
              src={project.thumbnail}
              alt=""
              draggable={false}
              className="h-full w-full object-contain"
              onError={(event) => { event.currentTarget.style.display = 'none'; }}
            />
          ) : (
            <ImageIcon size={28} style={{ color: HOME_COLORS.muted, opacity: 0.5 }} />
          )}
        </div>
        <div className="px-3 pb-3 pt-2.5 pr-10">
          <p className="truncate text-sm font-medium text-foreground">{project.name}</p>
          <p className="mt-0.5 truncate text-[11px]" style={{ color: HOME_COLORS.muted }}>
            {project.canvasWidth} × {project.canvasHeight} px · {formatUpdated(project.updatedAt)}
          </p>
        </div>
      </button>
      {menu && <div className="absolute bottom-1.5 right-1.5">{menu}</div>}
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
      className="min-w-0 overflow-hidden rounded-2xl text-left transition-transform active:scale-[0.98] disabled:opacity-60"
      style={panelStyle}
      data-testid={`template-card-${template.id}`}
      aria-label={`Use template ${template.name}`}
    >
      <div className="flex w-full items-center justify-center overflow-hidden p-3" style={{ aspectRatio: '1 / 1', background: '#0B0E13' }}>
        <img
          src={templatePreviewDataUrl(template)}
          alt=""
          draggable={false}
          className="max-h-full max-w-full rounded-md object-contain shadow-lg"
        />
      </div>
      <div className="px-3 pb-3 pt-2">
        <p className="truncate text-sm font-medium text-foreground">{template.name}</p>
        <p className="mt-0.5 truncate text-[11px]" style={{ color: HOME_COLORS.muted }}>
          {template.width} × {template.height} px
        </p>
      </div>
    </button>
  );
}
