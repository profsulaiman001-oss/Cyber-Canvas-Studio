import { Wand2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import DockResizeHandle, { loadDockWidth } from './DockResizeHandle';
import {
  AlignCenter,
  Box,
  CaseSensitive,
  Clapperboard,
  GitBranch,
  Layers,
  Layers2,
  Maximize2,
  Grip,
  Hand,
  Move,
  PaintBucket,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  PenTool,
  SlidersHorizontal,
  SlidersVertical,
  Type,
} from 'lucide-react';
import { useEditor, type ActivePanel } from '@/store/editorStore';
import { WORKSPACE_RESET_EVENT } from '@/lib/workspaceReset';
import PerspectiveIcon from '@/components/icons/PerspectiveIcon';
import ShadowIcon from '@/components/icons/ShadowIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export type DockTabId = Exclude<ActivePanel, null>;

interface DockTab {
  id: DockTabId;
  label: string;
  icon: ReactNode;
  needsSelection?: boolean;
  needsText?: boolean;
}

/** Tabs shown on the dock's icon rail, in display order. */
export const DOCK_TABS: DockTab[] = [
  { id: 'layers', label: 'Layers', icon: <Layers size={17} /> },
  { id: 'properties', label: 'Style & Fill', icon: <SlidersHorizontal size={17} />, needsSelection: true },
  { id: 'colorStudio', label: 'Color Studio', icon: <Palette size={17} /> },
  { id: 'canvasBg', label: 'Canvas Background', icon: <PaintBucket size={17} /> },
  { id: 'text', label: 'Text', icon: <Type size={17} /> },
  { id: 'typography', label: 'Typography & Text Effects', icon: <CaseSensitive size={17} />, needsText: true },
  { id: 'texture-tool', label: 'Texture Studio', icon: <Grip size={17} />, needsSelection: true },
  { id: 'shadows', label: 'Shadows', icon: <ShadowIcon size={17} />, needsSelection: true },
  { id: 'threeD', label: '3D Extrusion Studio', icon: <Box size={17} /> },
  { id: 'effects', label: 'Effects', icon: <Wand2 size={17} /> },
  { id: 'animate', label: 'Animation Studio', icon: <Clapperboard size={17} /> },
  { id: 'stroke', label: 'Stroke', icon: <PenLine size={17} />, needsSelection: true },
  { id: 'adjust', label: 'Adjust', icon: <SlidersVertical size={17} />, needsSelection: true },
  { id: 'transform', label: 'Transform', icon: <Maximize2 size={17} />, needsSelection: true },
  { id: 'perspective', label: 'Perspective', icon: <PerspectiveIcon size={17} />, needsSelection: true },
  { id: 'alignment', label: 'Align & Position', icon: <AlignCenter size={17} /> },
  { id: 'nudge', label: 'Nudge', icon: <Move size={17} />, needsSelection: true },
  { id: 'shapeModifiers', label: 'Shape Modifiers', icon: <Layers2 size={17} /> },
  { id: 'vectors', label: 'Vectors', icon: <GitBranch size={17} /> },
];

/** Titles for panels that open in the dock but have no rail tab of their own. */
const EXTRA_TITLES: Partial<Record<DockTabId, string>> = {
  add: 'Add Element',
  filterGallery: 'Filter Gallery',
  duotone: 'Duotone & Gradient Map',
  zoom: 'Zoom',
  colorEraser: 'Color Eraser & Replacer',
  retouch: 'Retouch / Heal',
  fill: 'Gradient & Paint Bucket',
  blur: 'Blur',
  eraser: 'Eraser Brush',
  slice: 'Slice / Curved Mask',
  backgroundRemover: 'Background Remover',
  'opacity-tool': 'Opacity',
  'radius-tool': 'Corner Radius',
  export: 'Export',
  project: 'Projects',
  canvasSize: 'Canvas Size',
  grid: 'Grid Studio',
};

interface DesktopRightDockProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasSelection: boolean;
  selectedIsText: boolean;
  vectorEditActive: boolean;
  /** Pen tool is drawing a path (activeTool === 'pen'). */
  penActive?: boolean;
  /** Freehand / Arc share the pen card; this changes its wording. */
  drawTool?: 'freehand' | 'arc' | null;
  /** Freehand brush settings, shown inside the pen card. */
  brushControls?: React.ReactNode;
  /** Pan tool is active (activeTool === 'pan'). */
  panActive?: boolean;
  /** Cancels the in-progress pen path and returns to the select tool. */
  onPenCancel?: () => void;
  /** Leaves the active pen / pan tool and returns to the select tool. */
  onToolDone?: () => void;
  /** Opens (or toggles) a panel exactly like the mobile bottom toolbar does. */
  onSelectPanel: (panel: DockTabId) => void;
  /**
   * Receives the DOM node that docked sheet panels (Layers, Style, Colors, ...)
   * are portalled into. Called with null when the dock unmounts.
   */
  onHostReady: (element: HTMLDivElement | null) => void;
  /** A desktop crop session is running; the dock leads with the CROP panel. */
  cropActive?: boolean;
  /** Receives the DOM node the CROP panel is portalled into. */
  onCropHostReady?: (element: HTMLDivElement | null) => void;
  /** Floating tool panels (shadows, 3D, typography, ...) rendered in flow. */
  children?: ReactNode;
}

