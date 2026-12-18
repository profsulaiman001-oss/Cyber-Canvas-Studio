import { useState, useEffect, useCallback, useRef } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Droplet,
  Image as ImageIcon,
  SlidersHorizontal,
  SquareRoundCorner,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { FabricObject } from 'fabric';
import ColorPicker from './ColorPicker';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import type { CornerRadiusTarget } from '@/lib/radiusUtils';
import { readFillState, writeObjectProps } from '@/lib/objectStyle';

/**
 * Desktop-only "Style Studio" (Style & Fill) panel, docked in the right dock.
 *
 * Opacity and Corner Radius are NOT re-implemented here: DesignEditor owns the
 * exact handlers the mobile Opacity / Radius trays use (fill-vs-object opacity
 * routing, live radius clamping, `controller.commitChange()` for Undo/Redo) and
 * passes them in through `appearance`.
 */
export interface StyleAppearanceControls {
  /** Fill / object opacity, whole percentage 0–100. */
  opacity: number;
  onOpacityChange: (value: number) => void;
  /** True when the selection supports Corner Radius (rectangles). */
  radiusAvailable: boolean;
  cornerRadius: number;
  cornerRadiusMax: number;
  radiusTarget: CornerRadiusTarget;
  onRadiusTargetChange: (target: CornerRadiusTarget) => void;
  onCornerRadiusChange: (value: number) => void;
  /** Switch on/off, restoring the last non-zero radius when turned back on. */
  onCornerRadiusToggle: (enabled: boolean) => void;
}

interface PropertiesPanelProps {
  controller: CanvasController;
  appearance: StyleAppearanceControls;
  /**
   * Set when this panel was opened from the Vector Node Editor's advanced
   * options: renders a button that returns to the node editor.
   */
  onReturnToVectorEditor?: () => void;
}

const CARD_BG = '#161B22';
const RADIUS_TARGETS: Array<{ value: CornerRadiusTarget; label: string }> = [
  { value: 'all', label: 'All corners' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
];

/** Surface used for every section of the studio. */
function StudioCard({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <section
      className="space-y-3 rounded-xl border border-white/10 p-3"
      style={{ background: CARD_BG }}
      data-testid={testId}
    >
      {children}
    </section>
  );
}

function SectionTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-primary">
      <span className="flex-shrink-0" aria-hidden="true">{icon}</span>
      <h3 className="text-[11px] font-semibold">{children}</h3>
    </div>
  );
}

/** Label left, live cyan readout right, full-width slider underneath. */
export function StudioSlider({ label, labelNode, value, min, max, step = 1, unit = '', onChange, testId, disabled }: {
  label: string;
  labelNode?: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  testId: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        {labelNode ?? <Label className="text-[11px] text-muted-foreground">{label}</Label>}
        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[11px] tabular-nums text-primary"
          data-testid={`${testId}-value`}
        >
          {Math.round(value * 100) / 100}{unit}
        </span>
      </div>
      <Slider
        min={min}
        max={max}
        step={step}
        value={[Math.min(Math.max(value, min), max)]}
        onValueChange={([next]) => onChange(next)}
        disabled={disabled}
        className="w-full"
        aria-label={label}
        data-testid={testId}
      />
    </div>
  );
}

function NumField({ label, value, min, onChange, unit, testId }: {
  label: string; value: number; min?: number; onChange: (v: number) => void; unit?: string; testId: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <span className="flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-[#0d1117] px-2 focus-within:border-primary">
        <input
          type="number"
          value={value}
          min={min}
          onChange={(e) => onChange(parseInt(e.target.value) || 0)}
          className="w-full bg-transparent font-mono text-[11px] tabular-nums text-foreground focus:outline-none"
          data-testid={testId}
        />
        {unit && <span className="text-[10px] text-muted-foreground">{unit}</span>}
      </span>
    </label>
  );
}

export function ColorRow({ label, value, onChange, testId }: {
  label: string; value: string; onChange: (v: string) => void; testId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="flex w-full min-w-0 items-center justify-between rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Choose ${label.toLowerCase()}`}
        data-testid={testId}
      >
        <Label className="pointer-events-none text-[11px] text-muted-foreground">{label}</Label>
        <span className="flex items-center gap-2">
          <span className="h-5 w-5 rounded-md border border-white/20" style={{ background: value }} aria-hidden="true" />
          <span className="font-mono text-[10px] text-muted-foreground">{value.toUpperCase()}</span>
        </span>
      </button>
      <div className={`overflow-hidden transition-all duration-300 ease-in-out ${open ? 'mt-2 max-h-72 opacity-100' : 'max-h-0 opacity-0'}`}>
        {open && <ColorPicker value={value} onChange={onChange} />}
      </div>
    </div>
  );
}

