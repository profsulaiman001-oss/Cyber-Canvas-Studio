import type { ReactNode } from 'react';
import {
  AlignCenter,
  Box,
  CaseSensitive,
  GitBranch,
  Layers,
  Layers2,
  Layers3,
  Maximize2,
  Grip,
  Move,
  PaintBucket,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  SlidersHorizontal,
  SlidersVertical,
  Type,
} from 'lucide-react';
import { useEditor, type ActivePanel } from '@/store/editorStore';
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
  { id: 'typography', label: 'Typography', icon: <CaseSensitive size={17} />, needsText: true },
  { id: 'texture-tool', label: 'Texture Studio', icon: <Grip size={17} />, needsSelection: true },
  { id: 'shadows', label: 'Shadows', icon: <Layers3 size={17} />, needsSelection: true },
  { id: 'threeD', label: '3D Extrusion Studio', icon: <Box size={17} /> },
  { id: 'stroke', label: 'Stroke', icon: <PenLine size={17} />, needsSelection: true },
  { id: 'adjust', label: 'Adjust', icon: <SlidersVertical size={17} />, needsSelection: true },
  { id: 'transform', label: 'Transform', icon: <Maximize2 size={17} />, needsSelection: true },
  { id: 'alignment', label: 'Align & Position', icon: <AlignCenter size={17} /> },
  { id: 'nudge', label: 'Nudge', icon: <Move size={17} />, needsSelection: true },
  { id: 'shapeModifiers', label: 'Shape Modifiers', icon: <Layers2 size={17} /> },
  { id: 'vectors', label: 'Vectors', icon: <GitBranch size={17} /> },
];

/** Titles for panels that open in the dock but have no rail tab of their own. */
const EXTRA_TITLES: Partial<Record<DockTabId, string>> = {
  add: 'Add Element',
  zoom: 'Zoom',
  'opacity-tool': 'Opacity',
  'radius-tool': 'Corner Radius',
};

interface DesktopRightDockProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasSelection: boolean;
  selectedIsText: boolean;
  vectorEditActive: boolean;
  /** Opens (or toggles) a panel exactly like the mobile bottom toolbar does. */
  onSelectPanel: (panel: DockTabId) => void;
  /**
   * Receives the DOM node that docked sheet panels (Layers, Style, Colors, ...)
   * are portalled into. Called with null when the dock unmounts.
   */
  onHostReady: (element: HTMLDivElement | null) => void;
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
  onSelectPanel,
  onHostReady,
  children,
}: DesktopRightDockProps) {
  const { state } = useEditor();

  const activeTab = DOCK_TABS.find((tab) => tab.id === state.activePanel);
  const title = activeTab?.label
    ?? (state.activePanel ? EXTRA_TITLES[state.activePanel] : undefined)
    ?? (state.activeTool === 'brush' ? 'Brush' : undefined)
    ?? (vectorEditActive ? 'Vector Node Editor' : undefined)
    ?? 'Panels';

  const showHint =
    state.activePanel === null
    && state.activeTool !== 'brush'
    && state.activeTool !== 'pen'
    && !vectorEditActive;

  return (
    <aside
      className="flex h-full flex-shrink-0"
      style={{ background: '#0d1117', borderLeft: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="desktop-right-dock"
    >
      {/* Content column. Kept mounted (just hidden) while collapsed so docked
          panels portalled into the host below are never torn down. */}
      <div
        className={open ? 'flex min-w-0 w-[320px] flex-col xl:w-[360px]' : 'hidden'}
        data-testid="dock-content"
      >
        <div
          className="flex h-9 flex-shrink-0 items-center px-3 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: ACCENT, borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          {title}
        </div>

        <div className="dock-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div ref={onHostReady} className="dock-sheet-host" data-testid="dock-sheet-host" />
          <div className="dock-flow">{children}</div>
          {showHint && (
            <div className="px-4 py-8 text-center text-xs leading-relaxed text-muted-foreground">
              Choose a panel from the rail on the right to inspect layers, colors,
              typography, shadows, 3D and more.
            </div>
          )}
        </div>
      </div>

      {/* Icon rail */}
      <div
        className="flex w-11 flex-shrink-0 flex-col items-center gap-1 overflow-y-auto py-2"
        style={{ borderLeft: open ? '1px solid rgba(255,255,255,0.06)' : undefined, scrollbarWidth: 'none' }}
        data-testid="dock-rail"
      >
        {DOCK_TABS.map((tab) => {
          const active = state.activePanel === tab.id;
          const disabled = (tab.needsSelection && !hasSelection) || (tab.needsText && !selectedIsText);
          return (
            <Tooltip key={tab.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectPanel(tab.id)}
                  aria-label={tab.label}
                  aria-pressed={active}
                  data-testid={`dock-tab-${tab.id}`}
                  className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-30"
                  style={{
                    color: active ? ACCENT : '#9ca3af',
                    background: active ? 'rgba(0,245,255,0.12)' : undefined,
                    boxShadow: active ? 'inset 0 0 0 1px rgba(0,245,255,0.35)' : undefined,
                  }}
                >
                  {tab.icon}
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">{tab.label}</TooltipContent>
            </Tooltip>
          );
        })}

        <div className="min-h-2 flex-1" />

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
