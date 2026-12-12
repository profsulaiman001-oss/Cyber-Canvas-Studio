import { useId } from 'react';
import { Sparkles, Type, Waypoints } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { TextCurveConfig, TextCurveMode } from '@/types/canvas';
import {
  NO_TEXT_EFFECT_ID,
  TEXT_EFFECT_CATEGORIES,
  TEXT_EFFECT_PRESETS,
} from '@/lib/textEffects';

export type NumericTypographyParameter = 'fontSize' | 'letterSpacing' | 'lineHeight' | 'wordSpacing';
export type TypographyParameter = NumericTypographyParameter | 'curve';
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
  curve: TextCurveConfig;
  /** Id of the applied Text Effect preset, or null for clean flat text. */
  activeEffectId: string | null;
  onFontSizeChange: (value: number) => void;
  onLetterSpacingChange: (value: number) => void;
  onLineHeightChange: (value: number) => void;
  onWordSpacingChange: (value: number) => void;
  onTextTransformChange: (transform: TypographyTransform) => void;
  onCurveChange: (patch: Partial<TextCurveConfig>) => void;
  /** `none` (NO_TEXT_EFFECT_ID) strips every effect back to flat text. */
  onApplyEffect: (presetId: string) => void;
  className?: string;
}

const PARAMS: Array<{
  key: NumericTypographyParameter;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  format?: (value: number) => string;
}> = [
  { key: 'fontSize', label: 'Font Size', min: 8, max: 300, step: 1, unit: 'px' },
  { key: 'letterSpacing', label: 'Tracking', min: -50, max: 200, step: 1, unit: 'px' },
  { key: 'lineHeight', label: 'Leading', min: 0.5, max: 4, step: 0.05, unit: '×', format: (value) => value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') },
  { key: 'wordSpacing', label: 'Word Spacing', min: -50, max: 200, step: 1, unit: 'px' },
];

const CURVE_MODES: Array<{ value: TextCurveMode; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'arc', label: 'Arc' },
  { value: 'circle', label: 'Circle' },
  { value: 'wave', label: 'Wave' },
];

function displayValue(value: number, format?: (value: number) => string) {
  return format ? format(value) : String(Math.round(value * 100) / 100);
}

const toggleItemClass =
  'h-8 min-w-0 border border-white/10 bg-white/[0.03] px-1.5 text-[10px] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-primary';

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-primary" aria-hidden="true">{icon}</span>
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-primary">{children}</h3>
    </div>
  );
}

function CurveSlider({
  label, value, min, max, step = 1, unit, disabled, onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-[11px] text-muted-foreground">{label}</Label>
        <span className="font-mono text-[11px] text-primary">{Math.round(value * 100) / 100}{unit}</span>
      </div>
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
        disabled={disabled}
        className="py-1"
      />
    </div>
  );
}

