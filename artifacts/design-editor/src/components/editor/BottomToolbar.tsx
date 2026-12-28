import { useCallback, useEffect, useRef, useState } from 'react';
import { Bandage, PaintBucket,
  MousePointer2, Plus, Layers,
  PenTool, X, Paintbrush, Palette, Spline, Type, Layers2, SlidersVertical, Move,
  PenLine, Box, GitBranch, Hand, ZoomIn, Crop, ImagePlus, CaseSensitive,
  Droplet, Blend, SquareRoundCorner, Maximize2, Grip, Eraser, Scissors, Clapperboard, Wand2,
} from 'lucide-react';
import { useEditor, ActivePanel } from '@/store/editorStore';
import { haptic } from '@/lib/haptics';
import SelectionQuickStrip from '@/components/editor/SelectionQuickStrip';
import { usePersistentScrollLeft } from '@/hooks/usePersistentScrollLeft';
import PerspectiveIcon from '@/components/icons/PerspectiveIcon';
import ShadowIcon from '@/components/icons/ShadowIcon';
import ColorEraserIcon from '@/components/icons/ColorEraserIcon';
import BlurIcon from '@/components/icons/BlurIcon';
import PhotoHub from '@/components/editor/PhotoHub';

const SELECT_LONG_PRESS_MS = 450;

/** Width (px) of the mobile landscape side tool column. Mirrors --side-dock-w in index.css. */
const SIDE_WIDTH = 132;

/** Key for the durable scroll memory of the icon row (see usePersistentScrollLeft). */
const TOOLBAR_SCROLL_KEY = 'bottom-toolbar';
const SIDE_SCROLL_KEY = 'side-toolbar';
const STRIP_SCROLL_KEY = 'bottom-toolbar-strip';

/**
 * Mobile landscape splits the tool set in two: selection-dependent edit tools
 * live in the compact bottom strip, everything else in the right-side tool
 * column. Portrait (`bottom`) keeps the single scrollable row with all tools.
 */
const STRIP_TOOL_IDS = new Set<string>([
  'transform', 'perspective', 'nudge', 'stroke', 'opacity-tool',
  'texture-tool', 'radius-tool', 'adjust', 'filterGallery', 'shadows',
]);

export type BottomToolbarVariant = 'bottom' | 'side' | 'strip';

interface BottomToolbarProps {
  hasSelection: boolean;
  penActive: boolean;
  /** Freehand / Arc share the pen toolbar; this only changes its label. */
  drawTool?: 'freehand' | 'arc' | null;
  brushActive: boolean;
  selectedIsPath?: boolean;
  selectedIsText?: boolean;
  selectedIsImage?: boolean;
  vectorEditActive?: boolean;
  panActive?: boolean;
  onPenCancel: () => void;
  onBrushDone: () => void;
  onVectorEditStart?: () => void;
  onVectorEditEnd?: () => void;
  onImportImages?: () => void;
  onFillWithImage?: () => void;
  onRemoveBackground?: () => void;
  onCropImage?: () => void;
  isRect?: boolean;
  /**
   * `bottom` (default): the portrait toolbar, a single horizontal row.
   * `side` / `strip`: the mobile landscape right tool column and compact
   * bottom strip. Only DesignEditor's mobile layout ever passes these.
   */
  variant?: BottomToolbarVariant;
}

