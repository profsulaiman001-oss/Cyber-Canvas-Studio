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
} from 'lucide-react';
import type { AlignType, CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface DesktopSecondaryToolbarProps {
  controller: CanvasController;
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
        aria-label={label === 'W' ? 'Width' : 'Height'}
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

interface RangeFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
  testId: string;
}

function RangeField({ label, value, min, max, suffix, onChange, testId }: RangeFieldProps) {
  return (
    <label className="flex flex-shrink-0 items-center gap-1.5 text-[11px] font-medium text-[#8b95a5]">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        data-testid={testId}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-1 w-20 cursor-pointer"
        style={{ accentColor: ACCENT }}
      />
      <span className="w-9 text-right font-mono text-[11px] text-white">
        {value}
        {suffix}
      </span>
    </label>
  );
}

/* ───────────────────────── toolbar ───────────────────────── */

/**
 * Secondary action & context toolbar shown directly beneath the desktop menu
 * bar (desktop layout only; WorkspaceLayout never renders it on mobile).
 *
 * It owns no editing logic or document state: every button calls an existing
 * CanvasController method (which already pushes undo history) or dispatches an
 * existing editor-store action, exactly like the menu bar items do.
 */
export default function DesktopSecondaryToolbar({ controller }: DesktopSecondaryToolbarProps) {
  const { state, dispatch } = useEditor();
  const [aspectLinked, setAspectLinked] = useState(true);
  // Bumped when the canvas changes an object in place (resize / rotate /
  // move) and after clipboard actions, so readouts and enabled states refresh.
  const [, setTick] = useState(0);
  const bgCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => () => {
    if (bgCommitTimerRef.current) clearTimeout(bgCommitTimerRef.current);
  }, []);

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

  /* Quick background swatch (nothing selected). */
  const bg = state.canvasBg;
  const bgHex = /^#[0-9a-f]{6}$/i.test(bg.color) ? bg.color : '#ffffff';
  const handleBackgroundChange = (color: string) => {
    const next = { ...state.canvasBg, type: 'solid' as const, color };
    dispatch({ type: 'SET_CANVAS_BG', payload: next });
    controller.setCanvasBackground(next);
    if (bgCommitTimerRef.current) clearTimeout(bgCommitTimerRef.current);
    // Dragging the colour picker collapses into a single undo step.
    bgCommitTimerRef.current = setTimeout(() => {
      bgCommitTimerRef.current = null;
      controller.commitChange();
    }, 350);
  };
  const swatchBackground =
    bg.type === 'transparent'
      ? 'repeating-conic-gradient(#3a4250 0% 25%, #1b2029 0% 50%) 50% / 8px 8px'
      : bg.type === 'gradient'
        ? `linear-gradient(135deg, ${bg.gradientStops.map((stop) => stop.color).join(', ')})`
        : bgHex;

  /* ── context section (right side) ── */
  let context: ReactNode;
  if (brushActive) {
    context = (
      <>
        <RangeField
          label="Brush size"
          value={state.brushSize}
          min={1}
          max={100}
          suffix="px"
          onChange={(value) => dispatch({ type: 'SET_BRUSH_SIZE', payload: value })}
          testId="toolbar-brush-size"
        />
        <RangeField
          label="Opacity"
          value={state.brushOpacity}
          min={0}
          max={100}
          suffix="%"
          onChange={(value) => dispatch({ type: 'SET_BRUSH_OPACITY', payload: value })}
          testId="toolbar-brush-opacity"
        />
      </>
    );
  } else if (hasSelection && activeObject) {
    context = (
      <>
        {selectionCount > 1 ? (
          <span className="flex-shrink-0 text-[11px] text-[#8b95a5]" data-testid="toolbar-selection-count">
            {selectionCount} selected
          </span>
        ) : null}
        <NumField
          label="W"
          value={scaledSize.width}
          min={1}
          max={MAX_TRANSFORM_DIMENSION}
          disabled={isLocked}
          onCommit={applyDimension('width')}
          testId="toolbar-width"
        />
        <BarButton
          label={aspectLinked ? 'Proportions linked' : 'Proportions unlinked'}
          icon={aspectLinked ? <Link2 size={14} /> : <Link2Off size={14} />}
          pressed={aspectLinked}
          onClick={() => setAspectLinked((linked) => !linked)}
          testId="toolbar-aspect-link"
        />
        <NumField
          label="H"
          value={scaledSize.height}
          min={1}
          max={MAX_TRANSFORM_DIMENSION}
          disabled={isLocked}
          onCommit={applyDimension('height')}
          testId="toolbar-height"
        />
      </>
    );
  } else {
    context = (
      <>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasSize' })}
              className="h-6 flex-shrink-0 rounded-md px-2 font-mono text-[11px] text-[#c4ccd8] transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00f2fe]"
              data-testid="toolbar-artboard-size"
            >
              {state.canvasSize.width} × {state.canvasSize.height} px
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Canvas size</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <label
              className="relative block h-5 w-5 flex-shrink-0 cursor-pointer overflow-hidden rounded-md border"
              style={{ borderColor: 'rgba(255,255,255,0.25)', background: swatchBackground }}
            >
              <input
                type="color"
                aria-label="Canvas background colour"
                value={bgHex}
                onChange={(event) => handleBackgroundChange(event.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                data-testid="toolbar-background-swatch"
              />
            </label>
          </TooltipTrigger>
          <TooltipContent side="bottom">Canvas background</TooltipContent>
        </Tooltip>
      </>
    );
  }

  const noSelection = !hasSelection;

  return (
    <div
      className="flex h-[38px] w-full min-w-0 flex-shrink-0 items-center gap-1 overflow-hidden px-2"
      style={{ background: BAR_BG, borderBottom: `1px solid ${BAR_BORDER}` }}
      role="toolbar"
      aria-label="Quick actions"
      data-testid="desktop-secondary-toolbar"
    >
      {/* Action groups. Scrolls inside itself on narrow desktop widths so the
          page never gains a horizontal scrollbar. */}
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Quick edit & style */}
        <BarButton label="Duplicate" shortcut="Ctrl+D" icon={<CopyPlus size={15} />} disabled={noSelection} onClick={() => controller.duplicateSelected()} testId="toolbar-duplicate" />
        <BarButton label="Copy style" icon={<Palette size={15} />} disabled={noSelection} onClick={() => { controller.copyStyle(); refresh(); }} testId="toolbar-copy-style" />
        <BarButton label="Paste style" icon={<ClipboardPaste size={15} />} disabled={noSelection || !controller.hasStyleClipboard()} onClick={() => { controller.pasteStyle(); refresh(); }} testId="toolbar-paste-style" />
        <BarButton label="Delete" shortcut="Del" icon={<Trash2 size={15} />} disabled={noSelection} onClick={controller.deleteSelected} testId="toolbar-delete" />

        <Divider />

        {/* Layer arrangement */}
        <BarButton label="Bring to front" shortcut="Ctrl+Shift+]" icon={<ArrowUpToLine size={15} />} disabled={noSelection} onClick={withActive(controller.bringToFront)} testId="toolbar-bring-to-front" />
        <BarButton label="Bring forward" shortcut="Ctrl+]" icon={<ArrowUp size={15} />} disabled={noSelection} onClick={withActive(controller.bringForward)} testId="toolbar-bring-forward" />
        <BarButton label="Send backward" shortcut="Ctrl+[" icon={<ArrowDown size={15} />} disabled={noSelection} onClick={withActive(controller.sendBackward)} testId="toolbar-send-backward" />
        <BarButton label="Send to back" shortcut="Ctrl+Shift+[" icon={<ArrowDownToLine size={15} />} disabled={noSelection} onClick={withActive(controller.sendToBack)} testId="toolbar-send-to-back" />
        <BarButton label="Group" shortcut="Ctrl+G" icon={<Group size={15} />} disabled={!canGroup} onClick={controller.groupSelected} testId="toolbar-group" />
        <BarButton label="Ungroup" shortcut="Ctrl+Shift+G" icon={<Ungroup size={15} />} disabled={!canUngroup} onClick={controller.ungroupSelected} testId="toolbar-ungroup" />
        <BarButton
          label={isLocked ? 'Unlock' : 'Lock'}
          shortcut="Ctrl+L"
          icon={isLocked ? <Unlock size={15} /> : <Lock size={15} />}
          pressed={noSelection ? undefined : isLocked}
          disabled={noSelection}
          onClick={withActive(controller.toggleLock)}
          testId="toolbar-lock"
        />

        <Divider />

        {/* Align & transform */}
        <BarButton label="Align left" icon={<AlignStartVertical size={15} />} disabled={noSelection} onClick={align('left')} testId="toolbar-align-left" />
        <BarButton label="Align center" icon={<AlignCenterVertical size={15} />} disabled={noSelection} onClick={align('centerH')} testId="toolbar-align-center" />
        <BarButton label="Align right" icon={<AlignEndVertical size={15} />} disabled={noSelection} onClick={align('right')} testId="toolbar-align-right" />
        <BarButton label="Align top" icon={<AlignStartHorizontal size={15} />} disabled={noSelection} onClick={align('top')} testId="toolbar-align-top" />
        <BarButton label="Align middle" icon={<AlignCenterHorizontal size={15} />} disabled={noSelection} onClick={align('centerV')} testId="toolbar-align-middle" />
        <BarButton label="Align bottom" icon={<AlignEndHorizontal size={15} />} disabled={noSelection} onClick={align('bottom')} testId="toolbar-align-bottom" />
        <BarButton label="Flip horizontal" icon={<FlipHorizontal2 size={15} />} disabled={noSelection} onClick={controller.flipHorizontal} testId="toolbar-flip-h" />
        <BarButton label="Flip vertical" icon={<FlipVertical2 size={15} />} disabled={noSelection} onClick={controller.flipVertical} testId="toolbar-flip-v" />
        <BarButton label="Rotate 90°" icon={<RotateCw size={15} />} disabled={noSelection} onClick={controller.rotate90} testId="toolbar-rotate-90" />

        <Divider />

        {/* Canvas snapping & guides */}
        <BarButton label="Snapping" icon={<Magnet size={15} />} pressed={state.snapToGrid} onClick={() => dispatch({ type: 'TOGGLE_SNAP' })} testId="toolbar-snap" />
        <BarButton label="Grid" shortcut="G" icon={<Grid3x3 size={15} />} pressed={state.gridEnabled} onClick={() => dispatch({ type: 'TOGGLE_GRID' })} testId="toolbar-grid" />
        <BarButton label="Guides" icon={<SquareDashed size={15} />} pressed={state.showGuides} onClick={() => dispatch({ type: 'TOGGLE_GUIDES' })} testId="toolbar-guides" />
        <BarButton label="Rulers" icon={<Ruler size={15} />} pressed={state.showRulers} onClick={() => dispatch({ type: 'TOGGLE_RULERS' })} testId="toolbar-rulers" />
      </div>

      {/* Dynamic context section */}
      <div
        className="flex flex-shrink-0 items-center gap-2 border-l pl-3"
        style={{ borderColor: BAR_BORDER }}
        data-testid="toolbar-context"
      >
        {context}
      </div>
    </div>
  );
}
