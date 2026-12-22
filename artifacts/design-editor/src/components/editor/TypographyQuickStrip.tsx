import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Type } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { TypographyParameter, TypographyStudioProps } from './TypographyStudio';
import TypographyStudio from './TypographyStudio';
import TextEffectIcon from './TextEffectIcon';
import { NO_TEXT_EFFECT_ID, TEXT_EFFECT_CATEGORIES, TEXT_EFFECT_PRESETS } from '@/lib/textEffects';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';

interface ParameterConfig {
  key: TypographyParameter;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  format?: (value: number) => string;
}

const PARAMETERS: ParameterConfig[] = [
  { key: 'fontSize', label: 'Font Size', min: 8, max: 300, step: 1, unit: 'px' },
  { key: 'letterSpacing', label: 'Letter Spacing', min: -50, max: 200, step: 1, unit: 'px' },
  { key: 'lineHeight', label: 'Line Height', min: 0.5, max: 4, step: 0.05, unit: '×', format: (value) => value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') },
  { key: 'wordSpacing', label: 'Word Spacing', min: -50, max: 200, step: 1, unit: 'px' },
  // Range, label and unit of the curve control follow the active curve mode.
  { key: 'curve', label: 'Curve', min: 0, max: 360, step: 1, unit: '°' },
];

function getParameterConfig(key: TypographyParameter, curve: TypographyStudioProps['curve']): ParameterConfig {
  const base = PARAMETERS.find((parameter) => parameter.key === key) || PARAMETERS[0];
  if (key !== 'curve') return base;
  if (curve.mode === 'circle') return { ...base, label: 'Curve · Radius', min: 50, max: 400, unit: '%' };
  if (curve.mode === 'wave') return { ...base, label: 'Curve · Wave Height', min: 0, max: 150, unit: 'px' };
  return { ...base, label: 'Curve · Bend' };
}

function readParameter(props: TypographyStudioProps, key: TypographyParameter): number {
  if (key !== 'curve') return props[key];
  if (props.curve.mode === 'circle') return props.curve.radius;
  if (props.curve.mode === 'wave') return props.curve.amplitude;
  return props.curve.bend;
}

export interface TypographyQuickStripProps extends TypographyStudioProps {
  defaultParameter?: TypographyParameter;
}

function formatValue(value: number, config: ParameterConfig) {
  return config.format ? config.format(value) : String(Math.round(value * 100) / 100);
}

export default function TypographyQuickStrip(props: TypographyQuickStripProps) {
  const [activeParameter, setActiveParameter] = useState<TypographyParameter>(props.defaultParameter || 'fontSize');
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  // Memoised so the draft-sync effect below only runs when the control really changes.
  const activeControl = useMemo(() => getParameterConfig(activeParameter, props.curve), [activeParameter, props.curve]);
  const currentValue = readParameter(props, activeParameter);
  const [valueDraft, setValueDraft] = useState(formatValue(currentValue, activeControl));

  useEffect(() => {
    setValueDraft(formatValue(currentValue, activeControl));
  }, [activeControl, currentValue]);

  const setValue = (next: number) => {
    if (!props.hasTextSelection || !Number.isFinite(next)) return;
    switch (activeParameter) {
      case 'fontSize': props.onFontSizeChange(next); break;
      case 'letterSpacing': props.onLetterSpacingChange(next); break;
      case 'lineHeight': props.onLineHeightChange(next); break;
      case 'wordSpacing': props.onWordSpacingChange(next); break;
      case 'curve': {
        // Moving the curve slider on straight text switches it to an Arc.
        const mode = props.curve.mode === 'none' ? 'arc' : props.curve.mode;
        if (mode === 'circle') props.onCurveChange({ mode, radius: next });
        else if (mode === 'wave') props.onCurveChange({ mode, amplitude: next });
        else props.onCurveChange({ mode, bend: next });
        break;
      }
    }
  };

  return (
    <DockableTray floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2" data-testid="typography-quick-strip">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ${expanded ? 'mb-2 max-h-[min(72vh,650px)] opacity-100' : 'pointer-events-none max-h-0 opacity-0'}`}
        aria-hidden={!expanded}
      >
        {expanded && <TypographyStudio {...props} />}
      </div>

      <div
        className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{
          background: '#11141A',
          borderColor: 'rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={!props.hasTextSelection}
              className="flex h-8 w-12 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={`Typography parameter: ${activeControl.label}`}
              title={activeControl.label}
            >
              <Type size={15} aria-hidden="true" />
              <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} collisionPadding={8} className="w-max min-w-0 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="px-2 py-1 text-[10px] uppercase tracking-wider text-cyan-300">Typography parameter</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={activeParameter} onValueChange={(value) => setActiveParameter(value as TypographyParameter)}>
              {PARAMETERS.map((parameter) => (
                <DropdownMenuRadioItem key={parameter.key} value={parameter.key} className="min-h-8 py-1 pl-7 pr-2 text-xs data-[state=checked]:text-primary">
                  {getParameterConfig(parameter.key, props.curve).label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={!props.hasTextSelection}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 ${props.activeEffectId ? 'border-primary/60 bg-primary/10 text-primary' : 'border-white/10 bg-white/[0.04] text-primary'}`}
              aria-label="Text effects"
              title="Text effects"
              data-testid="typography-effects-trigger"
            >
              <TextEffectIcon size={16} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="max-h-[60vh] w-60 overflow-y-auto border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuItem onSelect={() => props.onApplyEffect(NO_TEXT_EFFECT_ID)} className="min-h-10 text-xs">
              Reset / None
            </DropdownMenuItem>
            {TEXT_EFFECT_CATEGORIES.map((category) => (
              <div key={category.id}>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">{category.label}</DropdownMenuLabel>
                {TEXT_EFFECT_PRESETS.filter((preset) => preset.category === category.id).map((preset) => (
                  <DropdownMenuItem
                    key={preset.id}
                    onSelect={() => props.onApplyEffect(preset.id)}
                    className={`min-h-10 text-xs ${props.activeEffectId === preset.id ? 'text-primary' : ''}`}
                  >
                    {preset.label}
                  </DropdownMenuItem>
                ))}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="min-w-0 flex-1 px-1">
          <Slider
            aria-label={activeControl.label}
            min={activeControl.min}
            max={activeControl.max}
            step={activeControl.step}
            value={[currentValue]}
            onValueChange={([value]) => setValue(value)}
            disabled={!props.hasTextSelection}
            className="w-full py-1"
          />
        </div>

        <label className="flex h-8 min-w-[64px] shrink-0 items-center justify-end gap-1 rounded-lg border border-white/10 bg-white/[0.035] px-2 focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/40">
          <span className="sr-only">{activeControl.label} value</span>
          <input
            type="number"
            value={valueDraft}
            min={activeControl.min}
            max={activeControl.max}
            step={activeControl.step}
            disabled={!props.hasTextSelection}
            aria-label={`${activeControl.label} value`}
            onChange={(event) => {
              const nextDraft = event.currentTarget.value;
              setValueDraft(nextDraft);
              if (nextDraft.trim() !== '') setValue(Number(nextDraft));
            }}
            onBlur={() => setValueDraft(formatValue(currentValue, activeControl))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            className="w-full min-w-0 bg-transparent text-right font-mono text-[11px] text-primary outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <span className="shrink-0 font-mono text-[10px] text-primary/70" aria-hidden="true">{activeControl.unit}</span>
        </label>

        <button
          type="button"
          onClick={() => setExpanded((wasExpanded) => !wasExpanded)}
          aria-expanded={expanded}
          aria-controls="typography-studio"
          data-dock-toggle="true"
          aria-label={expanded ? 'Collapse typography controls' : 'Expand typography controls'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
      </div>
    </DockableTray>
  );
}
