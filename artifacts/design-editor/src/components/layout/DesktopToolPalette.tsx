import { useEffect, useState, type ReactNode } from 'react';
import { Bandage,
  Blend,
  PaintBucket,
  ChevronsLeft,
  ChevronsRight,
  Crop,
  Eraser,
  GitBranch,
  Hand,
  MousePointer2,
  Paintbrush,
  Scissors,
  Pipette,
  Plus,
  Type,
  ZoomIn,
} from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { WORKSPACE_RESET_EVENT } from '@/lib/workspaceReset';
import SelectionQuickStrip from '@/components/editor/SelectionQuickStrip';
import ColorEraserIcon from '@/components/icons/ColorEraserIcon';
import BlurIcon from '@/components/icons/BlurIcon';
import { DOCK_TABS, type DockTabId } from '@/components/layout/DesktopRightDock';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface DesktopToolPaletteProps {
  penActive: boolean;
  brushActive: boolean;
  panActive: boolean;
  eyedropperActive: boolean;
  onPenCancel: () => void;
  onEyedropper: () => void;
  onCrop: () => void;
  hasSelection: boolean;
  selectedIsText: boolean;
  /** Opens (or toggles) a dock panel exactly like the mobile toolbar does. */
  onSelectPanel: (panel: DockTabId) => void;
  fillKind: 'gradient' | 'bucket';
  onFillTool: (kind: 'gradient' | 'bucket') => void;
}

