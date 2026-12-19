import { createContext, useContext, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Layers2 } from 'lucide-react';
import ShadowIcon from '@/components/icons/ShadowIcon';
import { CastShadowIcon, ContactShadowIcon } from '@/components/icons/GroundShadowIcons';
import type { CastValues, ContactValues } from '@/lib/groundShadow';
import ColorPicker from './ColorPicker';

export type ShadowMode = 'drop' | 'inner' | 'contact' | 'cast';

export const SHADOW_MODE_OPTIONS = [
  { key: 'drop' as const, label: 'Drop Shadow', short: 'Drop', icon: ShadowIcon },
  { key: 'inner' as const, label: 'Inner Shadow', short: 'Inner', icon: Layers2 },
  { key: 'contact' as const, label: 'Contact Shadow', short: 'Contact', icon: ContactShadowIcon },
  { key: 'cast' as const, label: 'Cast Shadow', short: 'Cast', icon: CastShadowIcon },
];

/** Sliders of a shadow type that is switched Off are inactive (like the 3D panel). */
const StudioDisabledContext = createContext(false);

interface ShadowSettingsModalProps {
  expanded: boolean;
  /** On/Off state of the currently selected shadow type. */
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  /** On/Off state of every type, used for the small status dots on the type tabs. */
  enabledModes: Record<ShadowMode, boolean>;
  mode: ShadowMode;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
  contact: ContactValues;
  cast: CastValues;
  onModeChange: (mode: ShadowMode) => void;
  onColorChange: (color: string) => void;
  onBlurChange: (value: number) => void;
  onOffsetXChange: (value: number) => void;
  onOffsetYChange: (value: number) => void;
  onOpacityChange: (value: number) => void;
  onContactChange: (patch: Partial<ContactValues>) => void;
  onCastChange: (patch: Partial<CastValues>) => void;
}

function StudioSlider({
  label,
  title,
  value,
  min,
  max,
  unit = '',
  onChange,
  testId,
}: {
  label: string;
  /** Full control name, shown as a tooltip when the label is shortened. */
  title?: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
  testId: string;
}) {
  const disabled = useContext(StudioDisabledContext);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <Label className="min-w-0 truncate text-[11px] text-muted-foreground" title={title ?? label}>
          {label}
        </Label>
        <span className="min-w-[42px] shrink-0 text-right font-mono text-[11px] tabular-nums text-primary">
          {Math.round(value * 100) / 100}{unit}
        </span>
      </div>
      <Slider
        min={min}
        max={max}
        step={1}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
        disabled={disabled}
        className="w-full"
        aria-label={`${title ?? label} shadow`}
        data-testid={testId}
      />
    </div>
  );
}