const ACCENT = '#00F5FF';

/**
 * Right-hand docked inspector for the desktop studio layout.
 *
 * It owns no editor logic: the panels inside it are the same components the
 * mobile layout uses, driven by the same `activePanel` store value. The dock
 * only decides where they are drawn.
 */
export default function DesktopRightDock({
  open,
  onOpenChange,
  hasSelection,
  selectedIsText,
  vectorEditActive,
  penActive = false,
  drawTool = null,
  brushControls,
  panActive = false,
  onPenCancel,
  onToolDone,
  onSelectPanel,
  onHostReady,
  cropActive = false,
  onCropHostReady,
  children,
}: DesktopRightDockProps) {
  const { state } = useEditor();
  const [width, setWidth] = useState(loadDockWidth);

  // Help → Reset Workspace clears the saved width, so loading it again gives the default.
  useEffect(() => {
    const reset = () => setWidth(loadDockWidth());
    window.addEventListener(WORKSPACE_RESET_EVENT, reset);
    return () => window.removeEventListener(WORKSPACE_RESET_EVENT, reset);
  }, []);

  const penTitle = drawTool === 'freehand' ? 'Freehand / Pencil' : drawTool === 'arc' ? 'Arc Tool' : 'Pen Tool';

  const activeTab = DOCK_TABS.find((tab) => tab.id === state.activePanel);
  // While nodes are being edited the Vector Node card leads the dock, even if
  // the Zoom tray is also open underneath it.
  const vectorLeads = vectorEditActive && (state.activePanel === null || state.activePanel === 'zoom');
  const title = (cropActive ? 'Crop' : undefined)
    ?? (vectorLeads ? 'Vector Node Editor' : undefined)
    ?? activeTab?.label
    ?? (state.activePanel ? EXTRA_TITLES[state.activePanel] : undefined)
    ?? (penActive ? penTitle : undefined)
    ?? (panActive ? 'Pan Tool' : undefined)
    ?? (state.activeTool === 'brush' ? 'Brush' : undefined)
    ?? (vectorEditActive ? 'Vector Node Editor' : undefined)
    ?? 'Panels';

  // Pen / pan have no tray of their own, so the dock explains them itself. Any
  // other empty state (nothing open, a panel that needs a selection, a dialog
  // that is covering the dock) falls back to a hint that CSS only reveals when
  // the dock body really is empty.
  const toolCard = penActive || panActive;
  const needsSelection = !!activeTab?.needsSelection && !hasSelection;
  const needsText = !!activeTab?.needsText && !selectedIsText;
  const fallbackText = needsText
    ? `Select a text object on the canvas to use ${activeTab?.label}.`
    : needsSelection
      ? `Select an object on the canvas to use ${activeTab?.label}.`
      : 'Choose a panel from the tool rail on the left to inspect layers, colors, typography, shadows, 3D and more.';

  return (
    <aside
      className="relative flex h-full flex-shrink-0"
      style={{ background: '#0d1117', borderLeft: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="desktop-right-dock"
    >
      {open && <DockResizeHandle width={width} onResize={setWidth} />}
      {/* Content column. Kept mounted (just hidden) while collapsed so docked
          panels portalled into the host below are never torn down. */}
      <div
        className={open ? 'flex min-w-0 flex-col' : 'hidden'}
        style={{ width }}
        data-testid="dock-content"
      >
        <div
          className="flex h-9 flex-shrink-0 items-center px-3 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: ACCENT, borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          {title}
        </div>

        <div className="dock-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {toolCard && (
            <div
              className="mx-3 mt-3 min-w-0 max-w-full rounded-2xl border px-3.5 py-3"
              style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)' }}
              data-testid={penActive ? 'dock-pen-card' : 'dock-pan-card'}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg"
                  style={{ background: 'rgba(0,245,255,0.12)', color: ACCENT }}
                >
                  {penActive ? <PenTool size={16} /> : <Hand size={16} />}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold" style={{ color: ACCENT }}>
                    {penActive ? `${penTitle} active` : 'Pan Tool active'}
                  </p>
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {drawTool === 'freehand'
                      ? 'Press and drag on the canvas. The stroke is simplified into editable nodes when you release.'
                      : drawTool === 'arc'
                      ? 'Drag for a quarter-ellipse arc, or click the start, the end, then a point the arc passes through.'
                      : penActive
                      ? 'Click the canvas to place points; drag to pull Bézier handles. Click the first point to close the path.'
                      : 'Drag the canvas to move around. Switch back to Select when you are done.'}
                  </p>
                </div>
              </div>
              {brushControls && <div className="mt-3 border-t border-white/[0.06] pt-1">{brushControls}</div>}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {penActive && (
                  <button
                    type="button"
                    onClick={onPenCancel}
                    className="h-8 min-w-0 truncate rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] font-medium text-[#ff6b6b] transition-colors hover:bg-white/[0.08]"
                    data-testid="dock-pen-cancel"
                  >
                    Cancel path
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToolDone}
                  className={`h-8 min-w-0 truncate rounded-lg border px-2 text-[11px] font-medium transition-colors hover:bg-primary/20 ${penActive ? '' : 'col-span-2'}`}
                  style={{ borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.1)', color: ACCENT }}
                  data-testid="dock-tool-done"
                >
                  {penActive ? 'Done' : 'Back to Select'}
                </button>
                {penActive && (
                  <button
                    type="button"
                    onClick={() => onSelectPanel('vectors')}
                    className="col-span-2 h-8 min-w-0 truncate rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] text-slate-300 transition-colors hover:bg-white/[0.08]"
                    data-testid="dock-open-vectors"
                  >
                    Open Vector Workshop
                  </button>
                )}
              </div>
            </div>
          )}
          <div ref={onCropHostReady} className="dock-crop-host min-w-0" data-testid="dock-crop-host" />
          <div ref={onHostReady} className="dock-sheet-host" data-testid="dock-sheet-host" />
          <div className="dock-flow">{children}</div>
          {!toolCard && !cropActive && (
            <div
              className="dock-fallback min-w-0 px-4 py-8 text-center text-xs leading-relaxed text-muted-foreground"
              data-testid="dock-empty-hint"
            >
              {fallbackText}
            </div>
          )}
        </div>
      </div>

      {/* Icon rail */}
      <div
        className="flex w-11 flex-shrink-0 flex-col items-center gap-1 py-2"
        style={{ borderLeft: open ? '1px solid rgba(255,255,255,0.06)' : undefined, scrollbarWidth: 'none' }}
        data-testid="dock-rail"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onOpenChange(!open)}
              aria-label={open ? 'Collapse panels' : 'Expand panels'}
              data-testid="dock-toggle"
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              {open ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="left">{open ? 'Collapse panels' : 'Expand panels'}</TooltipContent>
        </Tooltip>
      </div>
    </aside>
  );
}
