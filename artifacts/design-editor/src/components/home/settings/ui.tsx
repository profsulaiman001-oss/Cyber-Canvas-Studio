import type { CSSProperties, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { HOME_COLORS, panelStyle } from '../shared';

/** Hairline-bordered inset well used for controls and read-outs. */
export const insetStyle: CSSProperties = {
  background: HOME_COLORS.inset,
  border: `1px solid ${HOME_COLORS.hairline}`,
  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.35)',
};

/** A layered glass card with a cyan hairline highlight and an icon-chip header. */
export function SettingsCard({
  icon: Icon,
  title,
  description,
  children,
  testId,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="relative min-w-0 overflow-hidden rounded-[20px] p-5" style={panelStyle} data-testid={testId}>
      <div
        className="pointer-events-none absolute inset-x-6 top-0 h-px"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(0,245,255,0.38), transparent)' }}
      />
      <header className="mb-5 flex items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ background: 'rgba(0,245,255,0.08)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.2)', color: HOME_COLORS.accent }}
        >
          <Icon size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight tracking-tight" style={{ color: HOME_COLORS.text }}>{title}</h2>
          {description && <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: HOME_COLORS.muted }}>{description}</p>}
        </div>
      </header>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Label (and hint) stacked above a full-width control, so nothing ever clips. */
export function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id?: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-2.5">
        <p id={id} className="text-[13px] font-medium leading-tight" style={{ color: HOME_COLORS.text }}>{label}</p>
        {hint && <p className="mt-1 text-[11.5px] leading-snug" style={{ color: HOME_COLORS.muted }}>{hint}</p>}
      </div>
      {children}
    </div>
  );
}

export function Divider() {
  return <div className="h-px w-full" style={{ background: HOME_COLORS.hairline }} />;
}

/** Equal-width segmented control that spans the card; labels are never truncated. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  columns,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
  columns?: number;
}) {
  return (
    <div
      className="grid gap-1 rounded-xl p-1"
      style={{ ...insetStyle, gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
      role="group"
      aria-label={label}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => { if (!active) { onChange(option.value); haptic('light'); } }}
            className="min-h-[40px] whitespace-nowrap rounded-lg px-1.5 text-[12.5px] font-medium transition-[background,color,box-shadow] duration-150"
            style={{
              background: active ? 'linear-gradient(180deg, rgba(0,245,255,0.20) 0%, rgba(0,245,255,0.11) 100%)' : 'transparent',
              color: active ? HOME_COLORS.accent : '#b6c1d1',
              boxShadow: active ? 'inset 0 0 0 1px rgba(0,245,255,0.34), 0 0 14px -6px rgba(0,245,255,0.55)' : undefined,
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Label + description on the left, a switch on the right. */
export function ToggleRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium leading-tight" style={{ color: HOME_COLORS.text }}>{label}</p>
        {hint && <p className="mt-1 text-[11.5px] leading-snug" style={{ color: HOME_COLORS.muted }}>{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Full-width action button with an icon and an optional one-line caption. */
export function ActionButton({
  icon: Icon,
  label,
  caption,
  onClick,
  disabled,
  tone = 'default',
  busy,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  caption?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  busy?: boolean;
  testId?: string;
}) {
  const danger = tone === 'danger';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      data-testid={testId}
      className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-[background,border-color,transform] duration-150 active:scale-[0.99] disabled:opacity-45 md:hover:bg-white/[0.04]"
      style={{
        background: 'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 100%)',
        border: `1px solid ${danger ? 'rgba(239,68,68,0.28)' : HOME_COLORS.borderSoft}`,
      }}
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
        style={{
          background: danger ? 'rgba(239,68,68,0.09)' : 'rgba(0,245,255,0.07)',
          color: danger ? '#f87171' : HOME_COLORS.accent,
        }}
      >
        <Icon size={16} className={busy ? 'animate-pulse' : undefined} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium leading-tight" style={{ color: danger ? '#f87171' : HOME_COLORS.text }}>{label}</span>
        {caption && <span className="mt-0.5 block text-[11.5px] leading-snug" style={{ color: HOME_COLORS.muted }}>{caption}</span>}
      </span>
    </button>
  );
}
