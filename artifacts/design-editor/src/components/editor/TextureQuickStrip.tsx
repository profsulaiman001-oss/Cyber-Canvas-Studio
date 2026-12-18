import { useState } from 'react';
import { ChevronDown, ChevronUp, Grip } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import TextureStudio, { type TextureStudioProps } from './TextureStudio';

export type TextureQuickStripProps = Omit<TextureStudioProps, 'docked'> & {
  /**
   * Desktop right dock: show the full Texture Studio immediately (presets, upload,
   * Blend Strength, Scale, Blend Mode) with no collapse chevron or compact pill.
   * Leave unset on mobile / compact layouts, where the capsule + chevron is kept.
   */
  alwaysExpanded?: boolean;
};

/**
 * Texture quick-strip.
 *
 * Same capsule container as the 3D, Opacity and Typography quick-strips (same
 * outer positioning wrapper so the desktop right dock's `.dock-flow` rule
 * flattens it into the dock, same border / surface / glow / padding):
 *   [texture pill] ── blend strength slider ── NN% ── [expand chevron]
 * The chevron opens the full Texture Studio directly above the capsule.
 *
 * With `alwaysExpanded` (desktop right dock) the capsule is skipped and the full
 * studio is rendered straight away inside the same dock-flattened wrapper.
 */
export default function TextureQuickStrip({ alwaysExpanded = false, ...props }: TextureQuickStripProps) {
  const [expanded, setExpanded] = useState(false);
  const hasTexture = props.textureKey !== null;
  const disabled = !props.hasSelection || !hasTexture;
  const strength = Number.isFinite(props.strength) ? Math.max(0, Math.min(100, Math.round(props.strength))) : 0;

  if (alwaysExpanded) {
    return (
      <div
        className="dock-reset absolute bottom-full left-0 right-0 z-[9999] mx-auto mb-2 w-[min(720px,calc(100vw-20px))]"
        data-testid="texture-quick-strip"
      >
        <TextureStudio {...props} docked />
      </div>
    );
  }

  return (
    <div
      className="dock-reset absolute bottom-full left-0 right-0 z-[9999] mx-auto mb-2 w-[min(720px,calc(100vw-20px))]"
      data-testid="texture-quick-strip"
    >
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ${expanded ? 'mb-2 max-h-[min(72vh,650px)] opacity-100' : 'pointer-events-none max-h-0 opacity-0'}`}
        aria-hidden={!expanded}
      >
        {expanded && <TextureStudio {...props} />}
      </div>

      <div
        className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{
          background: '#11141A',
          borderColor: 'rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
        data-testid="texture-compact-pill"
      >
        <div
          className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary"
          title={hasTexture ? 'Texture' : 'Texture — open the studio to pick one'}
          role="img"
          aria-label="Texture"
        >
          <Grip size={14} aria-hidden="true" />
        </div>

        <div className="min-w-0 w-full flex-1 px-1">
          <Slider
            min={0}
            max={100}
            step={1}
            value={[strength]}
            onValueChange={([next]) => props.onStrengthChange(next)}
            onValueCommit={() => props.onStrengthCommit()}
            disabled={disabled}
            className="w-full py-1"
            aria-label="Texture blend strength"
          />
        </div>

        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary"
          aria-live="off"
          data-testid="texture-value"
        >
          {strength}%
        </span>

        <button
          type="button"
          onClick={() => setExpanded((wasExpanded) => !wasExpanded)}
          aria-expanded={expanded}
          aria-controls="texture-studio"
          aria-label={expanded ? 'Collapse Texture Studio' : 'Open Texture Studio'}
          data-testid="texture-expand"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