export default function TypographyStudio(props: TypographyStudioProps) {
  const titleId = useId();
  const disabled = !props.hasTextSelection;
  const { curve } = props;

  const updateParameter = (key: NumericTypographyParameter, value: number) => {
    if (disabled) return;
    switch (key) {
      case 'fontSize': props.onFontSizeChange(value); break;
      case 'letterSpacing': props.onLetterSpacingChange(value); break;
      case 'lineHeight': props.onLineHeightChange(value); break;
      case 'wordSpacing': props.onWordSpacingChange(value); break;
    }
  };

  const tileClass = (active: boolean) =>
    `group flex min-w-0 flex-col items-stretch gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 ${
      active
        ? 'border-primary/70 bg-primary/10'
        : 'border-white/10 bg-white/[0.035] hover:border-primary/40 hover:bg-primary/10'
    }`;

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
              <h2 id={titleId} className="text-xs font-semibold text-primary">Typography &amp; Text Effects</h2>
            </div>
            {!props.hasTextSelection && <span className="text-[10px] text-muted-foreground">Select a text object to edit</span>}
          </div>

          <fieldset disabled={disabled} className="min-w-0 space-y-4 disabled:opacity-45">
            <legend className="sr-only">Text formatting controls</legend>

            {/* ── PSD-style one-tap Text Effects ── */}
            <div className="space-y-2.5" data-testid="text-effects-section">
              <SectionTitle icon={<Sparkles size={13} />}>Text Effects</SectionTitle>
              <p className="text-[10px] leading-snug text-muted-foreground">
                One tap sets Color, Stroke, Shadow and 3D together. Fine-tune any of them afterwards in their own studios.
              </p>
              <button
                type="button"
                onClick={() => props.onApplyEffect(NO_TEXT_EFFECT_ID)}
                className={`${tileClass(props.activeEffectId === null)} w-full flex-row items-center justify-between`}
                aria-pressed={props.activeEffectId === null}
                data-testid="text-effect-none"
              >
                <span className="text-[11px] font-semibold text-foreground">Reset / None</span>
                <span className="text-[10px] text-muted-foreground">Clean flat text</span>
              </button>

              {TEXT_EFFECT_CATEGORIES.map((category) => (
                <div key={category.id} className="space-y-1.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{category.label}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TEXT_EFFECT_PRESETS.filter((preset) => preset.category === category.id).map((preset) => {
                      const active = props.activeEffectId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => props.onApplyEffect(preset.id)}
                          className={tileClass(active)}
                          aria-pressed={active}
                          title={preset.description}
                          data-testid={`text-effect-${preset.id}`}
                        >
                          <span
                            className="flex h-9 items-center justify-center overflow-hidden rounded-md text-[22px] font-black leading-none"
                            style={{ background: '#0d1117' }}
                            aria-hidden="true"
                          >
                            <span
                              style={{
                                backgroundImage: preset.preview.fill,
                                backgroundColor: preset.preview.fill.startsWith('#') ? preset.preview.fill : undefined,
                                WebkitBackgroundClip: 'text',
                                backgroundClip: 'text',
                                color: preset.preview.fill.startsWith('#') ? preset.preview.fill : 'transparent',
                                WebkitTextStroke: preset.preview.outline ? `0.6px ${preset.preview.outline}` : undefined,
                                textShadow: preset.preview.glow,
                              }}
                            >
                              Aa
                            </span>
                          </span>
                          <span className="truncate text-[10px] font-semibold text-foreground">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* ── Curved / Path text ── */}
            <div className="space-y-2.5 border-t border-white/10 pt-3" data-testid="curved-text-section">
              <SectionTitle icon={<Waypoints size={13} />}>Curved / Path Text</SectionTitle>
              <ToggleGroup
                type="single"
                value={curve.mode}
                onValueChange={(value) => value && props.onCurveChange({ mode: value as TextCurveMode })}
                aria-label="Curved text mode"
                className="grid grid-cols-4 gap-1"
              >
                {CURVE_MODES.map((mode) => (
                  <ToggleGroupItem key={mode.value} value={mode.value} className={toggleItemClass} data-testid={`curve-mode-${mode.value}`}>
                    {mode.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>

              {curve.mode !== 'none' && (
                <div className="space-y-3">
                  {curve.mode === 'arc' && (
                    <CurveSlider label="Curve / Bend" value={curve.bend} min={0} max={360} unit="°" disabled={disabled} onChange={(bend) => props.onCurveChange({ bend })} />
                  )}
                  {curve.mode === 'circle' && (
                    <CurveSlider label="Circle Radius" value={curve.radius} min={50} max={400} unit="%" disabled={disabled} onChange={(radius) => props.onCurveChange({ radius })} />
                  )}
                  {curve.mode === 'wave' && (
                    <>
                      <CurveSlider label="Wave Height" value={curve.amplitude} min={0} max={150} unit="px" disabled={disabled} onChange={(amplitude) => props.onCurveChange({ amplitude })} />
                      <CurveSlider label="Wave Length" value={curve.wavelength} min={80} max={1000} step={5} unit="px" disabled={disabled} onChange={(wavelength) => props.onCurveChange({ wavelength })} />
                    </>
                  )}
                  {curve.mode !== 'wave' && (
                    <CurveSlider label="Rotate Along Path" value={curve.rotate} min={-180} max={180} unit="°" disabled={disabled} onChange={(rotate) => props.onCurveChange({ rotate })} />
                  )}
                  <div className="flex items-center justify-between">
                    <Label htmlFor="typography-curve-flip" className="text-[11px] text-muted-foreground">Flip / Invert</Label>
                    <Switch
                      id="typography-curve-flip"
                      checked={curve.flip}
                      onCheckedChange={(flip) => props.onCurveChange({ flip })}
                      disabled={disabled}
                      aria-label="Flip curve"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* ── Spacing ── */}
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <SectionTitle icon={<Type size={13} />}>Spacing</SectionTitle>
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
                  <ToggleGroupItem value="none" className={toggleItemClass}>As typed</ToggleGroupItem>
                  <ToggleGroupItem value="uppercase" className={toggleItemClass}>UPPER</ToggleGroupItem>
                  <ToggleGroupItem value="lowercase" className={toggleItemClass}>lower</ToggleGroupItem>
                  <ToggleGroupItem value="capitalize" className={toggleItemClass}>Title</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    </section>
  );
}
