import { useMemo } from 'react';
import { Clock, Download, Layers, LayoutGrid, type LucideIcon } from 'lucide-react';
import type { Project } from '@/hooks/useProjects';
import { loadActivity } from '@/lib/activity';
import { readStoredPages } from '@/lib/pages';
import { HOME_COLORS, formatUpdated, panelStyle } from '../shared';
import { insetStyle } from './ui';

const DAY = 86_400_000;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function Tile({ icon: Icon, label, value, small, testId }: { icon: LucideIcon; label: string; value: string; small?: boolean; testId: string }) {
  return (
    <div
      className="relative min-w-0 overflow-hidden rounded-2xl p-3.5"
      style={{ ...insetStyle, background: `linear-gradient(180deg, rgba(0,245,255,0.045) 0%, rgba(0,245,255,0) 70%), ${HOME_COLORS.inset}` }}
    >
      <div className="flex items-center gap-1.5" style={{ color: HOME_COLORS.accent }}>
        <Icon size={13} />
        <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: HOME_COLORS.muted }}>{label}</span>
      </div>
      <p
        className={`mt-2.5 truncate font-semibold tabular-nums leading-none tracking-tight ${small ? 'text-[19px] pt-[5px]' : 'text-[28px]'}`}
        style={{ color: HOME_COLORS.text }}
        data-testid={testId}
      >
        {value}
      </p>
    </div>
  );
}

/** Live numbers from the saved library plus local export activity. */
export default function StatsCard({ projects }: { projects: Project[] }) {
  const activity = useMemo(() => loadActivity(), []);

  const { pages, lastActive, week, weekTotal } = useMemo(() => {
    let pageCount = 0;
    let newest = 0;
    for (const project of projects) {
      pageCount += readStoredPages(project.canvasJSON)?.pages.length ?? 1;
      if (project.updatedAt > newest) newest = project.updatedAt;
    }
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => {
      const start = startOfToday.getTime() - (6 - i) * DAY;
      return { start, label: WEEKDAYS[new Date(start).getDay()], count: 0 };
    });
    for (const project of projects) {
      const slot = days.findIndex((d) => project.updatedAt >= d.start && project.updatedAt < d.start + DAY);
      if (slot >= 0) days[slot].count += 1;
    }
    return {
      pages: pageCount,
      lastActive: Math.max(newest, activity.lastExportAt),
      week: days,
      weekTotal: days.reduce((sum, d) => sum + d.count, 0),
    };
  }, [projects, activity]);

  const peak = Math.max(1, ...week.map((d) => d.count));

  return (
    <section className="relative min-w-0 overflow-hidden rounded-[20px] p-5" style={panelStyle} data-testid="settings-stats">
      <div className="pointer-events-none absolute inset-x-6 top-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(0,245,255,0.38), transparent)' }} />
      <header className="mb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight tracking-tight" style={{ color: HOME_COLORS.text }}>Studio Stats</h2>
          <p className="mt-0.5 text-[11.5px]" style={{ color: HOME_COLORS.muted }}>Live from your saved work on this device</p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Tile icon={LayoutGrid} label="Designs" value={String(projects.length)} testId="stat-designs" />
        <Tile icon={Layers} label="Pages" value={String(pages)} testId="stat-pages" />
        <Tile icon={Download} label="Exports" value={String(activity.exports)} testId="stat-exports" />
        <Tile icon={Clock} label="Last active" value={lastActive ? formatUpdated(lastActive) : '—'} small testId="stat-last-active" />
      </div>

      <div className="mt-4 rounded-2xl p-3.5" style={insetStyle}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <p className="text-[11.5px] font-medium" style={{ color: HOME_COLORS.text }}>Designs edited · last 7 days</p>
          <p className="text-[11.5px] tabular-nums" style={{ color: HOME_COLORS.muted }}>{weekTotal}</p>
        </div>
        <div className="flex h-[52px] items-end gap-1.5" aria-hidden="true">
          {week.map((day, i) => (
            <div key={day.start} className="flex h-full flex-1 flex-col justify-end">
              <div
                className="w-full rounded-[5px]"
                style={{
                  height: day.count ? `${Math.max(14, (day.count / peak) * 100)}%` : 3,
                  background: day.count
                    ? `linear-gradient(180deg, ${HOME_COLORS.accent} 0%, rgba(0,245,255,0.35) 100%)`
                    : 'rgba(255,255,255,0.07)',
                  boxShadow: day.count && i === week.length - 1 ? '0 0 12px -2px rgba(0,245,255,0.6)' : undefined,
                }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-1.5" aria-hidden="true">
          {week.map((day) => (
            <span key={day.start} className="flex-1 text-center text-[10px]" style={{ color: HOME_COLORS.muted }}>{day.label}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
