import { Droplet } from 'lucide-react';
import { Slider } from '@/components/ui/slider';

export interface OpacityQuickStripProps {
  /** Opacity as a whole percentage, 0–100. */
  value: number;
  /** Fired live while dragging / using the keyboard. */
  onChange: (value: number) => void;
  disabled?: boolean;
}

/**
 * Single-value quick-strip for Opacity.
 *
 * Shares the exact capsule container used by the 3D Extrusion and Typography
 * quick-strips (same outer positioning wrapper so the desktop right dock's
 * `.dock-flow` rule flattens it, same border / surface / glow / padding), but
 * has no parameter dropdown, chevron or expand button because Opacity only
 * controls one value.
 */
export default function OpacityQuickStrip({ value, onChange, disabled = false }: OpacityQuickStripProps) {
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 100;

  return (
    <div
      className="dock-reset absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="opacity-panel"
    >
      <div
        className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{
          background: '#11141A',
          borderColor: 'rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
        data-testid="opacity-compact-pill"
      >
        <div
          className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary"
          title="Opacity"
          role="img"
          aria-label="Opacity"
        >
          <Droplet size={14} aria-hidden="true" />
        </div>

        <div className="min-w-0 w-full flex-1 px-1">
          <Slider
            min={0}
            max={100}
            step={1}
            value={[safeValue]}
            onValueChange={([next]) => onChange(next)}
            disabled={disabled}
            className="w-full py-1"
            aria-label="Opacity"
          />
        </div>

        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary"
          aria-live="off"
          data-testid="opacity-value"
        >
          {safeValue}%
        </span>
      </div>
    </div>
  );
}
