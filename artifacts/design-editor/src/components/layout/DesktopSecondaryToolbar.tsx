import TrueScaleControl from '@/components/truescale/TrueScale';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { FabricObject } from 'fabric';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  CopyPlus,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  Group,
  Link2,
  Link2Off,
  Lock,
  Magnet,
  Palette,
  Ruler,
  RotateCw,
  SquareDashed,
  Trash2,
  Unlock,
  Ungroup,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Crop,
  Undo2,
  CaseSensitive,
  PenLine,
  Blend,
  Type,
} from 'lucide-react';
import type { AlignType, CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import ShadowIcon from '@/components/icons/ShadowIcon';
import ColorPicker from '@/components/editor/ColorPicker';
import FontPicker, { SYSTEM_FONTS } from '@/components/editor/FontPicker';
import { formatRgba, parseColor } from '@/components/editor/colorUtils';
import { applyCharacterRangeStyle, getCharacterCount, getCharacterRangeStyleState } from '@/lib/characterStyles';
import type { ActivePanel } from '@/store/editorStore';
import type { IText } from 'fabric';
import type { CanvasTextProperties } from '@/types/canvas';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatSize } from '@/lib/units';
import { BRUSH_BLENDS, BRUSH_SYMMETRIES, type BrushBlend } from '@/lib/brushTips';
import { SymmetryIcon } from '@/components/editor/BrushTipWidgets';

interface DesktopSecondaryToolbarProps {
  controller: CanvasController;
  /** Opens a right-dock panel (never toggles it shut). */
  onFocusPanel: (panel: Exclude<ActivePanel, null>) => void;
  onCrop: () => void;
  cornerRadius: number;
  cornerRadiusMax: number;
  onCornerRadiusChange: (value: number) => void;
}

const ACCENT = '#00f2fe';
const BAR_BG = '#0d1117';
const BAR_BORDER = '#1e2530';
const MAX_TRANSFORM_DIMENSION = 3000;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/* ───────────────────────── building blocks ───────────────────────── */

interface BarButtonProps {
  label: string;
  shortcut?: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Toggle buttons: highlighted while on. */
  pressed?: boolean;
  testId: string;
}

/**
 * Compact icon button with a hover tooltip.
 *
 * Disabled buttons stay hoverable (aria-disabled rather than the native
 * attribute) so the tooltip still explains what the button does. mousedown is
 * prevented so clicking a button never steals focus from the canvas, which
 * keeps Space / Enter / Delete shortcuts working right after a click.
 */
function BarButton({ label, shortcut, icon, onClick, disabled, pressed, testId }: BarButtonProps) {
  const isToggle = pressed !== undefined;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-disabled={disabled || undefined}
          aria-pressed={isToggle ? pressed : undefined}
          data-testid={testId}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (!disabled) onClick();
          }}
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border border-transparent text-[#c4ccd8] transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00f2fe] aria-disabled:cursor-not-allowed aria-disabled:text-[#c4ccd8]/25 aria-disabled:hover:bg-transparent aria-disabled:hover:text-[#c4ccd8]/25"
          style={
            pressed
              ? {
                  color: ACCENT,
                  background: 'rgba(0,242,254,0.12)',
                  borderColor: 'rgba(0,242,254,0.35)',
                }
              : undefined
          }
        >
          {icon}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {label}
        {shortcut ? <span className="ml-2 opacity-70">{shortcut}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <div className="mx-1 h-[18px] w-px flex-shrink-0" style={{ background: BAR_BORDER }} aria-hidden="true" />;
}

interface NumFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
  testId: string;
}

/**
 * Small labelled number input. It shows the live value from the canvas while
 * idle and lets the user type freely while focused; the value is applied on
 * Enter or blur, and Escape restores the canvas value.
 */
