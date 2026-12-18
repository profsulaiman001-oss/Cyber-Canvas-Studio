import { useId } from 'react';
import { Grip, ImageUp, Loader2, X } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import {
  TEXTURE_BLEND_MODES,
  TEXTURE_PRESETS,
  getPresetDataUrl,
  type TextureBlendMode,
} from '@/lib/textureLibrary';

export interface CustomTextureEntry {
  id: string;
  name: string;
  dataUrl: string;
}

export interface TextureStudioProps {
  hasSelection: boolean;
  /** Active preset key, 'custom' for an uploaded image, or null when no texture is applied. */
  textureKey: string | null;
  /** Data URL of the active custom texture (when textureKey === 'custom'). */
  activeCustomSource: string | null;
  strength: number;
  scale: number;
  blend: TextureBlendMode;
  customTextures: CustomTextureEntry[];
  uploading?: boolean;
  uploadError?: string | null;
  onSelectPreset: (key: string) => void;
  onSelectCustom: (entry: CustomTextureEntry) => void;
  onClear: () => void;
  onUploadRequest: () => void;
  onStrengthChange: (value: number) => void;
  onStrengthCommit: () => void;
  onScaleChange: (value: number) => void;
  onScaleCommit: () => void;
  onBlendChange: (mode: TextureBlendMode) => void;
  className?: string;
  /**
   * Desktop right dock only: the dock header already reads "Texture Studio", so the
   * in-panel title becomes screen-reader-only and the header row keeps just the
   * Remove action. Omitted on mobile / compact layouts, which are unchanged.
   */
  docked?: boolean;
}

const ACCENT = '#00F5FF';

/** Mid-grey checker-free swatch so both the black and white detail of a tile stay visible. */
const THUMB_BG = '#5b6472';

function Tile({
  label,
  active,
  disabled,
  onClick,
  children,
  testId,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      data-testid={testId}
      className="flex min-w-0 flex-col items-stretch gap-1 rounded-xl border p-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
      style={{
        background: active ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.03)',
        borderColor: active ? ACCENT : 'rgba(255,255,255,0.1)',
        color: active ? ACCENT : '#9ca3af',
      }}
    >
      <span className="block aspect-[4/3] w-full overflow-hidden rounded-lg" style={{ background: THUMB_BG }}>
        {children}
      </span>
      <span className="truncate text-[10px] font-medium leading-none">{label}</span>
    </button>
  );
}

