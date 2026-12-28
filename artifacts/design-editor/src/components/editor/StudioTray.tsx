import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, X, type LucideIcon } from 'lucide-react';
import DockableTray, { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import { useDock } from '@/components/layout/DockContext';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

/** Shared shell for the Gradient and Retouch studios: the same dark-obsidian
 *  card + compact bar as the Shadows / Texture / 3D Extrusion studios. */

export interface StudioParam {
  key: string;
  label: string;
  Icon: LucideIcon;
  min: number;
  max: number;
  unit: string;
  value: number;
  onChange: (value: number) => void;
}

export function StudioSlider({ label, value, min, max, unit, onChange }: StudioParam) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <Label className="min-w-0 truncate text-[11px] text-muted-foreground">{label}</Label>
        <span className="min-w-[42px] shrink-0 text-right font-mono text-[11px] tabular-nums text-primary">{value}{unit}</span>
      </div>
      <Slider min={min} max={max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} className="w-full py-1" aria-label={label} />
    </div>
  );
}

export function StudioTabs<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { id: T; label: string; title?: string; Icon?: LucideIcon }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex min-w-0" role="group" aria-label={label}>
      {options.map(({ id, label: text, title, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          aria-label={title ?? text}
          title={title ?? text}
          onClick={() => onChange(id)}
          className={cn(
            'flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-1 py-2 text-[10px] font-semibold leading-none transition-colors',
            value === id
              ? 'border-primary text-primary [text-shadow:0_0_8px_rgba(0,245,255,0.55)]'
              : 'border-transparent text-muted-foreground hover:bg-white/[0.03] hover:text-foreground',
          )}
        >
          {Icon && <Icon size={14} className="shrink-0" aria-hidden="true" />}
          {text}
        </button>
      ))}
    </div>
  );
}

export const studioAction = 'rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-[11px] text-primary hover:bg-primary/20';

interface StudioTrayProps {
  name: 'Gradient' | 'Retouch';
  Icon: LucideIcon;
  testId: string;
  onClose: () => void;
  /** Sliders offered in the compact bar for the active sub-tool. */
  params: StudioParam[];
  /** Compact bar content for sub-tools that have no slider. */
  barFallback?: ReactNode;
  /** Forces the studio open, e.g. while a "Rasterize layer" action is waiting. */
  needsAttention: boolean;
  children: ReactNode;
}

export default function StudioTray({ name, Icon, testId, onClose, params, barFallback, needsAttention, children }: StudioTrayProps) {
  const { docked } = useDock();
  const [open, setOpen] = useState(true);
  const [paramKey, setParamKey] = useState('');
  useEffect(() => { if (needsAttention) setOpen(true); }, [needsAttention]);
  const expanded = open || docked;
  const param = params.find((p) => p.key === paramKey) ?? params[0];

  return (
    <DockableTray floatingClassName={MINI_TRAY_FLOATING} data-testid={testId}>
      <div
        className={cn('overflow-hidden rounded-2xl transition-all duration-300', expanded ? 'mb-2 max-h-[45dvh] overflow-y-auto opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0')}
        style={{ background: '#11141A', border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent', boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none' }}
        aria-hidden={!expanded}
      >
        <div className="space-y-3 px-4 pb-4 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Icon size={14} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-primary">{name} Studio</span>
            </div>
            {/* The desktop dock has its own close button. */}
            {!docked && (
              <button type="button" aria-label={`Close ${name}`} title={`Close ${name}`} onClick={onClose} className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-white/5 hover:text-foreground">
                <X size={15} />
              </button>
            )}
          </div>
          {children}
        </div>
      </div>

      <div
        className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{ background: '#11141A', backdropFilter: 'blur(18px)', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
        data-testid={`${testId}-compact-bar`}
      >
        {param ? <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`${name} parameter: ${param.label}`} title={param.label} className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <param.Icon size={14} aria-hidden="true" />
                <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} className="z-[10001] w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">{name} parameter</DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-white/10" />
              <DropdownMenuRadioGroup value={param.key} onValueChange={setParamKey}>
                {params.map((p) => (
                  <DropdownMenuRadioItem key={p.key} value={p.key} className="gap-2 text-xs data-[state=checked]:text-primary">
                    <p.Icon size={14} className="text-primary" aria-hidden="true" />
                    <span>{p.label}</span>
                    <span className="ml-auto font-mono text-[10px] tabular-nums">{p.value}{p.unit}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="min-w-0 flex-1 px-1">
            <Slider key={param.key} min={param.min} max={param.max} step={1} value={[param.value]} onValueChange={([v]) => param.onChange(v)} className="w-full py-1" aria-label={`${name} ${param.label}`} />
          </div>
          <span className="min-w-[42px] shrink-0 text-right font-mono text-[10px] tabular-nums text-primary">{param.value}{param.unit}</span>
        </> : <div className="min-w-0 flex-1">{barFallback}</div>}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-dock-toggle="true"
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${name} Studio` : `Open ${name} Studio`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