function NumField({ label, value, min, max, disabled, onCommit, testId }: NumFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft);
    if (!draft.trim() || !Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const next = clamp(Math.round(parsed), min, max);
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <label className="flex flex-shrink-0 items-center gap-1 text-[11px] font-medium text-[#8b95a5]">
      <span aria-hidden="true">{label}</span>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label === 'W' ? 'Width' : label === 'H' ? 'Height' : label}
        data-testid={testId}
        value={draft}
        disabled={disabled}
        onFocus={(event) => {
          focusedRef.current = true;
          event.currentTarget.select();
        }}
        onBlur={() => {
          focusedRef.current = false;
          commit();
        }}
        onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(String(value));
            event.currentTarget.blur();
          }
        }}
        className="h-6 w-[52px] rounded-md border bg-[#11141A] px-1.5 text-center font-mono text-[11px] text-white outline-none transition-colors focus:border-[#00f2fe] disabled:opacity-40"
        style={{ borderColor: BAR_BORDER }}
      />
    </label>
  );
}

function TextButton({ children, onClick, pressed, testId }: { children: ReactNode; onClick: () => void; pressed?: boolean; testId: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`flex h-6 flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00f2fe] ${pressed ? 'bg-[#00f2fe]/10 text-[#00f2fe]' : 'text-[#c4ccd8]'}`}
    >
      {children}
    </button>
  );
}