interface PaletteTool {
  id: string;
  label: string;
  shortcut?: string;
  icon: ReactNode;
  active: boolean;
  badge?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

const ACCENT = '#00F5FF';

/** Dock tabs that are not repeated on the desktop left rail (available elsewhere). */
const DESKTOP_RAIL_HIDDEN_TABS: DockTabId[] = ['text', 'vectors', 'canvasBg', 'alignment', 'adjust'];

/** localStorage key for the desktop tool rail's collapsed preference. */
const COLLAPSED_STORAGE_KEY = 'spx_tool_rail_collapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Left tool palette for the desktop studio layout: two columns when expanded,
 * one slim column when collapsed. The canvas is its flex sibling, so it takes
 * up the freed width and refits through its own ResizeObserver.
 *
 * Every button calls the same store actions / editor handlers that the mobile
 * bottom toolbar uses, so tool behaviour is identical on both layouts.
 */
export default function DesktopToolPalette({
  penActive,
  brushActive,
  panActive,
  eyedropperActive,
  onPenCancel,
  onEyedropper,
  onCrop,
  hasSelection,
  selectedIsText,
  onSelectPanel,
  fillKind,
  onFillTool,
}: DesktopToolPaletteProps) {
  const { state, dispatch } = useEditor();
  const [selectAnchor, setSelectAnchor] = useState<HTMLButtonElement | null>(null);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  useEffect(() => {
    const reset = () => setCollapsed(readCollapsed());
    window.addEventListener(WORKSPACE_RESET_EVENT, reset);
    return () => window.removeEventListener(WORKSPACE_RESET_EVENT, reset);
  }, []);
  const toggleLabel = collapsed ? 'Expand tool rail' : 'Collapse tool rail';

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    // The selection-mode popover is positioned from the Select button, which moves.
    if (state.selectionStripOpen) dispatch({ type: 'SET_SELECTION_STRIP', payload: false });
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* storage unavailable: the choice still applies for this session */
    }
  };

  // Leaving the pen tool for any other tool/panel must cancel the in-progress
  // path first, exactly like the mobile pen toolbar's Cancel button does.
  const run = (action: () => void) => () => {
    if (penActive) onPenCancel();
    action();
  };

  const groups: PaletteTool[][] = [
    [
      {
        id: 'select',
        label: state.selectionMode === 'multi' ? 'Select (Multi mode) — click for options' : 'Select — click again for modes',
        shortcut: 'V',
        icon: <MousePointer2 size={18} />,
        active: state.activeTool === 'select',
        badge: state.selectionMode === 'multi',
        onClick: run(() => {
          if (state.activeTool === 'select') {
            dispatch({ type: 'SET_SELECTION_STRIP', payload: !state.selectionStripOpen });
          } else {
            dispatch({ type: 'SET_TOOL', payload: 'select' });
          }
        }),
      },
      {
        id: 'pan',
        label: 'Hand (Pan)',
        shortcut: 'H / Space',
        icon: <Hand size={18} />,
        active: panActive,
        onClick: run(() => dispatch({ type: 'SET_TOOL', payload: panActive ? 'select' : 'pan' })),
      },
      {
        id: 'zoom',
        label: 'Zoom',
        icon: <ZoomIn size={18} />,
        active: state.activePanel === 'zoom',
        onClick: run(() => {
          if (brushActive) dispatch({ type: 'SET_TOOL', payload: 'select' });
          dispatch({ type: 'TOGGLE_PANEL', payload: 'zoom' });
        }),
      },
      {
        id: 'add',
        label: 'Add Shape',
        icon: <Plus size={19} />,
        active: state.activePanel === 'add',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'add' })),
      },
    ],
    [
      {
        id: 'vectors',
        label: 'Vector Shapes',
        icon: <GitBranch size={18} />,
        active: state.activePanel === 'vectors',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'vectors' })),
      },
      {
        id: 'text',
        label: 'Text',
        icon: <Type size={18} />,
        active: state.activePanel === 'text',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'text' })),
      },
      {
        id: 'brush',
        label: 'Brush',
        icon: <Paintbrush size={18} />,
        active: brushActive,
        onClick: run(() => dispatch({ type: 'SET_TOOL', payload: brushActive ? 'select' : 'brush' })),
      },
      {
        id: 'eraser',
        label: 'Eraser',
        icon: <Eraser size={18} />,
        active: state.activePanel === 'eraser',
        onClick: () => onSelectPanel('eraser'),
      },
      {
        id: 'slice',
        label: 'Slice',
        icon: <Scissors size={18} />,
        active: state.activePanel === 'slice',
        onClick: () => onSelectPanel('slice'),
      },
      {
        id: 'eyedropper',
        label: 'Eyedropper',
        shortcut: 'I',
        icon: <Pipette size={18} />,
        active: eyedropperActive,
        onClick: onEyedropper,
      },
    ],
    [
      {
        id: 'crop',
        label: 'Crop',
        icon: <Crop size={18} />,
        active: false,
        onClick: onCrop,
      },
      {
        id: 'color-eraser',
        label: 'Color Eraser / Replacer',
        icon: <ColorEraserIcon size={18} />,
        active: state.activePanel === 'colorEraser',
        onClick: () => onSelectPanel('colorEraser'),
      },
      {
        id: 'retouch',
        label: 'Retouch / Heal',
        icon: <Bandage size={18} />,
        active: state.activePanel === 'retouch',
        onClick: () => onSelectPanel('retouch'),
      },
      {
        id: 'fill',
        label: fillKind === 'gradient' ? 'Gradient Tool' : 'Paint Bucket Tool',
        shortcut: 'G',
        icon: fillKind === 'gradient' ? <Blend size={18} /> : <PaintBucket size={18} />,
        active: state.activePanel === 'fill',
        onClick: () => {},
      },
      {
        id: 'blur',
        label: 'Blur / Lens Blur',
        icon: <BlurIcon size={18} />,
        active: state.activePanel === 'blur',
        onClick: () => onSelectPanel('blur'),
      },
    // Inspector panels that used to live on the right dock rail. Text and
    // Vectors already have tools above, so they are not repeated here.
    // Canvas Background and Canvas Size live in the top Image menu on desktop.
    // Align & Position lives on the horizontal toolbar, and Adjust in the Image menu.
    ...DOCK_TABS.filter((tab) => !DESKTOP_RAIL_HIDDEN_TABS.includes(tab.id)).map((tab) => ({
      id: `panel-${tab.id}`,
      label: tab.label,
      icon: tab.icon,
      active: state.activePanel === tab.id,
      disabled: (!!tab.needsSelection && !hasSelection) || (!!tab.needsText && !selectedIsText),
      onClick: () => onSelectPanel(tab.id),
    })),
    ],
  ];

  return (
    <nav
      aria-label="Tools"
      className={`flex min-h-0 flex-shrink-0 flex-col overflow-hidden transition-[width] duration-150 ease-out motion-reduce:transition-none ${
        collapsed ? 'w-[52px]' : 'w-[92px]'
      }`}
      style={{
        background: '#11141A',
        borderRight: '1px solid rgba(0,245,255,0.1)',
      }}
      data-testid="desktop-tool-palette"
      data-collapsed={collapsed}
    >
      {/* Outside the scroll area so it stays reachable on short windows. */}
      <div className="flex-shrink-0 px-2 pt-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
              data-testid="palette-collapse-toggle"
              className="flex h-6 w-full items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-[#161B22] hover:text-[#00F5FF] focus-visible:text-[#00F5FF] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#00F5FF] active:bg-[#00F5FF]/15 active:text-[#00F5FF]"
            >
              {collapsed ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">{toggleLabel}</TooltipContent>
        </Tooltip>
      </div>
      <div
        className="dock-scroll flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden px-2 pb-2 pt-1"
        style={{ scrollbarWidth: 'none' }}
      >
      {groups.map((group, groupIndex) => (
        <div key={groupIndex} className="flex w-full flex-shrink-0 flex-col items-center gap-1">
          {groupIndex > 0 && (
            <div className="my-1 h-px w-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
          )}
          <div
            className={`grid w-full justify-center gap-1 ${
              collapsed ? 'grid-cols-[2.25rem]' : 'grid-cols-[repeat(2,2.25rem)]'
            }`}
          >
          {group.map((tool) => (
            tool.id === 'fill' ? (
              <DropdownMenu key={tool.id}>
                <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  
                  disabled={tool.disabled}
                  aria-label={tool.label}
                  title={`${tool.label} (G)`}
                  aria-pressed={tool.active}
                  data-testid={tool.id.startsWith('panel-') ? `dock-tab-${tool.id.slice(6)}` : `palette-${tool.id}`}
                  className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-30"
                  style={{
                    color: tool.active ? ACCENT : '#9ca3af',
                    background: tool.active ? 'rgba(0,245,255,0.12)' : undefined,
                    boxShadow: tool.active ? 'inset 0 0 0 1px rgba(0,245,255,0.35)' : undefined,
                  }}
                >
                  {tool.icon}
                  {tool.badge && (
                    <span
                      className="pointer-events-none absolute right-0.5 top-0.5 flex h-3 w-3 items-center justify-center rounded-full"
                      style={{ background: '#00f2fe', color: '#0d1117' }}
                      data-testid="palette-multi-badge"
                    >
                      <Plus size={8} strokeWidth={3.5} />
                    </span>
                  )}
                </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="start" className="border-[#00F5FF]/25 bg-[#0d1117]/95 backdrop-blur-xl">
                  {([['gradient', 'Gradient Tool', Blend], ['bucket', 'Paint Bucket Tool', PaintBucket]] as const).map(([kind, label, Icon]) => (
                    <DropdownMenuItem key={kind} onSelect={() => onFillTool(kind)} className={fillKind === kind ? 'gap-2 text-[#00F5FF]' : 'gap-2'}>
                      <Icon size={14} />{label}<DropdownMenuShortcut>G</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
            <Tooltip key={tool.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  ref={tool.id === 'select' ? setSelectAnchor : undefined}
                  onClick={tool.onClick}
                  disabled={tool.disabled}
                  aria-label={tool.label}
                  aria-pressed={tool.active}
                  data-testid={tool.id.startsWith('panel-') ? `dock-tab-${tool.id.slice(6)}` : `palette-${tool.id}`}
                  className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-30"
                  style={{
                    color: tool.active ? ACCENT : '#9ca3af',
                    background: tool.active ? 'rgba(0,245,255,0.12)' : undefined,
                    boxShadow: tool.active ? 'inset 0 0 0 1px rgba(0,245,255,0.35)' : undefined,
                  }}
                >
                  {tool.icon}
                  {tool.badge && (
                    <span
                      className="pointer-events-none absolute right-0.5 top-0.5 flex h-3 w-3 items-center justify-center rounded-full"
                      style={{ background: '#00f2fe', color: '#0d1117' }}
                      data-testid="palette-multi-badge"
                    >
                      <Plus size={8} strokeWidth={3.5} />
                    </span>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {tool.label}
                {tool.shortcut ? ` (${tool.shortcut})` : ''}
              </TooltipContent>
            </Tooltip>
            )
          ))}
          </div>
        </div>
      ))}
      </div>
      <SelectionQuickStrip anchorEl={selectAnchor} placement="right" />
    </nav>
  );
}