const iconButton =
  'flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function PropertiesPanel({ controller, appearance, onReturnToVectorEditor }: PropertiesPanelProps) {
  const { state, dispatch } = useEditor();
  const isDesktop = useIsDesktop();
  const isOpen = state.activePanel === 'properties';
  // While the Vector Node Editor is open the Fabric selection is discarded;
  // the edited path is the target then.
  const obj = controller.selectedObject
    ?? (controller.isVectorEditActive ? controller.getVectorEditObject() : null);

  const [objWidth, setObjWidth] = useState(100);
  const [objHeight, setObjHeight] = useState(100);
  const [rotation, setRotation] = useState(0);

  const [fill, setFill] = useState('#00F5FF');
  const [fillMode, setFillMode] = useState<'solid' | 'linear' | 'radial'>('solid');
  const [gradStop1, setGradStop1] = useState('#00F5FF');
  const [gradStop2, setGradStop2] = useState('#0066FF');

  const [glowEnabled, setGlowEnabled] = useState(false);
  const [glowColor, setGlowColor] = useState('#00F5FF');
  const [glowIntensity, setGlowIntensity] = useState(20);

  const fillImageRef = useRef<HTMLInputElement>(null);
  // Latest fill values, so re-reading the object never has to re-run on every edit.
  const fillSnapshotRef = useRef({ solid: fill, stop1: gradStop1, stop2: gradStop2 });
  fillSnapshotRef.current = { solid: fill, stop1: gradStop1, stop2: gradStop2 };

  const isText = obj?.type === 'i-text' || obj?.type === 'text' || obj?.type === 'textbox';
  const isImage = obj?.type === 'image';
  const isShape = !isText && !isImage;

  // The Style panel no longer exists on mobile. If the viewport shrinks while it
  // is open (rotation / window resize), close it instead of leaving a stale tray.
  useEffect(() => {
    if (!isDesktop && isOpen) dispatch({ type: 'CLOSE_PANEL' });
  }, [isDesktop, isOpen, dispatch]);

  const syncFromObject = useCallback(() => {
    if (!obj) return;
    const o = obj as FabricObject & Record<string, unknown>;

    setObjWidth(Math.round(obj.getScaledWidth()));
    setObjHeight(Math.round(obj.getScaledHeight()));
    setRotation(Math.round(Number(obj.angle) || 0));

    const fillState = readFillState(obj, fillSnapshotRef.current);
    setFillMode(fillState.mode);
    setFill(fillState.solid);
    setGradStop1(fillState.stop1);
    setGradStop2(fillState.stop2);

    const glow = (o as Record<string, unknown>)._glow as { enabled?: boolean; color?: string; intensity?: number } | undefined;
    if (glow?.enabled) {
      setGlowEnabled(true);
      setGlowColor(glow.color || '#00F5FF');
      setGlowIntensity(glow.intensity || 20);
    } else {
      setGlowEnabled(false);
    }
  }, [obj]);

  useEffect(() => { syncFromObject(); }, [syncFromObject]);

  const apply = useCallback((props: Record<string, unknown>) => {
    if (!obj) return;
    writeObjectProps(controller, obj, props);
  }, [obj, controller]);

  const applyWidth = useCallback((v: number) => {
    if (!obj) return;
    const baseW = obj.width ?? 1;
    if (baseW > 0) { obj.set({ scaleX: v / baseW }); obj.setCoords(); controller.getCanvas()?.renderAll(); }
    setObjWidth(v);
  }, [obj, controller]);

  const applyHeight = useCallback((v: number) => {
    if (!obj) return;
    const baseH = obj.height ?? 1;
    if (baseH > 0) { obj.set({ scaleY: v / baseH }); obj.setCoords(); controller.getCanvas()?.renderAll(); }
    setObjHeight(v);
  }, [obj, controller]);

  const applyRotation = useCallback((v: number) => { setRotation(v); apply({ angle: v }); }, [apply]);
  const applyFill = useCallback((v: string) => { setFill(v); apply({ fill: v }); }, [apply]);

  const applyGradFill = useCallback((mode: 'linear' | 'radial', s1: string, s2: string) => {
    if (!obj) return;
    controller.applyGradientFill(obj, mode, [{ offset: 0, color: s1 }, { offset: 1, color: s2 }]);
  }, [obj, controller]);

  const applyGlowEffect = useCallback((en: boolean, color: string, intensity: number) => {
    controller.applyGlow(obj, en ? { enabled: true, color, intensity } : null);
    controller.commitChange();
  }, [obj, controller]);

  // Mobile never shows the Style panel; desktop waits for the dock host.
  if (!obj || !isDesktop) return null;

  const {
    opacity, onOpacityChange, radiusAvailable, cornerRadius, cornerRadiusMax,
    radiusTarget, onRadiusTargetChange, onCornerRadiusChange, onCornerRadiusToggle,
  } = appearance;
  const radiusTargetLabel = RADIUS_TARGETS.find((t) => t.value === radiusTarget)?.label ?? 'All corners';

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="p-3"
        style={{ background: 'transparent', border: 'none' }}
        showCloseButton={false}
        data-testid="properties-panel"
      >
        <div
          className="overflow-hidden rounded-2xl"
          style={{
            background: '#11141A',
            border: '1px solid rgba(0,245,255,0.25)',
            boxShadow: '0 -8px 30px rgba(0,0,0,0.45)',
          }}
          data-testid="style-studio"
        >
          <div className="space-y-3 px-4 pb-4 pt-3">
            {/* ── Header ── */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-primary" aria-hidden="true" />
                <h2 className="text-xs font-semibold text-primary">Style Studio</h2>
              </div>
              {onReturnToVectorEditor && (
                <button
                  type="button"
                  onClick={onReturnToVectorEditor}
                  className="flex h-7 min-w-0 items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2 text-[10px] font-medium text-primary transition-colors hover:bg-primary/20"
                  data-testid="style-return-vector"
                >
                  <ArrowLeft size={12} className="shrink-0" />
                  <span className="truncate">Vector Node Editor</span>
                </button>
              )}
              <div className="flex flex-shrink-0 items-center gap-1.5">
                <button type="button" className={iconButton} onClick={() => controller.duplicateSelected()} aria-label="Duplicate layer" title="Duplicate" data-testid="button-duplicate">
                  <Copy size={13} />
                </button>
                <button type="button" className={`${iconButton} hover:text-destructive`} onClick={() => controller.deleteSelected()} aria-label="Delete layer" title="Delete" data-testid="button-delete-selected">
                  <Trash2 size={13} />
                </button>
                <button type="button" className={iconButton} onClick={() => dispatch({ type: 'CLOSE_PANEL' })} aria-label="Close Style panel" title="Close" data-testid="style-close">
                  <X size={13} />
                </button>
              </div>
            </div>

            {/* ── Transform ── */}
            <StudioCard testId="style-transform">
              <SectionTitle icon={<SlidersHorizontal size={13} />}>Transform</SectionTitle>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Width" value={objWidth} min={0} onChange={applyWidth} unit="px" testId="style-width" />
                <NumField label="Height" value={objHeight} min={0} onChange={applyHeight} unit="px" testId="style-height" />
              </div>
              <StudioSlider label="Rotation" value={rotation} min={0} max={360} unit="°" onChange={applyRotation} testId="style-rotation" />
            </StudioCard>

            {/* ── Appearance: Opacity + Corner Radius (shared handlers) ── */}
            <StudioCard testId="style-appearance">
              <SectionTitle icon={<Droplet size={13} />}>Appearance</SectionTitle>
              <StudioSlider label="Opacity" value={opacity} min={0} max={100} unit="%" onChange={onOpacityChange} testId="style-opacity" />

              {radiusAvailable && (
                <div className="space-y-3 border-t border-white/10 pt-3" data-testid="style-corner-radius">
                  <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                    <span className="flex items-center gap-2 text-[11px] text-foreground">
                      <SquareRoundCorner size={14} className="text-primary" aria-hidden="true" />
                      Corner radius
                    </span>
                    <Switch
                      checked={cornerRadius > 0}
                      onCheckedChange={onCornerRadiusToggle}
                      aria-label="Toggle corner radius"
                    />
                  </div>
                  <StudioSlider
                    label={`${radiusTargetLabel} corner radius`}
                    labelNode={
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="-ml-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`Choose radius corner, currently ${radiusTarget}`}
                            data-testid="style-radius-target"
                          >
                            {radiusTargetLabel}
                            <ChevronDown size={11} aria-hidden="true" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" sideOffset={6} className="w-48 border-cyan-400/20 bg-[#11141A] text-foreground">
                          <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Radius corner</DropdownMenuLabel>
                          <DropdownMenuSeparator className="bg-white/10" />
                          {RADIUS_TARGETS.map(({ value, label }) => (
                            <DropdownMenuItem
                              key={value}
                              onSelect={() => onRadiusTargetChange(value)}
                              className={`gap-2 text-xs focus:bg-primary/10 focus:text-foreground ${radiusTarget === value ? 'text-primary' : 'text-foreground'}`}
                            >
                              <span>{label}</span>
                              {radiusTarget === value && <Check size={12} className="ml-auto text-primary" aria-hidden="true" />}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    }
                    value={cornerRadius}
                    min={0}
                    max={cornerRadiusMax}
                    unit="px"
                    onChange={onCornerRadiusChange}
                    testId="style-radius"
                  />
                </div>
              )}
            </StudioCard>

            {/* ── Fill ── */}
            <StudioCard testId="style-fill">
              <SectionTitle icon={<ImageIcon size={13} />}>Fill</SectionTitle>
              <div className="grid grid-cols-3" role="group" aria-label="Fill type">
                {(['solid', 'linear', 'radial'] as const).map((mode) => {
                  const active = fillMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setFillMode(mode);
                        if (mode === 'solid') applyFill(fill);
                        else applyGradFill(mode, gradStop1, gradStop2);
                      }}
                      className={`flex items-center gap-2 border-b-2 px-2 py-2.5 text-left text-[11px] font-semibold capitalize transition-colors ${
                        active
                          ? 'border-primary text-primary'
                          : 'border-transparent text-muted-foreground hover:bg-white/[0.03] hover:text-foreground'
                      }`}
                      aria-pressed={active}
                      data-testid={`style-fill-${mode}`}
                    >
                      <span>{mode}</span>
                      <span className="ml-auto flex h-2 w-2 items-center justify-center" aria-hidden="true">
                        {active && <span className="h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_7px_rgba(0,245,255,0.95)]" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {fillMode === 'solid' ? (
                <ColorRow label="Fill color" value={fill} onChange={applyFill} testId="color-fill" />
              ) : (
                <div className="space-y-1">
                  <ColorRow label="Color 1" value={gradStop1}
                    onChange={(v) => { setGradStop1(v); applyGradFill(fillMode, v, gradStop2); }}
                    testId="color-grad1" />
                  <ColorRow label="Color 2" value={gradStop2}
                    onChange={(v) => { setGradStop2(v); applyGradFill(fillMode, gradStop1, v); }}
                    testId="color-grad2" />
                </div>
              )}

              {isShape && obj.type !== 'line' && (
                <>
                  <button
                    type="button"
                    onClick={() => fillImageRef.current?.click()}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="style-fill-with-image"
                  >
                    <ImageIcon size={12} aria-hidden="true" />
                    Fill with image
                  </button>
                  <input
                    ref={fillImageRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f && obj) controller.fillShapeWithImage(obj, f);
                      e.target.value = '';
                    }}
                  />
                </>
              )}
            </StudioCard>

            {/* ── Glow / Neon ── */}
            <StudioCard testId="style-glow">
              <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                <span className="flex items-center gap-2 text-[11px] text-foreground">
                  <Zap size={14} className="text-primary" aria-hidden="true" />
                  Glow / Neon
                </span>
                <Switch
                  checked={glowEnabled}
                  onCheckedChange={(v) => {
                    setGlowEnabled(v);
                    applyGlowEffect(v, glowColor, glowIntensity);
                  }}
                  aria-label="Toggle glow"
                />
              </div>
              {glowEnabled && (
                <div className="space-y-3">
                  <ColorRow label="Glow color" value={glowColor}
                    onChange={(v) => { setGlowColor(v); applyGlowEffect(true, v, glowIntensity); }}
                    testId="color-glow" />
                  <StudioSlider label="Intensity" value={glowIntensity} min={1} max={60}
                    onChange={(v) => { setGlowIntensity(v); applyGlowEffect(true, glowColor, v); }}
                    testId="style-glow-intensity" />
                </div>
              )}
            </StudioCard>
          </div>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