function Swatch({ label, value, onChange, testId }: { label: string; value: string; onChange: (color: string) => void; testId: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid={testId} aria-label={label} title={label} className="flex h-7 flex-shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] text-[#8b95a5] hover:bg-white/5">
          {label}
          <span className="h-4 w-4 rounded border border-white/25" style={{ background: value }} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[10000] w-64 border-[#1e2530] bg-[#11141A] p-3">
        <ColorPicker value={value} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}

function RangeField({ label, value, min, max, unit, onChange, testId }: { label: string; value: number; min: number; max: number; unit: string; onChange: (value: number) => void; testId: string }) {
  return (
    <label className="flex flex-shrink-0 items-center gap-1.5 text-[11px] text-[#8b95a5]">
      {label}
      <input type="range" min={min} max={max} value={value} data-testid={testId} onChange={(event) => onChange(Number(event.target.value))} className="w-24 accent-[#00f2fe]" />
      <span className="w-10 font-mono text-white">{value}{unit}</span>
    </label>
  );
}

const colorValue = (color: unknown, fallback: string) =>
  typeof color === 'string' && color ? formatRgba(parseColor(color)) : fallback;

/* ───────────────────────── toolbar ───────────────────────── */

/**
 * Secondary action & context toolbar shown directly beneath the desktop menu
 * bar (desktop layout only; WorkspaceLayout never renders it on mobile).
 *
 * It owns no editing logic or document state: every button calls an existing
 * CanvasController method (which already pushes undo history) or dispatches an
 * existing editor-store action, exactly like the menu bar items do.
 */
export default function DesktopSecondaryToolbar({ controller, onFocusPanel, onCrop, cornerRadius, cornerRadiusMax, onCornerRadiusChange }: DesktopSecondaryToolbarProps) {
  const { state, dispatch } = useEditor();
  const [aspectLinked, setAspectLinked] = useState(true);
  // Bumped when the canvas changes an object in place (resize / rotate /
  // move) and after clipboard actions, so readouts and enabled states refresh.
  const [, setTick] = useState(0);

  const selectionCount = state.selectedObjectIds.length;
  const hasSelection = selectionCount > 0;
  const brushActive = state.activeTool === 'brush';

  const activeObject: FabricObject | null = hasSelection
    ? controller.selectedObject ?? controller.getCanvas()?.getActiveObject() ?? null
    : null;
  const isLocked = activeObject?.selectable === false;
  const canGroup = selectionCount >= 2;
  const canUngroup = selectionCount === 1 && activeObject?.type === 'group';

  /* Refresh readouts while the selected object is transformed on the canvas. */
  useEffect(() => {
    const canvas = controller.getCanvas() as unknown as {
      on: (event: string, handler: () => void) => void;
      off: (event: string, handler: () => void) => void;
    } | null;
    if (!canvas || !hasSelection) return undefined;

    let frame = 0;
    const refresh = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setTick((tick) => tick + 1);
      });
    };
    const events = ['object:modified', 'object:scaling', 'object:rotating', 'object:moving'];
    events.forEach((name) => canvas.on(name, refresh));
    return () => {
      events.forEach((name) => canvas.off(name, refresh));
      if (frame) cancelAnimationFrame(frame);
    };
    // The canvas instance is stable; re-subscribe when the selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSelection, state.selectedObjectIds, controller.selectedObject]);

  const refresh = useCallback(() => setTick((tick) => tick + 1), []);

  /** Run an action on the active canvas object (same pattern as the menu bar). */
  const withActive = (action: (obj: FabricObject) => void) => () => {
    const obj = controller.getCanvas()?.getActiveObject();
    if (obj) action(obj);
  };

  const align = (type: AlignType) => () => controller.alignObjects(type);

  /* Width / height from the live object, applied the same way the Transform
     panel does it (scale relative to the object's base size). */
  // Read straight from the object each render; the canvas-event tick above
  // re-renders this component whenever the object is resized in place.
  const scaledSize = activeObject
    ? {
        width: Math.max(1, Math.round(activeObject.getScaledWidth())),
        height: Math.max(1, Math.round(activeObject.getScaledHeight())),
      }
    : { width: 0, height: 0 };

  const applyDimension = (axis: 'width' | 'height') => (requested: number) => {
    const canvas = controller.getCanvas();
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj) return;

    const currentWidth = Math.max(0.001, obj.getScaledWidth());
    const currentHeight = Math.max(0.001, obj.getScaledHeight());
    let nextWidth = currentWidth;
    let nextHeight = currentHeight;

    if (axis === 'width') {
      nextWidth = clamp(requested, 1, MAX_TRANSFORM_DIMENSION);
      if (aspectLinked) nextHeight = nextWidth * (currentHeight / currentWidth);
    } else {
      nextHeight = clamp(requested, 1, MAX_TRANSFORM_DIMENSION);
      if (aspectLinked) nextWidth = nextHeight * (currentWidth / currentHeight);
    }
    if (aspectLinked) {
      const overflow = Math.max(nextWidth, nextHeight) / MAX_TRANSFORM_DIMENSION;
      if (overflow > 1) {
        nextWidth /= overflow;
        nextHeight /= overflow;
      }
    }

    const baseWidth = Math.max(0.001, Math.abs(obj.width || 1));
    const baseHeight = Math.max(0.001, Math.abs(obj.height || 1));
    obj.set({ scaleX: nextWidth / baseWidth, scaleY: nextHeight / baseHeight });
    obj.setCoords();
    canvas.requestRenderAll();
    controller.commitChange();
    refresh();
  };

  /* ── contextual controls ── */
  const canvas = controller.getCanvas();
  const type = activeObject?.type ?? '';
  const isText = ['i-text', 'text', 'textbox'].includes(type);
  const isImage = type === 'image';
  const isShape = !!activeObject && !isText && !isImage && type !== 'group';
  const textObj = isText ? (activeObject as IText & CanvasTextProperties) : null;

  const mode =
    brushActive ? 'brush'
    : state.activePanel === 'eraser' ? 'eraser'
    : state.activeTool === 'pan' || state.activePanel === 'zoom' ? 'canvas'
    : selectionCount > 1 ? 'multi'
    : textObj ? 'text'
    : activeObject ? (isImage ? 'image' : isShape ? 'shape' : 'group')
    : 'canvas';

  /** Apply Fabric properties and record one history entry. */
  const applyProps = (props: Record<string, unknown>) => {
    if (!activeObject || !canvas) return;
    activeObject.set(props);
    activeObject.dirty = true;
    activeObject.setCoords();
    canvas.requestRenderAll();
    controller.commitChange();
    refresh();
  };

  /* Text: same steps as the Typography / Text panels. */
  const applyText = (props: Record<string, unknown>) => {
    if (!textObj) return;
    textObj.set(props);
    textObj.initDimensions();
    const gradient = (textObj as unknown as { _gradientConfig?: {
      type?: 'linear' | 'radial' | 'angular'; stops?: { offset: number; color: string }[];
      radialRadius?: number | null; angleDeg?: number; origin?: { x: number; y: number };
    } })._gradientConfig;
    if (!('fill' in props) && gradient?.type && gradient.stops?.length) {
      controller.applyGradientFill(textObj, gradient.type, gradient.stops, gradient.radialRadius ?? undefined, gradient.angleDeg ?? 0, gradient.origin ?? { x: 0.5, y: 0.5 }, false);
    }
    applyProps({});
  };

  const textLength = textObj ? getCharacterCount(textObj.text || '') : 0;
  // Highlighted characters while editing, otherwise the whole text.
  const textRange: [number, number] =
    textObj?.isEditing && textObj.selectionEnd > textObj.selectionStart
      ? [textObj.selectionStart, textObj.selectionEnd - 1]
      : [0, textLength - 1];
  const textStyle = textObj && textLength > 0 ? getCharacterRangeStyleState(textObj, ...textRange) : null;

  const styleText = (patch: Parameters<typeof applyCharacterRangeStyle>[3]) => {
    if (!textObj || textLength === 0) return;
    applyCharacterRangeStyle(textObj, ...textRange, patch);
    applyProps({});
  };

  const applyFont = (font: string) => {
    const target = textObj;
    applyText({ fontFamily: font });
    dispatch({ type: 'SET_RECENT_FONTS', payload: [font, ...state.recentFonts.filter((f) => f !== font)].slice(0, 6) });
    document.fonts?.load?.(`16px "${font}"`).then(() => {
      target?.initDimensions();
      target?.setCoords();
      if (target) target.dirty = true;
      controller.getCanvas()?.requestRenderAll();
    }).catch(() => undefined);
  };

  const button = (label: string, icon: ReactNode, onClick: () => void, testId: string, extra?: { disabled?: boolean; pressed?: boolean; shortcut?: string }) => (
    <BarButton label={label} icon={icon} onClick={() => { onClick(); refresh(); }} testId={testId} {...extra} />
  );

  const opacity = activeObject ? (
    <NumField label="Opacity" value={Math.round((activeObject.opacity ?? 1) * 100)} min={0} max={100} disabled={isLocked}
      onCommit={(v) => { controller.applyObjectOpacity(activeObject, v / 100); refresh(); }} testId="toolbar-opacity" />
  ) : null;

  const shadows = <TextButton onClick={() => onFocusPanel('shadows')} testId="toolbar-shadows"><ShadowIcon size={13} />Shadow</TextButton>;

  const alignButtons = (
    <>
      {button('Align left', <AlignStartVertical size={15} />, align('left'), 'toolbar-align-left')}
      {button('Align center', <AlignCenterVertical size={15} />, align('centerH'), 'toolbar-align-center')}
      {button('Align right', <AlignEndVertical size={15} />, align('right'), 'toolbar-align-right')}
      {button('Align top', <AlignStartHorizontal size={15} />, align('top'), 'toolbar-align-top')}
      {button('Align middle', <AlignCenterHorizontal size={15} />, align('centerV'), 'toolbar-align-middle')}
      {button('Align bottom', <AlignEndHorizontal size={15} />, align('bottom'), 'toolbar-align-bottom')}
    </>
  );

  const orderButtons = (
    <>
      {button('Bring to front', <ArrowUpToLine size={15} />, withActive(controller.bringToFront), 'toolbar-bring-to-front')}
      {button('Bring forward', <ArrowUp size={15} />, withActive(controller.bringForward), 'toolbar-bring-forward')}
      {button('Send backward', <ArrowDown size={15} />, withActive(controller.sendBackward), 'toolbar-send-backward')}
      {button('Send to back', <ArrowDownToLine size={15} />, withActive(controller.sendToBack), 'toolbar-send-to-back')}
    </>
  );

  const editButtons = (
    <>
      {button('Duplicate', <CopyPlus size={15} />, () => controller.duplicateSelected(), 'toolbar-duplicate', { shortcut: 'Ctrl+D' })}
      {button('Delete', <Trash2 size={15} />, () => controller.deleteSelected(), 'toolbar-delete', { shortcut: 'Del' })}
    </>
  );

  const flipButtons = (
    <>
      {button('Flip horizontal', <FlipHorizontal2 size={15} />, () => controller.flipHorizontal(), 'toolbar-flip-h')}
      {button('Flip vertical', <FlipVertical2 size={15} />, () => controller.flipVertical(), 'toolbar-flip-v')}
    </>
  );

  /* Secondary actions for any selection, after the type-specific controls. */
  const moreButtons = activeObject ? (
    <>
      <Divider />
      <NumField label="W" value={scaledSize.width} min={1} max={MAX_TRANSFORM_DIMENSION} disabled={isLocked} onCommit={applyDimension('width')} testId="toolbar-width" />
      {button(aspectLinked ? 'Proportions linked' : 'Proportions unlinked', aspectLinked ? <Link2 size={14} /> : <Link2Off size={14} />, () => setAspectLinked((linked) => !linked), 'toolbar-aspect-link', { pressed: aspectLinked })}
      <NumField label="H" value={scaledSize.height} min={1} max={MAX_TRANSFORM_DIMENSION} disabled={isLocked} onCommit={applyDimension('height')} testId="toolbar-height" />
      {button('Rotate 90°', <RotateCw size={15} />, () => controller.rotate90(), 'toolbar-rotate-90')}
      {button(isLocked ? 'Unlock' : 'Lock', isLocked ? <Unlock size={15} /> : <Lock size={15} />, withActive(controller.toggleLock), 'toolbar-lock', { pressed: isLocked })}
      {button('Copy style', <Palette size={15} />, () => controller.copyStyle(), 'toolbar-copy-style')}
      {button('Paste style', <ClipboardPaste size={15} />, () => controller.pasteStyle(), 'toolbar-paste-style', { disabled: !controller.hasStyleClipboard() })}
    </>
  ) : null;

  let content: ReactNode;
  if (mode === 'brush') {
    content = (
      <>
        <RangeField label="Size" value={state.brushSize} min={1} max={100} unit="px" onChange={(payload) => dispatch({ type: 'SET_BRUSH_SIZE', payload })} testId="toolbar-brush-size" />
        <RangeField label="Opacity" value={state.brushOpacity} min={0} max={100} unit="%" onChange={(payload) => dispatch({ type: 'SET_BRUSH_OPACITY', payload })} testId="toolbar-brush-opacity" />
        <Swatch label="Color" value={state.brushColor} onChange={(payload) => dispatch({ type: 'SET_BRUSH_COLOR', payload })} testId="toolbar-brush-color" />
        <label className="flex flex-shrink-0 items-center gap-1.5 text-[11px] text-[#8b95a5]">
          Blend
          <select
            value={state.brushBlend}
            onChange={(event) => dispatch({ type: 'SET_BRUSH_BLEND', payload: event.target.value as BrushBlend })}
            data-testid="toolbar-brush-blend"
            className="h-6 [color-scheme:dark] rounded-md border border-white/10 bg-[#11141A] px-1.5 text-[11px] text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00f2fe]"
          >
            {BRUSH_BLENDS.map((blend) => (
              <option key={blend.id} value={blend.id}>{blend.label}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-shrink-0 items-center gap-0.5" role="group" aria-label="Brush symmetry" data-testid="toolbar-brush-symmetry">
          <span className="mr-1 text-[11px] text-[#8b95a5]">Symmetry</span>
          {BRUSH_SYMMETRIES.map(({ id, label }) => {
            const pressed = state.brushSymmetry === id;
            return (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={`Symmetry: ${label}`}
                aria-pressed={pressed}
                data-testid={`toolbar-brush-symmetry-${id}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => dispatch({ type: 'SET_BRUSH_SYMMETRY', payload: id })}
                className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00f2fe] ${pressed ? 'border-[#00f2fe]/50 bg-[#00f2fe]/10 text-[#00f2fe]' : 'border-transparent text-[#c4ccd8] hover:bg-white/5'}`}
              >
                <SymmetryIcon mode={id} size={14} />
              </button>
            );
          })}
        </div>
        {button('Undo', <Undo2 size={15} />, () => controller.undo(), 'toolbar-brush-undo', { shortcut: 'Ctrl+Z', disabled: !state.canUndo })}
      </>
    );
  } else if (mode === 'eraser') {
    // Filled by the Eraser panel (CutoutPanel), which owns the eraser settings.
    content = <div id="desktop-eraser-options" className="flex flex-shrink-0 items-center gap-3" />;
  } else if (mode === 'text' && textObj) {
    content = (
      <>
        {/* Portalled so the picker's dropdown is not clipped by the scrolling bar. */}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" data-testid="toolbar-font-family" aria-label="Font family" className="h-6 w-36 flex-shrink-0 truncate rounded-md border border-[#1e2530] bg-[#11141A] px-2 text-left text-[11px] text-white hover:border-[#00f2fe]">
              {textObj.fontFamily || 'Inter'}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="z-[10000] w-72 border-[#1e2530] bg-[#11141A] p-2">
            <FontPicker value={textObj.fontFamily || 'Inter'} onChange={applyFont} systemFonts={SYSTEM_FONTS} customFonts={state.customFonts} data-testid="toolbar-font-picker" />
          </PopoverContent>
        </Popover>
        <NumField label="Size" value={Math.round(textObj.fontSize || 48)} min={8} max={300} disabled={isLocked}
          onCommit={(size) => applyText({ fontSize: size, charSpacing: ((textObj.charSpacing || 0) * (textObj.fontSize || size)) / size })} testId="toolbar-font-size" />
        <Swatch label="Color" value={colorValue(textStyle?.fill ?? textObj.fill, '#FFFFFF')} testId="toolbar-text-color"
          onChange={(fill) => {
            textObj.set('fill', fill);
            if (textLength > 0) applyCharacterRangeStyle(textObj, ...textRange, { fill });
            applyProps({});
          }} />
        {button('Bold', <Bold size={15} />, () => styleText({ fontWeight: textStyle?.fontWeight === 'bold' ? 'normal' : 'bold' }), 'toolbar-bold', { pressed: textStyle?.fontWeight === 'bold' })}
        {button('Italic', <Italic size={15} />, () => styleText({ fontStyle: textStyle?.fontStyle === 'italic' ? 'normal' : 'italic' }), 'toolbar-italic', { pressed: textStyle?.fontStyle === 'italic' })}
        {button('Text align left', <AlignLeft size={15} />, () => applyText({ textAlign: 'left' }), 'toolbar-text-left', { pressed: textObj.textAlign === 'left' })}
        {button('Text align center', <AlignCenter size={15} />, () => applyText({ textAlign: 'center' }), 'toolbar-text-center', { pressed: textObj.textAlign === 'center' })}
        {button('Text align right', <AlignRight size={15} />, () => applyText({ textAlign: 'right' }), 'toolbar-text-right', { pressed: textObj.textAlign === 'right' })}
        {opacity}
        <TextButton onClick={() => onFocusPanel('typography')} testId="toolbar-typography"><CaseSensitive size={14} />Typography</TextButton>
        <Divider />
        {orderButtons}
        {editButtons}
        {moreButtons}
      </>
    );
  } else if (mode === 'shape' && activeObject) {
    content = (
      <>
        <NumField label="Stroke width" value={activeObject.stroke ? Math.round(activeObject.strokeWidth || 0) : 0} min={0} max={100} disabled={isLocked}
          onCommit={(strokeWidth) => applyProps({ strokeWidth, stroke: activeObject.stroke || '#000000' })} testId="toolbar-stroke-width" />
        <TextButton onClick={() => onFocusPanel('stroke')} testId="toolbar-stroke"><PenLine size={13} />More stroke</TextButton>
        {type === 'rect' ? (
          <NumField label="Radius" value={Math.round(cornerRadius)} min={0} max={cornerRadiusMax} disabled={isLocked} onCommit={onCornerRadiusChange} testId="toolbar-radius" />
        ) : null}
        {opacity}
        {shadows}
        <Divider />
        {alignButtons}
        {orderButtons}
        {editButtons}
        {flipButtons}
        {moreButtons}
      </>
    );
  } else if (mode === 'image') {
    content = (
      <>
        <TextButton onClick={onCrop} testId="toolbar-crop"><Crop size={13} />Crop</TextButton>
        {flipButtons}
        {opacity}
        <TextButton onClick={() => onFocusPanel('filterGallery')} testId="toolbar-filters"><Blend size={13} />Filters</TextButton>
        {shadows}
        <Divider />
        {alignButtons}
        {orderButtons}
        {editButtons}
        {moreButtons}
      </>
    );
  } else if (mode === 'multi' || mode === 'group') {
    content = (
      <>
        <span className="flex-shrink-0 whitespace-nowrap text-[11px] text-[#8b95a5]" data-testid="toolbar-selection-count">
          {mode === 'multi' ? `${selectionCount} selected` : 'Group'}
        </span>
        {alignButtons}
        {button('Distribute horizontally (3+ layers)', <AlignHorizontalDistributeCenter size={15} />, () => controller.distributeObjects('horizontal'), 'toolbar-distribute-h', { disabled: selectionCount < 3 })}
        {button('Distribute vertically (3+ layers)', <AlignVerticalDistributeCenter size={15} />, () => controller.distributeObjects('vertical'), 'toolbar-distribute-v', { disabled: selectionCount < 3 })}
        <Divider />
        {button('Group', <Group size={15} />, () => controller.groupSelected(), 'toolbar-group', { disabled: !canGroup, shortcut: 'Ctrl+G' })}
        {button('Ungroup', <Ungroup size={15} />, () => controller.ungroupSelected(), 'toolbar-ungroup', { disabled: !canUngroup, shortcut: 'Ctrl+Shift+G' })}
        {editButtons}
        {opacity}
        {orderButtons}
        {flipButtons}
        {moreButtons}
      </>
    );
  } else {
    const zoom = Math.round(controller.zoom * 100);
    content = (
      <>
        <TextButton onClick={() => controller.resetZoom()} testId="toolbar-zoom-fit">Fit</TextButton>
        {[50, 100, 200].map((level) => (
          <TextButton key={level} pressed={zoom === level} onClick={() => controller.setZoomLevel(level)} testId={`toolbar-zoom-${level}`}>{level}%</TextButton>
        ))}
        <TrueScaleControl controller={controller} />
        <Divider />
        <TextButton onClick={() => dispatch({ type: 'OPEN_CANVAS_SIZE' })} testId="toolbar-artboard-size">
          {formatSize(state.canvasSize.width, state.canvasSize.height, state.canvasUnit, state.canvasDpi)}
        </TextButton>
        <TextButton onClick={() => onFocusPanel('canvasBg')} testId="toolbar-background"><Palette size={13} />Background</TextButton>
        {state.activePanel === 'text' ? (
          <TextButton onClick={() => onFocusPanel('text')} testId="toolbar-text-panel"><Type size={13} />Select a text layer to style it</TextButton>
        ) : null}
        <Divider />
        {button('Snapping', <Magnet size={15} />, () => dispatch({ type: 'TOGGLE_SNAP' }), 'toolbar-snap', { pressed: state.snapToGrid })}
        {button('Grid', <Grid3x3 size={15} />, () => dispatch({ type: 'TOGGLE_GRID' }), 'toolbar-grid', { pressed: state.gridEnabled, shortcut: 'Shift+G' })}
        {button('Guides', <SquareDashed size={15} />, () => dispatch({ type: 'TOGGLE_GUIDES' }), 'toolbar-guides', { pressed: state.showGuides })}
        {button('Rulers', <Ruler size={15} />, () => dispatch({ type: 'TOGGLE_RULERS' }), 'toolbar-rulers', { pressed: state.showRulers })}
      </>
    );
  }

  return (
    <div
      className="flex h-[38px] w-full min-w-0 flex-shrink-0 items-center px-2"
      style={{ background: BAR_BG, borderBottom: `1px solid ${BAR_BORDER}` }}
      role="toolbar"
      aria-label={`${mode} properties`}
      data-testid="desktop-secondary-toolbar"
    >
      {/* Single row; scrolls inside itself on narrow windows (wheel included). */}
      <div
        key={mode}
        data-testid="toolbar-context"
        onWheel={(event) => { event.currentTarget.scrollLeft += event.deltaY; }}
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {content}
      </div>
    </div>
  );
}
