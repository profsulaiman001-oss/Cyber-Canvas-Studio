import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { HOME_COLORS, linkCard } from './shared';

/** A titled card on the Link hub. */
export default function LinkSection({ id, icon: Icon, title, hint, children }: {
  id: string; icon: LucideIcon; title: string; hint: string; children: ReactNode;
}) {
  return (
    <section className="space-y-3.5 rounded-3xl p-4" style={linkCard} aria-labelledby={`link-${id}-title`} data-testid={`link-section-${id}`}>
      <div className="flex items-center gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: 'rgba(0,245,255,0.07)', color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.18)' }}>
          <Icon size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={`link-${id}-title`} className="text-[15px] font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>{title}</h2>
          <p className="text-[11.5px]" style={{ color: HOME_COLORS.muted }}>{hint}</p>
        </div>
      </div>
      {children}
    </section>
  );
}
