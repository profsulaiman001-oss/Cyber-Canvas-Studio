import { useCallback, useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { FabricObject, Shadow } from 'fabric';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Droplets,
  Eye,
  MoveHorizontal,
  MoveVertical,
  RotateCw,
  Ruler,
  ChevronsUpDown,
  Anchor,
  ArrowDownUp,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_CAST_SHADOW,
  DEFAULT_CONTACT_SHADOW,
  installGroundShadowHook,
  normalizeCastShadow,
  normalizeContactShadow,
  type CastValues,
  type ContactValues,
} from '@/lib/groundShadow';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ShadowSettingsModal, { SHADOW_MODE_OPTIONS, type ShadowMode } from './ShadowSettingsModal';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';

interface ShadowsPanelProps {
  controller: CanvasController;
}

interface ShadowParameterOption {
  key: string;
  label: string;
  icon: LucideIcon;
  min: number;
  max: number;
  unit: string;
}

const DROP_INNER_PARAMETERS: ShadowParameterOption[] = [
  { key: 'blur', label: 'Blur', icon: Droplets, min: 0, max: 100, unit: '' },
  { key: 'offsetX', label: 'Offset X', icon: MoveHorizontal, min: -100, max: 100, unit: '' },
  { key: 'offsetY', label: 'Offset Y', icon: MoveVertical, min: -100, max: 100, unit: '' },
  { key: 'opacity', label: 'Opacity', icon: Eye, min: 0, max: 100, unit: '%' },
];

const CONTACT_PARAMETERS: ShadowParameterOption[] = [
  { key: 'elevation', label: 'Hover Height', icon: ArrowDownToLine, min: -150, max: 150, unit: 'px' },
  { key: 'widthScale', label: 'Width Scale', icon: MoveHorizontal, min: 30, max: 160, unit: '%' },
  { key: 'depth', label: 'Floor Depth', icon: ChevronsUpDown, min: 10, max: 100, unit: '%' },
  { key: 'core', label: 'Contact Core', icon: CircleDot, min: 0, max: 100, unit: '%' },
  { key: 'blur', label: 'Blur', icon: Droplets, min: 0, max: 100, unit: '' },
  { key: 'opacity', label: 'Opacity', icon: Eye, min: 0, max: 100, unit: '%' },
  { key: 'offsetX', label: 'Offset X', icon: ArrowDownUp, min: -100, max: 100, unit: 'px' },
];

const CAST_PARAMETERS: ShadowParameterOption[] = [
  { key: 'angle', label: 'Cast Angle', icon: RotateCw, min: -75, max: 75, unit: '\u00B0' },
  { key: 'stretch', label: 'Stretch', icon: Ruler, min: 20, max: 200, unit: '%' },
  { key: 'squash', label: 'Squash', icon: ChevronsUpDown, min: 10, max: 100, unit: '%' },
  { key: 'anchorY', label: 'Anchor Y', icon: Anchor, min: -100, max: 100, unit: 'px' },
  { key: 'blur', label: 'Blur', icon: Droplets, min: 0, max: 100, unit: '' },
  { key: 'opacity', label: 'Opacity', icon: Eye, min: 0, max: 100, unit: '%' },
];

const PARAMETERS_BY_MODE: Record<ShadowMode, ShadowParameterOption[]> = {
  drop: DROP_INNER_PARAMETERS,
  inner: DROP_INNER_PARAMETERS,
  contact: CONTACT_PARAMETERS,
  cast: CAST_PARAMETERS,
};

const DEFAULT_PARAMETER_BY_MODE: Record<ShadowMode, string> = {
  drop: 'blur',
  inner: 'blur',
  contact: 'elevation',
  cast: 'angle',
};

function stripEnabled<T extends { enabled: boolean }>(config: T): Omit<T, 'enabled'> {
  const { enabled: _enabled, ...values } = config;
  void _enabled;
  return values;
}

const CONTACT_DEFAULT_VALUES: ContactValues = stripEnabled(DEFAULT_CONTACT_SHADOW);
const CAST_DEFAULT_VALUES: CastValues = stripEnabled(DEFAULT_CAST_SHADOW);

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
 * Every shadow type (Drop, Inner, Contact, Cast) has its own On/Off switch,
 * shown in the quick bar and in Shadow Studio for the selected type only.
 *
 * A shadow is painted when its switch is On AND it has something to draw:
 *
 *   painted  =  enabled  AND  opacity > 0  AND  (blur > 0  OR  offsetX !== 0  OR  offsetY !== 0)
 *
 * Switching a type Off keeps its parameters, so switching it back On restores
 * the exact same look. A pristine all-zero type is seeded with a visible
 * default the first time it is switched On.
 */