export default function TextureStudio(props: TextureStudioProps) {
  const titleId = useId();
  const disabled = !props.hasSelection;
  const hasTexture = props.textureKey !== null;

  return (
    <section
      id="texture-studio"
      aria-labelledby={titleId}
      className={`flex max-h-[min(72vh,650px)] flex-col overflow-hidden rounded-2xl ${props.className || ''}`}
      style={{
        background: '#11141A',
        border: '1px solid rgba(0,245,255,0.25)',
        boxShadow: '0 -8px 30px rgba(0,0,0,0.45)',
      }}
      data-testid="texture-studio"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
        <div className="space-y-3">
          <div className={`flex items-center gap-2 ${props.docked ? 'justify-end' : 'justify-between'}`}>
            <div className={props.docked ? 'sr-only' : 'flex items-center gap-2'}>
              <Grip size={14} className="text-primary" aria-hidden="true" />
              <h2 id={titleId} className="text-xs font-semibold text-primary">Texture Studio</h2>
            </div>
            {disabled ? (
              <span className={`text-[10px] text-muted-foreground ${props.docked ? 'mr-auto' : ''}`}>Select an object to texture</span>
            ) : (
              <button
                type="button"
                onClick={props.onClear}
                disabled={!hasTexture}
                data-testid="texture-remove"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              >
                <X size={11} aria-hidden="true" />
                Remove
              </button>
            )}
          </div>

          <fieldset disabled={disabled} className="min-w-0 space-y-3 disabled:opacity-45">
            <legend className="sr-only">Texture controls</legend>

            {/* ── Preset templates ── */}
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted-foreground">Presets</Label>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Texture presets">
                {TEXTURE_PRESETS.map((preset) => (
                  <Tile
                    key={preset.key}
                    label={preset.label}
                    active={props.textureKey === preset.key}
                    disabled={disabled}
                    onClick={() => props.onSelectPreset(preset.key)}
                    testId={`texture-preset-${preset.key}`}
                  >
                    <span
                      className="block h-full w-full"
                      style={{
                        backgroundImage: `url(${getPresetDataUrl(preset.key)})`,
                        backgroundSize: '64px 64px',
                        backgroundRepeat: 'repeat',
                        imageRendering: 'pixelated',
                      }}
                    />
                  </Tile>
                ))}
              </div>
            </div>

            {/* ── Custom image texture ── */}
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted-foreground">Custom image</Label>
              <button
                type="button"
                onClick={props.onUploadRequest}
                disabled={disabled || props.uploading}
                data-testid="texture-upload"
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-medium transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                style={{ borderColor: 'rgba(0,245,255,0.45)', color: ACCENT, background: 'rgba(0,245,255,0.06)' }}
              >
                {props.uploading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ImageUp size={14} aria-hidden="true" />}
                {props.uploading ? 'Loading image…' : 'Upload Custom Texture'}
              </button>
              {props.uploadError && (
                <p role="alert" className="text-[10px] text-red-400">{props.uploadError}</p>
              )}
              {props.customTextures.length > 0 && (
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Uploaded textures">
                  {props.customTextures.map((entry) => (
                    <Tile
                      key={entry.id}
                      label={entry.name}
                      active={props.textureKey === 'custom' && props.activeCustomSource === entry.dataUrl}
                      disabled={disabled}
                      onClick={() => props.onSelectCustom(entry)}
                      testId={`texture-custom-${entry.id}`}
                    >
                      <img src={entry.dataUrl} alt="" className="h-full w-full object-cover" draggable={false} />
                    </Tile>
                  ))}
                </div>
              )}
            </div>

            {/* ── Strength + scale ── */}
            <div className="grid gap-x-4 gap-y-3 border-t border-white/10 pt-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-[11px] text-muted-foreground">Blend Strength</Label>
                  <span className="font-mono text-[11px] text-primary" data-testid="texture-studio-strength">
                    {Math.round(props.strength)}%
                  </span>
                </div>
                <Slider
                  aria-label="Blend strength"
                  min={0}
                  max={100}
                  step={1}
                  value={[props.strength]}
                  onValueChange={([value]) => props.onStrengthChange(value)}
                  onValueCommit={() => props.onStrengthCommit()}
                  disabled={disabled || !hasTexture}
                  className="py-1"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-[11px] text-muted-foreground">Scale</Label>
                  <span className="font-mono text-[11px] text-primary">{Math.round(props.scale)}%</span>
                </div>
                <Slider
                  aria-label="Texture scale"
                  min={10}
                  max={400}
                  step={5}
                  value={[props.scale]}
                  onValueChange={([value]) => props.onScaleChange(value)}
                  onValueCommit={() => props.onScaleCommit()}
                  disabled={disabled || !hasTexture}
                  className="py-1"
                />
              </div>
            </div>

            {/* ── Blend modes ── */}
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted-foreground">Blend Mode</Label>
              <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Texture blend mode">
                {TEXTURE_BLEND_MODES.map((mode) => {
                  const selected = props.blend === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={disabled || !hasTexture}
                      onClick={() => props.onBlendChange(mode.value)}
                      data-testid={`texture-blend-${mode.value}`}
                      className="h-8 min-w-0 truncate rounded-lg border px-1.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
                      style={{
                        background: selected ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.03)',
                        borderColor: selected ? 'rgba(0,245,255,0.6)' : 'rgba(255,255,255,0.1)',
                        color: selected ? ACCENT : '#9ca3af',
                      }}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    </section>
  );
}