export default function BottomToolbar({
  hasSelection, penActive, drawTool = null, brushActive,
  selectedIsPath = false,
  selectedIsText = false,
  selectedIsImage = false,
  vectorEditActive = false,
  panActive = false,
  onPenCancel, onBrushDone,
  onVectorEditStart, onVectorEditEnd,
  onImportImages,
  onFillWithImage,
  onRemoveBackground,
  onCropImage,
  isRect = false,
  variant = 'bottom',
}: BottomToolbarProps) {
  const { state, dispatch } = useEditor();

  // The toolbar is unmounted while a modal panel (Layers, Style, Colors, ...) is
  // open on mobile, and while pen / vector-edit mode swaps the row out. This hook
  // keeps the icon row's scrollLeft in a durable module-level store and restores
  // it (before paint, then re-applied while layout settles) on every remount.
  const { ref: scrollRowRef, remember: rememberScroll } =
    usePersistentScrollLeft<HTMLDivElement>(
      variant === 'side' ? SIDE_SCROLL_KEY : variant === 'strip' ? STRIP_SCROLL_KEY : TOOLBAR_SCROLL_KEY,
      variant === 'side' ? 'y' : 'x',
    );

  // Unified Photo hub (Import Image / Fill Shape / Background Remover).
  const [photoAnchor, setPhotoAnchor] = useState<HTMLButtonElement | null>(null);
  const [photoHubOpen, setPhotoHubOpen] = useState(false);
  const closePhotoHub = useCallback(() => setPhotoHubOpen(false), []);

  // Select button: tap (when already active) or long-press opens the
  // Single / Multi selection popover.
  const [selectAnchor, setSelectAnchor] = useState<HTMLButtonElement | null>(null);
  const selectPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectLongPressedRef = useRef(false);
  const clearSelectPressTimer = () => {
    if (selectPressTimerRef.current !== null) {
      clearTimeout(selectPressTimerRef.current);
      selectPressTimerRef.current = null;
    }
  };
  useEffect(() => clearSelectPressTimer, []);
  const startSelectLongPress = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearSelectPressTimer();
    selectLongPressedRef.current = false;
    selectPressTimerRef.current = setTimeout(() => {
      selectPressTimerRef.current = null;
      selectLongPressedRef.current = true;
      rememberScroll();
      if (brushActive) onBrushDone();
      dispatch({ type: 'SET_TOOL', payload: 'select' });
      dispatch({ type: 'CLOSE_PANEL' });
      dispatch({ type: 'SET_SELECTION_STRIP', payload: true });
      haptic('light');
    }, SELECT_LONG_PRESS_MS);
  };

  // Keep the canvas workspace size stable when swapping normal, pen, and vector modes.
  const toolbarMinHeight = 'calc(65px + max(12px, env(safe-area-inset-bottom)))';

  const toolbarBg = penActive
    ? { borderTop: '1px solid rgba(255,107,107,0.4)' }
    : brushActive
    ? { borderTop: '1px solid rgba(0,245,255,0.6)' }
    : { borderTop: '1px solid rgba(0,245,255,0.15)' };

  // The compact strip has nothing to show while pen / vector-edit swap the tools out.
  if (variant === 'strip' && (vectorEditActive || penActive)) return null;

  /* ── Vector Edit Mode ── */
  if (vectorEditActive && variant === 'side') {
    return (
      <div
        className="flex flex-shrink-0 flex-col items-center justify-center gap-2 px-2 text-center"
        style={{ width: SIDE_WIDTH, background: '#11141A', borderLeft: '1px solid rgba(0,245,255,0.4)' }}
        data-testid="side-toolbar"
      >
        <Spline size={18} style={{ color: '#00F5FF', filter: 'drop-shadow(0 0 4px #00F5FF80)' }} />
        <span className="text-[10px] font-medium leading-tight tracking-wide" style={{ color: '#00F5FF' }}>Vector Node Editor</span>
      </div>
    );
  }
  if (vectorEditActive) {
    return (
      <div
        className="flex-shrink-0 flex items-center justify-center gap-2 px-4"
        style={{ minHeight: toolbarMinHeight, paddingBottom: 'max(8px, env(safe-area-inset-bottom))', background: '#11141A', ...toolbarBg }}
      >
        <Spline size={14} style={{ color: '#00F5FF', filter: 'drop-shadow(0 0 4px #00F5FF80)' }} />
        <span className="text-[11px] font-medium tracking-wide" style={{ color: '#00F5FF' }}>Vector Node Editor</span>
      </div>
    );
  }

  /* ── Pen Active Mode ── */
  const penLabel = drawTool === 'freehand' ? 'Freehand' : drawTool === 'arc' ? 'Arc' : 'Pen Tool';
  if (penActive && variant === 'side') {
    return (
      <div
        className="flex flex-shrink-0 flex-col items-center justify-center gap-3 px-2"
        style={{ width: SIDE_WIDTH, background: '#11141A', borderLeft: '1px solid rgba(255,107,107,0.4)' }}
        data-testid="side-toolbar"
      >
        <button onClick={onPenCancel} className="flex flex-col items-center gap-1 rounded-xl px-4 py-2" style={{ color: '#ff6b6b' }}>
          <X size={20} />
          <span className="text-[10px] font-medium leading-none">Cancel</span>
        </button>
        <div className="flex flex-col items-center gap-1 px-4 py-1">
          <PenTool size={20} style={{ color: '#00F5FF', filter: 'drop-shadow(0 0 6px #00F5FF80)' }} />
          <span className="text-[10px] font-medium leading-none" style={{ color: '#00F5FF' }}>{penLabel}</span>
        </div>
        <button
          onClick={() => dispatch({ type: 'SET_TOOL', payload: 'select' })}
          className="flex flex-col items-center gap-1 rounded-xl px-4 py-2"
          style={{ color: '#6b7280' }}
        >
          <MousePointer2 size={20} />
          <span className="text-[10px] font-medium leading-none">Done</span>
        </button>
      </div>
    );
  }
  if (penActive) {
    return (
      <div
        className="flex-shrink-0 flex items-start justify-around px-2 pt-3"
        style={{ minHeight: toolbarMinHeight, paddingBottom: 'max(12px, env(safe-area-inset-bottom))', background: '#11141A', ...toolbarBg }}
      >
        <button onClick={onPenCancel} className="flex flex-col items-center gap-1 px-4 py-2 rounded-xl" style={{ color: '#ff6b6b' }}>
          <X size={22} />
          <span className="text-[10px] font-medium leading-none">Cancel</span>
        </button>
        <div className="flex flex-col items-center gap-1 px-4 py-2">
          <PenTool size={22} style={{ color: '#00F5FF', filter: 'drop-shadow(0 0 6px #00F5FF80)' }} />
          <span className="text-[10px] font-medium leading-none" style={{ color: '#00F5FF' }}>{penLabel}</span>
        </div>
        <button
          onClick={() => dispatch({ type: 'SET_TOOL', payload: 'select' })}
          className="flex flex-col items-center gap-1 px-4 py-2 rounded-xl"
          style={{ color: '#6b7280' }}
        >
          <MousePointer2 size={22} />
          <span className="text-[10px] font-medium leading-none">Done</span>
        </button>
      </div>
    );
  }

  /* ── Normal Toolbar ── */
  type ToolId = ActivePanel | 'select' | 'pan-tool' | 'zoom-tool' | 'photo' | 'brush' | 'crop' | 'vector-points';

  const tools: {
    id: ToolId;
    icon: React.ReactNode;
    label: string;
    action: () => void;
    disabled?: boolean;
    accent?: string;
    /** Action tool (not a panel toggle): icon stays tinted with its accent even when idle. */
    alwaysAccent?: boolean;
    title?: string;
    buttonProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  }[] = [
    {
      id: 'select',
      icon: <MousePointer2 size={22} />,
      label: state.selectionMode === 'multi' ? 'Multi' : 'Select',
      action: () => {
        // The click that follows a long-press has already opened the popover.
        if (selectLongPressedRef.current) {
          selectLongPressedRef.current = false;
          return;
        }
        if (state.activeTool === 'select' && state.activePanel === null) {
          dispatch({ type: 'SET_SELECTION_STRIP', payload: !state.selectionStripOpen });
          return;
        }
        dispatch({ type: 'SET_TOOL', payload: 'select' });
        dispatch({ type: 'CLOSE_PANEL' });
      },
      buttonProps: {
        onPointerDown: startSelectLongPress,
        onPointerUp: clearSelectPressTimer,
        onPointerLeave: clearSelectPressTimer,
        onPointerCancel: clearSelectPressTimer,
        onContextMenu: (e) => e.preventDefault(),
        'aria-haspopup': 'true',
        'aria-expanded': state.selectionStripOpen,
      },
    },
    {
      id: 'pan-tool',
      icon: <Hand size={22} />,
      label: 'Pan',
      action: () => {
        const next = state.activeTool === 'pan' ? 'select' : 'pan';
        dispatch({ type: 'SET_TOOL', payload: next });
        if (next !== 'pan') dispatch({ type: 'CLOSE_PANEL' });
      },
      accent: '#00F5FF',
    },
    {
      id: 'zoom-tool',
      icon: <ZoomIn size={22} />,
      label: 'Zoom',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'zoom' }),
      accent: '#00F5FF',
    },
    { id: 'add', icon: <Plus size={24} />, label: 'Add', action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'add' }) },
    { id: 'text', icon: <Type size={22} />, label: 'Text', action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'text' }) },
    {
      id: 'typography',
      icon: <CaseSensitive size={22} />,
      label: 'Typography',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'typography' }),
      disabled: !selectedIsText,
      accent: '#00F5FF',
    },
    {
      id: 'vectors',
      icon: <GitBranch size={22} />,
      label: 'Vectors',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'vectors' }),
      accent: '#00F5FF',
    },
    // Vector anchor editor — only offered when a path object is selected.
    // Grouped directly beside Vectors; entering edit mode swaps the whole row out.
    ...(selectedIsPath && hasSelection
      ? [{
          id: 'vector-points' as const,
          icon: <Spline size={22} />,
          label: 'Points',
          action: () => onVectorEditStart?.(),
          accent: '#00F5FF',
          alwaysAccent: true,
          title: 'Edit anchor points',
        }]
      : []),
    {
      id: 'photo',
      icon: <ImagePlus size={22} />,
      label: 'Photo',
      action: () => setPhotoHubOpen((open) => !open),
      accent: '#00F5FF',
      buttonProps: { 'aria-haspopup': 'menu', 'aria-expanded': photoHubOpen },
    },
    {
      id: 'brush',
      icon: <Paintbrush size={22} />,
      label: 'Brush',
      action: () => {
        if (brushActive) {
          onBrushDone();
          return;
        }
        dispatch({ type: 'SET_TOOL', payload: 'brush' });
        dispatch({ type: 'CLOSE_PANEL' });
      },
    },
    {
      id: 'eraser',
      icon: <Eraser size={22} />,
      label: 'Eraser',
      action: () => { dispatch({ type: 'SET_TOOL', payload: 'select' }); dispatch({ type: 'TOGGLE_PANEL', payload: 'eraser' }); },
      accent: '#00F5FF',
    },
    {
      id: 'slice',
      icon: <Scissors size={22} />,
      label: 'Slice',
      action: () => { dispatch({ type: 'SET_TOOL', payload: 'select' }); dispatch({ type: 'TOGGLE_PANEL', payload: 'slice' }); },
      accent: '#00F5FF',
    },
    {
      id: 'colorEraser',
      icon: <ColorEraserIcon size={22} />,
      label: 'Color Eraser',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'colorEraser' }),
      accent: '#00F5FF',
    },
    {
      id: 'retouch',
      icon: <Bandage size={22} />,
      label: 'Retouch / Heal',
      action: () => { dispatch({ type: 'SET_TOOL', payload: 'select' }); dispatch({ type: 'TOGGLE_PANEL', payload: 'retouch' }); },
      accent: '#00F5FF',
    },
    {
      id: 'fill',
      icon: <PaintBucket size={22} />,
      label: 'Gradient / Fill',
      action: () => { dispatch({ type: 'SET_TOOL', payload: 'select' }); dispatch({ type: 'TOGGLE_PANEL', payload: 'fill' }); },
      accent: '#00F5FF',
    },
    {
      id: 'blur',
      icon: <BlurIcon size={22} />,
      label: 'Blur',
      action: () => { dispatch({ type: 'SET_TOOL', payload: 'select' }); dispatch({ type: 'TOGGLE_PANEL', payload: 'blur' }); },
      accent: '#00F5FF',
    },
    {
      id: 'transform',
      icon: <Maximize2 size={22} />,
      label: 'Transform',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'transform' }),
      disabled: !hasSelection,
    },
    {
      id: 'perspective',
      icon: <PerspectiveIcon size={22} />,
      label: 'Perspective',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'perspective' }),
      disabled: !hasSelection,
      accent: '#00F5FF',
    },
    {
      id: 'nudge',
      icon: <Move size={22} />,
      label: 'Nudge',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'nudge' }),
      disabled: !hasSelection,
    },
    {
      id: 'colorStudio',
      icon: <Palette size={22} />,
      label: 'Colors',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'colorStudio' }),
    },
    {
      id: 'crop',
      icon: <Crop size={22} />,
      label: 'Crop',
      action: () => onCropImage?.(),
    },
    {
      id: 'stroke',
      icon: <PenLine size={22} />,
      label: 'Stroke',
      accent: '#00F5FF',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'stroke' }),
      disabled: !hasSelection,
    },
    {
      id: 'opacity-tool',
      icon: <Droplet size={22} />,
      label: 'Opacity',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'opacity-tool' }),
      disabled: !hasSelection,
      accent: '#00F5FF',
    },
    {
      id: 'texture-tool',
      icon: <Grip size={22} />,
      label: 'Texture',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'texture-tool' }),
      disabled: !hasSelection,
      accent: '#00F5FF',
    },
    {
      id: 'radius-tool',
      icon: <SquareRoundCorner size={22} />,
      label: 'Radius',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'radius-tool' }),
      disabled: !hasSelection || !isRect,
      accent: '#00F5FF',
    },
    {
      id: 'adjust',
      icon: <SlidersVertical size={22} />,
      label: 'Adjust',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'adjust' }),
      disabled: !hasSelection,
      accent: '#00F5FF',
    },
    {
      id: 'filterGallery',
      icon: <Blend size={22} />,
      label: 'Filters',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'filterGallery' }),
      disabled: !hasSelection,
      accent: '#00F5FF',
    },
    {
      id: 'shapeModifiers',
      icon: <Layers2 size={22} />,
      label: 'Modifiers',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'shapeModifiers' }),
    },
    {
      id: 'shadows',
      icon: <ShadowIcon size={22} />,
      label: 'Shadows',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'shadows' }),
      disabled: !hasSelection,
    },
    {
      id: 'threeD',
      icon: <Box size={22} />,
      label: '3D',
      accent: '#00F5FF',
      action: () => {
        dispatch({ type: 'SET_TOOL', payload: '3d' });
        dispatch({ type: 'TOGGLE_PANEL', payload: 'threeD' });
      },
    },
    { id: 'effects', icon: <Wand2 size={22} />, label: 'Effects', accent: '#00F5FF', action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'effects' }) },
    {
      id: 'animate',
      icon: <Clapperboard size={22} />,
      label: 'Animate',
      accent: '#00F5FF',
      action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'animate' }),
    },
    { id: 'layers', icon: <Layers size={22} />, label: 'Layers', action: () => dispatch({ type: 'TOGGLE_PANEL', payload: 'layers' }) },
  ];

  const visibleTools =
    variant === 'strip'
      ? tools.filter((tool) => STRIP_TOOL_IDS.has(tool.id))
      : variant === 'side'
      ? tools.filter((tool) => !STRIP_TOOL_IDS.has(tool.id))
      : tools;

  const renderTool = (tool: (typeof tools)[number]) => {
    const isActive =
      tool.id === 'select'
        ? state.activeTool === 'select' && state.activePanel === null
        : tool.id === 'pan-tool'
        ? state.activeTool === 'pan'
        : tool.id === 'zoom-tool'
        ? state.activePanel === 'zoom'
        : tool.id === 'brush'
        ? brushActive
        : tool.id === 'photo'
        ? photoHubOpen || state.activePanel === 'backgroundRemover'
        : state.activePanel === tool.id;

    const activeColor = tool.accent ?? '#00F5FF';

    const buttonClass =
      variant === 'side'
        ? 'relative flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 transition-all duration-200 disabled:opacity-30'
        : variant === 'strip'
        ? 'relative flex flex-shrink-0 flex-row items-center gap-1.5 rounded-xl px-2.5 py-1.5 transition-all duration-200 disabled:opacity-30 [&_svg]:h-[18px] [&_svg]:w-[18px]'
        : 'relative flex flex-col items-center gap-1 px-3 py-2 rounded-xl transition-all duration-200 disabled:opacity-30 flex-shrink-0 min-w-[60px]';

    return (
      <button
        key={tool.id}
        ref={tool.id === 'select' ? setSelectAnchor : tool.id === 'photo' ? setPhotoAnchor : undefined}
        {...tool.buttonProps}
        onClick={tool.disabled ? undefined : () => {
          // Snapshot the row's scroll before any panel / tool transition.
          rememberScroll();
          if (brushActive && tool.id !== 'brush' && tool.id !== 'vector-points') onBrushDone();
          tool.action();
        }}
        disabled={tool.disabled}
        title={tool.title}
        data-testid={`toolbar-${tool.id}`}
        className={buttonClass}
        style={{
          color: isActive || tool.alwaysAccent ? activeColor : '#6b7280',
          filter: isActive ? `drop-shadow(0 0 6px ${activeColor}80)` : 'none',
        }}
      >
        {tool.icon}
        {tool.id === 'select' && state.selectionMode === 'multi' && (
          <span
            className="absolute right-2 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full"
            style={{ background: '#00f2fe', color: '#0d1117' }}
            data-testid="toolbar-multi-badge"
          >
            <Plus size={9} strokeWidth={3.5} />
          </span>
        )}
        <span
          className={`text-[10px] font-medium leading-none ${
            variant === 'side' ? 'max-w-full truncate' : 'whitespace-nowrap'
          }`}
        >
          {tool.label}
        </span>
        {isActive && variant !== 'strip' && (
          <span
            className="absolute bottom-1 w-1 h-1 rounded-full"
            style={{ background: activeColor, boxShadow: `0 0 4px ${activeColor}` }}
            data-testid={`toolbar-active-indicator-${tool.id}`}
          />
        )}
        {isActive && variant === 'strip' && (
          <span
            className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
            style={{ background: activeColor, boxShadow: `0 0 4px ${activeColor}` }}
            data-testid={`toolbar-active-indicator-${tool.id}`}
          />
        )}
      </button>
    );
  };

  /* ── Mobile landscape: right-side tool column ── */
  if (variant === 'side') {
    return (
      <div
        className="flex min-h-0 flex-shrink-0 flex-col"
        style={{ width: SIDE_WIDTH, background: '#11141A', borderLeft: '1px solid rgba(0,245,255,0.15)' }}
        data-testid="side-toolbar"
      >
        <div
          ref={scrollRowRef}
          className="min-h-0 flex-1 overflow-y-auto scrollbar-hide"
          style={{ overscrollBehavior: 'contain', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
          data-testid="side-toolbar-scroll"
        >
          <div className="grid grid-cols-2 gap-0.5 p-1">
            {visibleTools.map(renderTool)}
          </div>
        </div>
        <SelectionQuickStrip anchorEl={selectAnchor} placement="left" />
        <PhotoHub
          anchorEl={photoAnchor}
          open={photoHubOpen}
          onClose={closePhotoHub}
          hasShapeTarget={hasSelection && !selectedIsImage}
          hasImageTarget={selectedIsImage}
          onImportImages={onImportImages}
          onFillWithImage={onFillWithImage}
          onRemoveBackground={onRemoveBackground}
          placement="left"
        />
      </div>
    );
  }

  /* ── Mobile landscape: compact bottom strip (edit tools) ── */
  if (variant === 'strip') {
    return (
      <div
        className="flex-shrink-0"
        style={{ background: '#11141A', borderTop: '1px solid rgba(0,245,255,0.15)' }}
        data-testid="bottom-toolbar-strip"
      >
        <div
          ref={scrollRowRef}
          className="overflow-x-auto scrollbar-hide"
          style={{ overscrollBehaviorX: 'contain', touchAction: 'pan-x' }}
          data-testid="bottom-toolbar-strip-scroll"
        >
          <div
            className="flex items-center gap-0.5 px-1 pt-1"
            style={{ minWidth: 'max-content', minHeight: 40, paddingBottom: 'max(4px, env(safe-area-inset-bottom, 0px))' }}
          >
            {visibleTools.map(renderTool)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex-shrink-0"
      style={{ minHeight: toolbarMinHeight, background: '#11141A', ...toolbarBg }}
      data-testid="bottom-toolbar"
    >
      {/* ── Scrollable icon row ── */}
      <div ref={scrollRowRef} className="overflow-x-auto scrollbar-hide" data-testid="bottom-toolbar-scroll">
        <div
          className="flex items-start px-1 pt-3 gap-0"
          style={{ minWidth: 'max-content', paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
        >
          {visibleTools.map(renderTool)}
        </div>
      </div>
      <SelectionQuickStrip anchorEl={selectAnchor} placement="top" />
      <PhotoHub
        anchorEl={photoAnchor}
        open={photoHubOpen}
        onClose={closePhotoHub}
        hasShapeTarget={hasSelection && !selectedIsImage}
        hasImageTarget={selectedIsImage}
        onImportImages={onImportImages}
        onFillWithImage={onFillWithImage}
        onRemoveBackground={onRemoveBackground}
      />
    </div>
  );
}