export default function ShadowSettingsModal({
  expanded,
  enabled,
  onEnabledChange,
  enabledModes,
  mode,
  color,
  blur,
  offsetX,
  offsetY,
  opacity,
  contact,
  cast,
  onModeChange,
  onColorChange,
  onBlurChange,
  onOffsetXChange,
  onOffsetYChange,
  onOpacityChange,
  onContactChange,
  onCastChange,
}: ShadowSettingsModalProps) {
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const activeOption = SHADOW_MODE_OPTIONS.find((option) => option.key === mode) ?? SHADOW_MODE_OPTIONS[0];
  const ModeIcon = activeOption.icon;

  return (
    <div
      className={`overflow-hidden rounded-2xl transition-all duration-300 ${
        expanded
          ? 'mb-2 max-h-[min(72vh,650px)] overflow-y-auto opacity-100'
          : 'pointer-events-none max-h-0 opacity-0'
      }`}
      style={{
        background: '#0d1117',
        backdropFilter: 'blur(16px)',
        border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
        boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
      }}
      aria-hidden={!expanded}
      data-testid="shadow-settings-modal"
    >
      <div className="space-y-4 px-4 pb-4 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <ModeIcon size={14} className="shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-primary">Shadow Studio</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-[11px] text-muted-foreground" data-testid="shadow-studio-enabled-label">
              {activeOption.label}
            </span>
            <Switch
              checked={enabled}
              onCheckedChange={onEnabledChange}
              aria-label={`Toggle ${activeOption.label}`}
              data-testid="shadow-studio-enabled-toggle"
            />
          </div>
        </div>

        <section className="space-y-2 border-t border-border pt-3">
          <Label className="text-[11px] text-muted-foreground">Shadow Type</Label>
          <div className="grid grid-cols-4" role="tablist" aria-label="Shadow type">
            {SHADOW_MODE_OPTIONS.map(({ key, label, short, icon: Icon }) => {
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  onClick={() => onModeChange(key)}
                  className={`flex min-w-0 flex-col items-center justify-center gap-1 border-b-2 px-0.5 py-2 text-center text-[10px] font-semibold leading-none transition-colors ${
                    active
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:bg-white/[0.03] hover:text-foreground'
                  }`}
                  style={active ? { textShadow: '0 0 8px rgba(0,245,255,0.55)' } : undefined}
                  aria-selected={active}
                  aria-pressed={active}
                  aria-label={label}
                  title={label}
                  data-testid={`shadow-studio-type-${key}`}
                >
                  <Icon size={15} className="shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate">{short}</span>
                  <span
                    className={`h-1 w-1 rounded-full ${enabledModes[key] ? 'bg-primary shadow-[0_0_6px_rgba(0,245,255,0.9)]' : 'bg-transparent'}`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </section>

        <StudioDisabledContext.Provider value={!enabled}>
        <section className="grid min-w-0 gap-3 border-t border-border pt-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <div>
              <button
                type="button"
                className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5"
                onClick={() => setColorPickerOpen((open) => !open)}
                aria-expanded={colorPickerOpen}
                aria-label="Choose shadow color"
                data-testid="shadow-color-picker-toggle"
              >
                <Label className="pointer-events-none min-w-0 truncate text-[11px] text-muted-foreground">Shadow Color</Label>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="h-5 w-5 rounded-md border border-white/20" style={{ background: color }} aria-hidden="true" />
                  <span className="font-mono text-[10px] text-muted-foreground">{color.toUpperCase()}</span>
                </span>
              </button>
              <div className={`overflow-hidden transition-all duration-300 ease-in-out ${colorPickerOpen ? 'mt-2 max-h-72 opacity-100' : 'max-h-0 opacity-0'}`}>
                <ColorPicker value={color} onChange={onColorChange} />
              </div>
            </div>

            {(mode === 'drop' || mode === 'inner') && (
              <>
                <StudioSlider label="Blur" value={blur} min={0} max={100} onChange={onBlurChange} testId="shadow-studio-blur" />
                <StudioSlider label="Offset X" value={offsetX} min={-100} max={100} onChange={onOffsetXChange} testId="shadow-studio-offset-x" />
              </>
            )}

            {mode === 'contact' && (
              <>
                <StudioSlider label="Hover Height" title="Elevation / Hover Height" value={contact.elevation} min={-150} max={150} unit="px" onChange={(v) => onContactChange({ elevation: v })} testId="shadow-studio-contact-elevation" />
                <StudioSlider label="Width Scale" value={contact.widthScale} min={30} max={160} unit="%" onChange={(v) => onContactChange({ widthScale: v })} testId="shadow-studio-contact-width" />
                <StudioSlider label="Floor Depth" title="Floor Perspective / Depth" value={contact.depth} min={10} max={100} unit="%" onChange={(v) => onContactChange({ depth: v })} testId="shadow-studio-contact-depth" />
                <StudioSlider label="Contact Core" title="Contact Core Intensity" value={contact.core} min={0} max={100} unit="%" onChange={(v) => onContactChange({ core: v })} testId="shadow-studio-contact-core" />
              </>
            )}

            {mode === 'cast' && (
              <>
                <StudioSlider label="Cast Angle" title="Cast Angle / Skew" value={cast.angle} min={-75} max={75} unit="°" onChange={(v) => onCastChange({ angle: v })} testId="shadow-studio-cast-angle" />
                <StudioSlider label="Stretch" title="Stretch / Length" value={cast.stretch} min={20} max={200} unit="%" onChange={(v) => onCastChange({ stretch: v })} testId="shadow-studio-cast-stretch" />
                <StudioSlider label="Squash" title="Vertical Perspective Squash" value={cast.squash} min={10} max={100} unit="%" onChange={(v) => onCastChange({ squash: v })} testId="shadow-studio-cast-squash" />
              </>
            )}
          </div>

          <div className="min-w-0 space-y-3">
            {(mode === 'drop' || mode === 'inner') && (
              <>
                <StudioSlider label="Offset Y" value={offsetY} min={-100} max={100} onChange={onOffsetYChange} testId="shadow-studio-offset-y" />
                <StudioSlider label="Opacity" value={opacity} min={0} max={100} unit="%" onChange={onOpacityChange} testId="shadow-studio-opacity" />
              </>
            )}

            {mode === 'contact' && (
              <>
                <StudioSlider label="Blur" value={contact.blur} min={0} max={100} onChange={(v) => onContactChange({ blur: v })} testId="shadow-studio-contact-blur" />
                <StudioSlider label="Opacity" value={contact.opacity} min={0} max={100} unit="%" onChange={(v) => onContactChange({ opacity: v })} testId="shadow-studio-contact-opacity" />
                <StudioSlider label="Offset X" title="Horizontal Offset X" value={contact.offsetX} min={-100} max={100} unit="px" onChange={(v) => onContactChange({ offsetX: v })} testId="shadow-studio-contact-offset-x" />
              </>
            )}

            {mode === 'cast' && (
              <>
                <StudioSlider label="Anchor Y" title="Contact Anchor Offset Y" value={cast.anchorY} min={-100} max={100} unit="px" onChange={(v) => onCastChange({ anchorY: v })} testId="shadow-studio-cast-anchor" />
                <StudioSlider label="Blur" value={cast.blur} min={0} max={100} onChange={(v) => onCastChange({ blur: v })} testId="shadow-studio-cast-blur" />
                <StudioSlider label="Opacity" value={cast.opacity} min={0} max={100} unit="%" onChange={(v) => onCastChange({ opacity: v })} testId="shadow-studio-cast-opacity" />
              </>
            )}
          </div>
        </section>
        </StudioDisabledContext.Provider>
      </div>
    </div>
  );
}