interface ShadowValues {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
}

const DEFAULT_ACTIVATION_OPACITY = 60;
/** Look given to a Drop / Inner shadow that is switched On while still all-zero. */
const DEFAULT_ACTIVATION_SHADOW = { blur: 12, offsetX: 4, offsetY: 4 };

type ShadowEnabledMap = Record<ShadowMode, boolean>;
const ALL_OFF: ShadowEnabledMap = { drop: false, inner: false, contact: false, cast: false };

/**
 * Drop Shadow lives on Fabric's own `shadow` property, which cannot be
 * disabled without being cleared. While Drop Shadow is switched Off its
 * parameters are parked in this optional plain-JSON property (part of the
 * layer's serialized state, absent on every older project) so they come back
 * untouched when it is switched On again.
 */
type DropShadowStash = ShadowValues | null | undefined;

const EMPTY_SHADOW: ShadowValues = { color: '#000000', blur: 0, offsetX: 0, offsetY: 0, opacity: 0 };

function isShadowActive(values: ShadowValues): boolean {
  return values.opacity > 0 && (values.blur > 0 || values.offsetX !== 0 || values.offsetY !== 0);
}

function isShadowActiveIgnoringOpacity(values: ShadowValues): boolean {
  return values.blur > 0 || values.offsetX !== 0 || values.offsetY !== 0;
}

