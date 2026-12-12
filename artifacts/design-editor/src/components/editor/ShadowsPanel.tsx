import { useCallback, useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import ShadowIcon from '@/components/icons/ShadowIcon';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { FabricObject, Shadow } from 'fabric';
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Eye,
  Layers2,
  MoveHorizontal,
  MoveVertical,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ShadowSettingsModal, { type ShadowMode } from './ShadowSettingsModal';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';

interface ShadowsPanelProps {
  controller: CanvasController;
}

type ShadowParameter = 'blur' | 'offsetX' | 'offsetY' | 'opacity';

const SHADOW_PARAMETERS: Array<{
  key: ShadowParameter;
  label: string;
  icon: LucideIcon;
  min: number;
  max: number;
  unit: string;
}> = [
  { key: 'blur', label: 'Blur', icon: Droplets, min: 0, max: 100, unit: '' },
  { key: 'offsetX', label: 'Offset X', icon: MoveHorizontal, min: -100, max: 100, unit: '' },
  { key: 'offsetY', label: 'Offset Y', icon: MoveVertical, min: -100, max: 100, unit: '' },
  { key: 'opacity', label: 'Opacity', icon: Eye, min: 0, max: 100, unit: '%' },
];

function parseColorToHex(color: string): string {
  if (!color) return '#000000';
  if (color.startsWith('#')) {
    const value = color.replace('#', '');
    const expanded = value.length === 3
      ? value.split('').map((character) => character + character).join('')
      : value.slice(0, 6);
    return `#${expanded.toLowerCase().padEnd(6, '0')}`;
  }
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (match) {
    return `#${[match[1], match[2], match[3]]
      .map((value) => Math.max(0, Math.min(255, parseInt(value, 10))).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return '#000000';
}

function parseAlphaPercent(color: string): number {
  if (!color || !color.startsWith('rgba')) return 80;
  const match = color.match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/i);
  return match ? Math.round(Math.max(0, Math.min(1, parseFloat(match[1]))) * 100) : 80;
}

function hexToRgba(hex: string, opacityPercent: number): string {
  const value = hex.replace('#', '');
  const expanded = value.length === 3
    ? value.split('').map((character) => character + character).join('')
    : value.slice(0, 6).padEnd(6, '0');
  const red = parseInt(expanded.slice(0, 2), 16) || 0;
  const green = parseInt(expanded.slice(2, 4), 16) || 0;
  const blue = parseInt(expanded.slice(4, 6), 16) || 0;
  const alpha = Math.max(0, Math.min(1, opacityPercent / 100)).toFixed(3);
  return `rgba(${red},${green},${blue},${alpha})`;
}

/**
 * Shadow Studio has no "Enabled" switch. Whether a shadow exists is derived
 * purely from the slider values:
 *
 *   active  =  opacity > 0  AND  (blur > 0  OR  offsetX !== 0  OR  offsetY !== 0)
 *
 * - Everything at 0 (the default)            -> no shadow on the object.
 * - Opacity 0                                -> invisible, so no shadow is applied.
 * - Blur and both offsets 0                  -> nothing to draw, so no shadow is applied.
 * - Any other combination                    -> shadow is applied live.
 *
 * Moving Blur / Offset X / Offset Y away from a pristine all-zero state while
 * Opacity is still 0 would otherwise look "broken" (nothing visible happens),
 * so Opacity is seeded once with DEFAULT_ACTIVATION_OPACITY in that case.
 */
interface ShadowValues {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
}

const DEFAULT_ACTIVATION_OPACITY = 60;

const EMPTY_SHADOW: ShadowValues = { color: '#000000', blur: 0, offsetX: 0, offsetY: 0, opacity: 0 };

function isShadowActive(values: ShadowValues): boolean {
  return values.opacity > 0 && (values.blur > 0 || values.offsetX !== 0 || values.offsetY !== 0);
}

function isShadowActiveIgnoringOpacity(values: ShadowValues): boolean {
  return values.blur > 0 || values.offsetX !== 0 || values.offsetY !== 0;
}

type InnerShadowConfig = {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
};

export default function ShadowsPanel({ controller }: ShadowsPanelProps) {
  const { state } = useEditor();
  const obj = controller.selectedObject;
  const isImage = obj?.type === 'image';
  const [activeShadowMode, setActiveShadowMode] = useState<ShadowMode>('drop');
  const [activeParameter, setActiveParameter] = useState<ShadowParameter>('blur');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [parameterMenuOpen, setParameterMenuOpen] = useState(false);
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  const [shadows, setShadows] = useState<Record<ShadowMode, ShadowValues>>({
    drop: EMPTY_SHADOW,
    inner: EMPTY_SHADOW,
  });

  // Reads the real shadow state off the selected object (selection change,
  // undo/redo restore, etc.) so the sliders always mirror the canvas.
  const syncFromObj = useCallback(() => {
    if (!obj) return;
    const object = obj as FabricObject & Record<string, unknown>;
    const shadow = object.shadow as Shadow | null;
    const glow = object._glow as { enabled?: boolean } | undefined;
    const multiplier = obj.type === 'image' ? 2 : 1;

    const drop: ShadowValues = shadow && !glow?.enabled
      ? {
          color: parseColorToHex(shadow.color || '#000000'),
          blur: Math.round((shadow.blur || 0) / multiplier),
          offsetX: Math.round((shadow.offsetX || 0) / multiplier),
          offsetY: Math.round((shadow.offsetY || 0) / multiplier),
          opacity: parseAlphaPercent(shadow.color || 'rgba(0,0,0,0.8)'),
        }
      : EMPTY_SHADOW;

    const inner = object._innerShadow as Partial<InnerShadowConfig> | null | undefined;
    const innerValues: ShadowValues = inner?.enabled
      ? {
          color: parseColorToHex(inner.color || '#000000'),
          blur: inner.blur ?? 0,
          offsetX: inner.offsetX ?? 0,
          offsetY: inner.offsetY ?? 0,
          opacity: inner.opacity ?? 0,
        }
      : EMPTY_SHADOW;

    setShadows({ drop, inner: innerValues });
  }, [obj]);

  useEffect(() => {
    syncFromObj();
    setExpanded(false);
    setModeMenuOpen(false);
    setParameterMenuOpen(false);
  }, [syncFromObj]);

  // Writes the shadow to the object (or clears it when inactive), repaints,
  // and uses the controller's debounced commitChange() so a slider drag
  // becomes a single undo step - the same convention the drop shadow used.
  const applyShadow = useCallback((mode: ShadowMode, values: ShadowValues) => {
    if (!obj) return;
    const active = isShadowActive(values);

    if (mode === 'drop') {
      const multiplier = isImage ? 2 : 1;
      obj.set('shadow', active ? new Shadow({
        color: hexToRgba(values.color, values.opacity),
        blur: values.blur * multiplier,
        offsetX: values.offsetX * multiplier,
        offsetY: values.offsetY * multiplier,
      }) : null);
    } else {
      const config: InnerShadowConfig | null = active ? { enabled: true, ...values } : null;
      (obj as FabricObject & { _innerShadow?: InnerShadowConfig | null })._innerShadow = config;
    }

    // Fabric can cache shadowed objects; invalidate (including grouped
    // parents) before the immediate render.
    obj.dirty = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (obj as any).setDirty?.(true);
    let parent = obj.group;
    while (parent) {
      parent.dirty = true;
      parent = parent.group;
    }
    controller.getCanvas()?.requestRenderAll();
    controller.commitChange();
  }, [obj, controller, isImage]);

  if (!obj || state.activePanel !== 'shadows') return null;

  const isDrop = activeShadowMode === 'drop';
  const current = shadows[activeShadowMode];
  const activeLabel = isDrop ? 'Drop Shadow' : 'Inner Shadow';
  const ActiveShadowIcon = isDrop ? ShadowIcon : Layers2;
  const activeParameterOption = SHADOW_PARAMETERS.find(({ key }) => key === activeParameter) ?? SHADOW_PARAMETERS[0];
  const activeParameterValue = current[activeParameter];

  const updateShadow = (mode: ShadowMode, patch: Partial<ShadowValues>) => {
    const previous = shadows[mode];
    let next: ShadowValues = { ...previous, ...patch };
    const pristine = previous.blur === 0 && previous.offsetX === 0 && previous.offsetY === 0 && previous.opacity === 0;
    if (pristine && patch.opacity === undefined && isShadowActiveIgnoringOpacity(next)) {
      next = { ...next, opacity: DEFAULT_ACTIVATION_OPACITY };
    }
    setShadows((all) => ({ ...all, [mode]: next }));
    applyShadow(mode, next);
  };

  const setShadowParameterValue = (mode: ShadowMode, parameter: ShadowParameter, value: number) => {
    updateShadow(mode, { [parameter]: value } as Partial<ShadowValues>);
  };

  const setActiveColor = (value: string) => {
    updateShadow(activeShadowMode, { color: parseColorToHex(value) });
  };

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="shadows-panel"
    >
      <ShadowSettingsModal
        expanded={expanded}
        mode={activeShadowMode}
        color={current.color}
        blur={current.blur}
        offsetX={current.offsetX}
        offsetY={current.offsetY}
        opacity={current.opacity}
        onModeChange={setActiveShadowMode}
        onColorChange={setActiveColor}
        onBlurChange={(value) => setShadowParameterValue(activeShadowMode, 'blur', value)}
        onOffsetXChange={(value) => setShadowParameterValue(activeShadowMode, 'offsetX', value)}
        onOffsetYChange={(value) => setShadowParameterValue(activeShadowMode, 'offsetY', value)}
        onOpacityChange={(value) => setShadowParameterValue(activeShadowMode, 'opacity', value)}
      />

      <div
        className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{
          background: '#11141A',
          backdropFilter: 'blur(18px)',
          borderColor: 'rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
        data-testid="shadow-mini-bar"
      >
        <DropdownMenu
          open={modeMenuOpen}
          onOpenChange={(open) => {
            setModeMenuOpen(open);
            if (open) setParameterMenuOpen(false);
          }}
        >
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Shadow type: ${activeLabel}`}
              title={activeLabel}
              data-testid="shadow-mode-trigger"
            >
              <ActiveShadowIcon size={14} aria-hidden="true" />
              <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            sideOffset={8}
            className="w-52 border-cyan-400/20 bg-[#11141A] text-foreground"
            data-testid="shadow-mode-menu"
          >
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Shadow Type</DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-white/10" />
            {([
              { key: 'drop' as const, label: 'Drop Shadow', icon: ShadowIcon },
              { key: 'inner' as const, label: 'Inner Shadow', icon: Layers2 },
            ]).map(({ key, label, icon: Icon }) => {
              const selected = activeShadowMode === key;
              return (
                <DropdownMenuItem
                  key={key}
                  onSelect={() => setActiveShadowMode(key)}
                  className={`gap-2 text-xs focus:bg-primary/10 focus:text-foreground ${selected ? 'text-primary' : 'text-foreground'}`}
                  aria-current={selected ? 'true' : undefined}
                  data-testid={`shadow-mode-option-${key}`}
                >
                  <Icon size={14} className="shrink-0 text-primary" aria-hidden="true" />
                  <span>{label}</span>
                  <span className="ml-auto flex h-2 w-2 items-center justify-center" aria-hidden="true">
                    {selected && <span className="h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_7px_rgba(0,245,255,0.95)]" />}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu
          open={parameterMenuOpen}
          onOpenChange={(open) => {
            setParameterMenuOpen(open);
            if (open) setModeMenuOpen(false);
          }}
        >
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Shadow parameter: ${activeParameterOption.label}`}
              title={activeParameterOption.label}
              data-testid="shadow-parameter-trigger"
            >
              <activeParameterOption.icon size={14} aria-hidden="true" />
              <ChevronDown size={11} className="shrink-0" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            sideOffset={8}
            className="w-52 border-cyan-400/20 bg-[#11141A] text-foreground"
            data-testid="shadow-parameter-menu"
          >
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Shadow Parameter</DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-white/10" />
            {SHADOW_PARAMETERS.map((parameter) => {
              const selected = activeParameter === parameter.key;
              const value = current[parameter.key];
              const Icon = parameter.icon;
              return (
                <DropdownMenuItem
                  key={parameter.key}
                  onSelect={() => setActiveParameter(parameter.key)}
                  className={`gap-2 text-xs focus:bg-primary/10 focus:text-foreground ${selected ? 'text-primary' : 'text-foreground'}`}
                  aria-current={selected ? 'true' : undefined}
                  data-testid={`shadow-parameter-option-${parameter.key}`}
                >
                  <Icon size={14} className="shrink-0 text-primary" aria-hidden="true" />
                  <span>{parameter.label}</span>
                  <span className="ml-auto font-mono text-[10px] tabular-nums">{value}{parameter.unit}</span>
                  <span className="flex h-2 w-2 items-center justify-center" aria-hidden="true">
                    {selected && <span className="h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_7px_rgba(0,245,255,0.95)]" />}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="min-w-0 flex-1">
          <Slider
            min={activeParameterOption.min}
            max={activeParameterOption.max}
            step={1}
            value={[activeParameterValue]}
            onValueChange={([value]) => setShadowParameterValue(activeShadowMode, activeParameter, value)}
            className="w-full"
            aria-label={`${activeLabel} ${activeParameterOption.label}`}
            data-testid={`shadow-slider-${activeParameter}`}
          />
        </div>
        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[10px] tabular-nums text-primary"
          data-testid="shadow-active-value"
        >
          {activeParameterValue}{activeParameterOption.unit}
        </span>
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-dock-toggle="true"
          aria-label={expanded ? 'Collapse shadow controls' : 'Expand shadow controls'}
          aria-expanded={expanded}
          data-testid="shadow-studio-toggle"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}