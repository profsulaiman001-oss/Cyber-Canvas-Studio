import { useState } from 'react';
import { ChevronDown, ChevronUp, Grip, Scaling } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import TextureStudio, { type TextureStudioProps } from './TextureStudio';

export type TextureQuickStripProps = Omit<TextureStudioProps, 'docked'> & {
  /**
   * Desktop right dock: show the full Texture Studio immediately (presets, upload,
   * Blend Strength, Scale, Blend Mode) with no collapse chevron or compact pill.
   * Leave unset on mobile / compact layouts, where the capsule + chevron is kept.
   */
  alwaysExpanded?: boolean;
};

type TextureParam = 'strength' | 'scale';

/** Compact-bar parameters. Bounds match the Texture Studio sliders. */
const PARAMS = {
  strength: { label: 'Blend Strength', icon: Grip, min: 0, max: 100, step: 1 },
  scale: { label: 'Scale', icon: Scaling, min: 10, max: 400, step: 5 },
} as const;

/**
 * Texture quick-strip.
 *
 * Same capsule container as the 3D, Opacity and Typography quick-strips (same
 * outer positioning wrapper so the desktop right dock's `.dock-flow` rule
 * flattens it into the dock, same border / surface / glow / padding):
 *   [parameter selector] ── parameter slider ── NN% ── [expand chevron]
 * The chevron opens the full Texture Studio directly above the capsule.
 *
 * With `alwaysExpanded` (desktop right dock) the capsule is skipped and the full
 * studio is rendered straight away inside the same dock-flattened wrapper.
 */
export default function TextureQuickStrip({ alwaysExpanded = false, ...props }: TextureQuickStripProps) {
  const [expanded, setExpanded] = useState(false);
  const hasTexture = props.textureKey !== null;
  const disabled = !props.hasSelection || !hasTexture;
  const [param, setParam] = useState<TextureParam>('strength');
  const control = PARAMS[param];
  const ParamIcon = control.icon;
  const raw = props[param];
  const value = Number.isFinite(raw) ? Math.max(control.min, Math.min(control.max, Math.round(raw))) : control.min;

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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={`Texture parameter: ${control.label}`}
              title={control.label}
              data-testid="texture-param-trigger"
            >
              <ParamIcon size={14} aria-hidden="true" />
              <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" sideOffset={8} className="z-[10001] w-52 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Texture parameter</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={param} onValueChange={(next) => setParam(next as TextureParam)}>
              {(Object.keys(PARAMS) as TextureParam[]).map((key) => {
                const ItemIcon = PARAMS[key].icon;
                return (
                  <DropdownMenuRadioItem key={key} value={key} className="gap-2 text-xs data-[state=checked]:text-primary">
                    <ItemIcon size={14} className="text-primary" aria-hidden="true" />
                    <span>{PARAMS[key].label}</span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="min-w-0 w-full flex-1 px-1">
          <Slider
            key={param}
            min={control.min}
            max={control.max}
            step={control.step}
            value={[value]}
            onValueChange={([next]) => (param === 'scale' ? props.onScaleChange : props.onStrengthChange)(next)}
            onValueCommit={() => (param === 'scale' ? props.onScaleCommit : props.onStrengthCommit)()}
            disabled={disabled}
            className="w-full py-1"
            aria-label={`Texture ${control.label.toLowerCase()}`}
          />
        </div>

        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary"
          aria-live="off"
          data-testid="texture-value"
        >
          {value}%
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