/** Modes that keep the original drop / inner shadow behavior. */
type FlatShadowMode = 'drop' | 'inner';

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
  const [activeParameters, setActiveParameters] = useState<Record<ShadowMode, string>>(DEFAULT_PARAMETER_BY_MODE);
  const [parameterMenuOpen, setParameterMenuOpen] = useState(false);
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  // Per-type On/Off. Each shadow type is switched independently; the toggle in
  // the quick bar and in Shadow Studio both read / write this one map.
  const [enabledModes, setEnabledModes] = useState<ShadowEnabledMap>(ALL_OFF);
  const [shadows, setShadows] = useState<Record<FlatShadowMode, ShadowValues>>({
    drop: EMPTY_SHADOW,
    inner: EMPTY_SHADOW,
  });
  // Contact / Cast keep their values even at 0% opacity (like a normal effect
  // panel) and fall back to studio defaults until the layer has been touched.
  const [contact, setContact] = useState<ContactValues>(CONTACT_DEFAULT_VALUES);
  const [cast, setCast] = useState<CastValues>(CAST_DEFAULT_VALUES);

  // Reads the real shadow state off the selected object (selection change,
  // undo/redo restore, etc.) so the sliders always mirror the canvas.
  const syncFromObj = useCallback(() => {
    if (!obj) return;
    const object = obj as FabricObject & Record<string, unknown>;
    const shadow = object.shadow as Shadow | null;
    const glow = object._glow as { enabled?: boolean } | undefined;
    const multiplier = obj.type === 'image' ? 2 : 1;

    const dropOn = !!(shadow && !glow?.enabled);
    const dropStash = object._dropShadowOff as DropShadowStash;
    const drop: ShadowValues = shadow && !glow?.enabled
      ? {
          color: parseColorToHex(shadow.color || '#000000'),
          blur: Math.round((shadow.blur || 0) / multiplier),
          offsetX: Math.round((shadow.offsetX || 0) / multiplier),
          offsetY: Math.round((shadow.offsetY || 0) / multiplier),
          opacity: parseAlphaPercent(shadow.color || 'rgba(0,0,0,0.8)'),
        }
      : dropStash && typeof dropStash === 'object'
        ? { ...EMPTY_SHADOW, ...dropStash }
        : EMPTY_SHADOW;

    // Inner shadow keeps its values while disabled (`enabled: false`), which
    // is also what the quick "toggle shadow" action in the editor writes.
    const inner = object._innerShadow as Partial<InnerShadowConfig> | null | undefined;
    const innerValues: ShadowValues = inner
      ? {
          color: parseColorToHex(inner.color || '#000000'),
          blur: inner.blur ?? 0,
          offsetX: inner.offsetX ?? 0,
          offsetY: inner.offsetY ?? 0,
          opacity: inner.opacity ?? 0,
        }
      : EMPTY_SHADOW;

    setShadows({ drop, inner: innerValues });

    const storedContact = normalizeContactShadow(object._contactShadow);
    setContact(storedContact ? stripEnabled(storedContact) : CONTACT_DEFAULT_VALUES);
    const storedCast = normalizeCastShadow(object._castShadow);
    setCast(storedCast ? stripEnabled(storedCast) : CAST_DEFAULT_VALUES);

    setEnabledModes({
      drop: dropOn,
      inner: !!inner?.enabled,
      contact: !!storedContact?.enabled,
      cast: !!storedCast?.enabled,
    });
  }, [obj]);

  useEffect(() => {
    syncFromObj();
    setExpanded(false);
    setParameterMenuOpen(false);
  }, [syncFromObj]);

  // Writes the shadow to the object (or clears it when inactive), repaints,
  // and uses the controller's debounced commitChange() so a slider drag
  // becomes a single undo step - the same convention the drop shadow used.
  //
  // `enabled` is the per-type On/Off switch. Switching a type Off never throws
  // its parameters away: Drop parks them in `_dropShadowOff`, Inner keeps its
  // config with `enabled: false`.
  const applyShadow = useCallback((mode: FlatShadowMode, values: ShadowValues, enabled: boolean) => {
    if (!obj) return;
    const painted = enabled && isShadowActive(values);

    if (mode === 'drop') {
      const multiplier = isImage ? 2 : 1;
      obj.set('shadow', painted ? new Shadow({
        color: hexToRgba(values.color, values.opacity),
        blur: values.blur * multiplier,
        offsetX: values.offsetX * multiplier,
        offsetY: values.offsetY * multiplier,
      }) : null);
      const keep = !enabled && (isShadowActiveIgnoringOpacity(values) || values.opacity > 0);
      (obj as FabricObject & { _dropShadowOff?: DropShadowStash })._dropShadowOff = keep ? { ...values } : undefined;
    } else {
      const pristine = !isShadowActiveIgnoringOpacity(values) && values.opacity === 0;
      const config: InnerShadowConfig | null = pristine ? null : { enabled: painted, ...values };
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

  // Contact / Cast are stored as `_contactShadow` / `_castShadow` (plain JSON,
  // part of the layer's serialized state). They are painted by the render hook
  // in lib/groundShadow.ts, so a slider tick only has to write the config and
  // request a repaint - no object cache is invalidated.
  const applyGround = useCallback((mode: 'contact' | 'cast', values: ContactValues | CastValues, enabled: boolean) => {
    if (!obj) return;
    const target = obj as FabricObject & { _contactShadow?: unknown; _castShadow?: unknown };
    installGroundShadowHook(obj);
    const config = { enabled: enabled && values.opacity > 0, ...values };
    if (mode === 'contact') target._contactShadow = config;
    else target._castShadow = config;
    let parent = obj.group;
    while (parent) {
      parent.dirty = true;
      parent = parent.group;
    }
    controller.getCanvas()?.requestRenderAll();
    controller.commitChange();
  }, [obj, controller]);

  if (!obj || state.activePanel !== 'shadows') return null;

  const isGround = activeShadowMode === 'contact' || activeShadowMode === 'cast';
  const activeEnabled = enabledModes[activeShadowMode];
  const modeOption = SHADOW_MODE_OPTIONS.find(({ key }) => key === activeShadowMode) ?? SHADOW_MODE_OPTIONS[0];
  const current = (
    activeShadowMode === 'contact' ? contact : activeShadowMode === 'cast' ? cast : shadows[activeShadowMode]
  ) as unknown as Record<string, number | string>;
  const activeLabel = modeOption.label;
  const parameterOptions = PARAMETERS_BY_MODE[activeShadowMode];
  const activeParameter = activeParameters[activeShadowMode];
  const activeParameterOption = parameterOptions.find(({ key }) => key === activeParameter) ?? parameterOptions[0];
  const activeParameterValue = Number(current[activeParameterOption.key]) || 0;
  const setActiveParameter = (key: string) => setActiveParameters((all) => ({ ...all, [activeShadowMode]: key }));

  const updateShadow = (mode: FlatShadowMode, patch: Partial<ShadowValues>) => {
    const previous = shadows[mode];
    let next: ShadowValues = { ...previous, ...patch };
    const pristine = previous.blur === 0 && previous.offsetX === 0 && previous.offsetY === 0 && previous.opacity === 0;
    if (pristine && patch.opacity === undefined && isShadowActiveIgnoringOpacity(next)) {
      next = { ...next, opacity: DEFAULT_ACTIVATION_OPACITY };
    }
    setShadows((all) => ({ ...all, [mode]: next }));
    applyShadow(mode, next, enabledModes[mode]);
  };

  // Moving any control of an untouched Contact / Cast shadow switches it on
  // with a sensible opacity, the same way Drop / Inner behave.
  const updateGround = (mode: 'contact' | 'cast', patch: Partial<ContactValues> & Partial<CastValues>) => {
    const field = mode === 'contact' ? '_contactShadow' : '_castShadow';
    const untouched = !(obj as unknown as Record<string, unknown>)[field];
    const previous = mode === 'contact' ? contact : cast;
    let next = { ...previous, ...patch } as ContactValues & CastValues;
    if (untouched && previous.opacity === 0 && patch.opacity === undefined) {
      next = { ...next, opacity: DEFAULT_ACTIVATION_OPACITY };
    }
    if (mode === 'contact') setContact(next as ContactValues);
    else setCast(next as CastValues);
    applyGround(mode, next, enabledModes[mode]);
  };

  const updateContact = (patch: Partial<ContactValues>) => updateGround('contact', patch);
  const updateCast = (patch: Partial<CastValues>) => updateGround('cast', patch);

  const setShadowParameterValue = (mode: ShadowMode, parameter: string, value: number) => {
    if (mode === 'contact') updateContact({ [parameter]: value } as Partial<ContactValues>);
    else if (mode === 'cast') updateCast({ [parameter]: value } as Partial<CastValues>);
    else updateShadow(mode, { [parameter]: value } as Partial<ShadowValues>);
  };

  // Switches ONLY the currently selected shadow type On or Off. The other
  // types are not touched, and the type's parameters are kept either way.
  const setActiveEnabled = (next: boolean) => {
    const mode = activeShadowMode;
    if (mode === 'contact' || mode === 'cast') {
      const previous = mode === 'contact' ? contact : cast;
      const values = next && previous.opacity === 0 ? { ...previous, opacity: DEFAULT_ACTIVATION_OPACITY } : previous;
      if (mode === 'contact') setContact(values as ContactValues);
      else setCast(values as CastValues);
      setEnabledModes((all) => ({ ...all, [mode]: next }));
      applyGround(mode, values, next);
      return;
    }
    let values = shadows[mode];
    if (next) {
      if (values.opacity === 0) values = { ...values, opacity: DEFAULT_ACTIVATION_OPACITY };
      if (!isShadowActiveIgnoringOpacity(values)) values = { ...values, ...DEFAULT_ACTIVATION_SHADOW };
    }
    setShadows((all) => ({ ...all, [mode]: values }));
    setEnabledModes((all) => ({ ...all, [mode]: next }));
    applyShadow(mode, values, next);
  };

  const setActiveColor = (value: string) => {
    const hex = parseColorToHex(value);
    if (activeShadowMode === 'contact') updateContact({ color: hex });
    else if (activeShadowMode === 'cast') updateCast({ color: hex });
    else updateShadow(activeShadowMode, { color: hex });
  };

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="shadows-panel"
    >
      <ShadowSettingsModal
        expanded={expanded}
        mode={activeShadowMode}
        color={String(current.color)}
        blur={isGround ? 0 : shadows[activeShadowMode as FlatShadowMode].blur}
        offsetX={isGround ? 0 : shadows[activeShadowMode as FlatShadowMode].offsetX}
        offsetY={isGround ? 0 : shadows[activeShadowMode as FlatShadowMode].offsetY}
        opacity={isGround ? 0 : shadows[activeShadowMode as FlatShadowMode].opacity}
        contact={contact}
        cast={cast}
        onContactChange={updateContact}
        onCastChange={updateCast}
        enabled={activeEnabled}
        onEnabledChange={setActiveEnabled}
        enabledModes={enabledModes}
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
          open={parameterMenuOpen}
          onOpenChange={setParameterMenuOpen}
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
            {parameterOptions.map((parameter) => {
              const selected = activeParameter === parameter.key;
              const value = Number(current[parameter.key]) || 0;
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
            onValueChange={([value]) => setShadowParameterValue(activeShadowMode, activeParameterOption.key, value)}
            disabled={!activeEnabled}
            className="w-full"
            aria-label={`${activeLabel} ${activeParameterOption.label}`}
            data-testid={`shadow-slider-${activeParameterOption.key}`}
          />
        </div>
        <span
          className="min-w-[42px] shrink-0 text-right font-mono text-[10px] tabular-nums text-primary"
          data-testid="shadow-active-value"
        >
          {activeParameterValue}{activeParameterOption.unit}
        </span>
        <Switch
          checked={activeEnabled}
          onCheckedChange={setActiveEnabled}
          aria-label={`Toggle ${activeLabel}`}
          data-testid="shadow-enabled-toggle"
        />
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