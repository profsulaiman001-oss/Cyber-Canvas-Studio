import { useId } from 'react';
import { Type } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export type TypographyParameter = 'fontSize' | 'letterSpacing' | 'lineHeight' | 'wordSpacing';
export type TypographyTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize';

export interface TypographyValues {
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  wordSpacing: number;
}

export interface TypographyStudioProps extends TypographyValues {
  hasTextSelection: boolean;
  textTransform: TypographyTransform;
  onFontSizeChange: (value: number) => void;
  onLetterSpacingChange: (value: number) => void;
  onLineHeightChange: (value: number) => void;
  onWordSpacingChange: (value: number) => void;
  onTextTransformChange: (transform: TypographyTransform) => void;
  className?: string;
}

const PARAMS: Array<{
  key: TypographyParameter;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  format?: (value: number) => string;
}> = [
  { key: 'fontSize', label: 'Font Size', min: 8, max: 300, step: 1, unit: 'px' },
  { key: 'letterSpacing', label: 'Letter Spacing', min: -50, max: 200, step: 1, unit: 'px' },
  { key: 'lineHeight', label: 'Line Height', min: 0.5, max: 4, step: 0.05, unit: '×', format: (value) => value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') },
  { key: 'wordSpacing', label: 'Word Spacing', min: -50, max: 200, step: 1, unit: 'px' },
];

function displayValue(value: number, format?: (value: number) => string) {
  return format ? format(value) : String(Math.round(value * 100) / 100);
}

export default function TypographyStudio(props: TypographyStudioProps) {
  const titleId = useId();
  const disabled = !props.hasTextSelection;

  const updateParameter = (key: TypographyParameter, value: number) => {
    if (disabled) return;
    switch (key) {
      case 'fontSize': props.onFontSizeChange(value); break;
      case 'letterSpacing': props.onLetterSpacingChange(value); break;
      case 'lineHeight': props.onLineHeightChange(value); break;
      case 'wordSpacing': props.onWordSpacingChange(value); break;
    }
  };

  return (
    <section
      id="typography-studio"
      aria-labelledby={titleId}
      className={`flex max-h-[min(72vh,650px)] flex-col overflow-hidden rounded-2xl ${props.className || ''}`}
      style={{
        background: '#11141A',
        border: '1px solid rgba(0,245,255,0.25)',
        boxShadow: '0 -8px 30px rgba(0,0,0,0.45)',
      }}
      data-testid="typography-studio"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Type size={14} className="text-primary" aria-hidden="true" />
              <h2 id={titleId} className="text-xs font-semibold text-primary">Typography Studio</h2>
            </div>
            {!props.hasTextSelection && <span className="text-[10px] text-muted-foreground">Select a text object to edit</span>}
          </div>

          <fieldset disabled={disabled} className="min-w-0 space-y-3 disabled:opacity-45">
            <legend className="sr-only">Text formatting controls</legend>
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
              {PARAMS.map((param) => {
                const id = `typography-${param.key}`;
                const value = props[param.key];
                return (
                  <div key={param.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor={id} className="text-[11px] text-muted-foreground">{param.label}</Label>
                      <span className="font-mono text-[11px] text-primary">
                        {displayValue(value, param.format)}{param.unit}
                      </span>
                    </div>
                    <Slider
                      id={id}
                      aria-label={param.label}
                      min={param.min}
                      max={param.max}
                      step={param.step}
                      value={[value]}
                      onValueChange={([next]) => updateParameter(param.key, next)}
                      disabled={disabled}
                      className="py-1"
                    />
                  </div>
                );
              })}
            </div>

            <div className="border-t border-white/10 pt-3">
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Text Transform</Label>
                <ToggleGroup
                  type="single"
                  value={props.textTransform}
                  onValueChange={(value) => value && props.onTextTransformChange(value as TypographyTransform)}
                  aria-label="Text transform"
                  className="grid grid-cols-4 gap-1"
                >
                  <ToggleGroupItem value="none" className="h-8 min-w-0 border border-white/10 bg-white/[0.03] px-1.5 text-[10px] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-primary">As typed</ToggleGroupItem>
                  <ToggleGroupItem value="uppercase" className="h-8 min-w-0 border border-white/10 bg-white/[0.03] px-2 text-[10px] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-primary">UPPER</ToggleGroupItem>
                  <ToggleGroupItem value="lowercase" className="h-8 min-w-0 border border-white/10 bg-white/[0.03] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-primary">lower</ToggleGroupItem>
                  <ToggleGroupItem value="capitalize" className="h-8 min-w-0 border border-white/10 bg-white/[0.03] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-primary">Title</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    </section>
  );
}
