import { Slider } from '@/components/ui/slider';
import type { BrushProfile, BrushSettings } from '@/lib/brushStroke';

const PROFILES: { id: BrushProfile; label: string }[] = [
  { id: 'uniform', label: 'Uniform' },
  { id: 'ink', label: 'Tapered Ink' },
  { id: 'calligraphic', label: 'Calligraphic' },
];

export function FreehandBrushControls({ value, onChange }: {
  value: BrushSettings;
  onChange: (patch: Partial<BrushSettings>) => void;
}) {
  const row = (label: string, key: 'width' | 'smoothness' | 'taper', min: number, max: number, unit: string, disabled = false) => (
    <div className={`py-1.5 ${disabled ? 'opacity-40' : ''}`}>
      <div className="mb-1.5 flex justify-between text-[11px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums" style={{ color: '#00F5FF' }}>{value[key]}{unit}</span>
      </div>
      <Slider
        aria-label={label}
        data-testid={`brush-${key}`}
        min={min} max={max} step={1}
        value={[value[key]]}
        disabled={disabled}
        onValueChange={([next]) => onChange({ [key]: next })}
      />
    </div>
  );

  return (
    <div className="min-w-0 divide-y divide-white/[0.06]" data-testid="freehand-brush-controls">
      {row('Width', 'width', 1, 60, 'px')}
      {row('Smoothness', 'smoothness', 0, 100, '%')}
      {row(value.profile === 'uniform' ? 'Taper (off for Uniform)' : 'Taper', 'taper', 0, 100, '%', value.profile === 'uniform')}
      <div className="grid grid-cols-3 gap-1.5 pt-2" role="group" aria-label="Brush Profile">
        {PROFILES.map(({ id, label }) => {
          const active = value.profile === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange({ profile: id })}
              data-testid={`brush-profile-${id}`}
              className="h-8 min-w-0 truncate rounded-lg border px-1 text-[11px] font-medium"
              style={{
                borderColor: active ? 'rgba(0,245,255,0.5)' : 'rgba(255,255,255,0.08)',
                background: active ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.03)',
                color: active ? '#00F5FF' : '#cbd5e1',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
