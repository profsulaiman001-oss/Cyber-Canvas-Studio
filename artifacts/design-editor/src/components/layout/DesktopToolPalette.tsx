import { useState, type ReactNode } from 'react';
import {
  Crop,
  Frame,
  GitBranch,
  Hand,
  ImagePlus,
  MousePointer2,
  Paintbrush,
  PenTool,
  Pipette,
  Plus,
  Type,
  ZoomIn,
} from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import SelectionQuickStrip from '@/components/editor/SelectionQuickStrip';
import { DOCK_TABS, type DockTabId } from '@/components/layout/DesktopRightDock';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface DesktopToolPaletteProps {
  penActive: boolean;
  brushActive: boolean;
  panActive: boolean;
  eyedropperActive: boolean;
  onPenStart: () => void;
  onPenCancel: () => void;
  onEyedropper: () => void;
  onCrop: () => void;
  onImportImages: () => void;
  hasSelection: boolean;
  selectedIsText: boolean;
  /** Opens (or toggles) a dock panel exactly like the mobile toolbar does. */
  onSelectPanel: (panel: DockTabId) => void;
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

/**
 * Left two-column (grid-cols-2) tool palette for the desktop studio layout.
 *
 * Every button calls the same store actions / editor handlers that the mobile
 * bottom toolbar uses, so tool behaviour is identical on both layouts.
 */
export default function DesktopToolPalette({
  penActive,
  brushActive,
  panActive,
  eyedropperActive,
  onPenStart,
  onPenCancel,
  onEyedropper,
  onCrop,
  onImportImages,
  hasSelection,
  selectedIsText,
  onSelectPanel,
}: DesktopToolPaletteProps) {
  const { state, dispatch } = useEditor();
  const [selectAnchor, setSelectAnchor] = useState<HTMLButtonElement | null>(null);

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
    ],
    [
      {
        id: 'add',
        label: 'Add Shape',
        icon: <Plus size={19} />,
        active: state.activePanel === 'add',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'add' })),
      },
      {
        id: 'vectors',
        label: 'Vector Shapes',
        icon: <GitBranch size={18} />,
        active: state.activePanel === 'vectors',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'vectors' })),
      },
      {
        id: 'pen',
        label: 'Pen',
        icon: <PenTool size={18} />,
        active: penActive,
        onClick: () => {
          if (penActive) onPenCancel();
          else onPenStart();
        },
      },
      {
        id: 'text',
        label: 'Text',
        icon: <Type size={18} />,
        active: state.activePanel === 'text',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'text' })),
      },
    ],
    [
      {
        id: 'brush',
        label: 'Brush',
        icon: <Paintbrush size={18} />,
        active: brushActive,
        onClick: run(() => dispatch({ type: 'SET_TOOL', payload: brushActive ? 'select' : 'brush' })),
      },
      {
        id: 'eyedropper',
        label: 'Eyedropper',
        shortcut: 'I',
        icon: <Pipette size={18} />,
        active: eyedropperActive,
        onClick: onEyedropper,
      },
      {
        id: 'crop',
        label: 'Crop',
        icon: <Crop size={18} />,
        active: false,
        onClick: onCrop,
      },
      {
        id: 'photos',
        label: 'Import Images',
        icon: <ImagePlus size={18} />,
        active: false,
        onClick: onImportImages,
      },
      {
        id: 'bgsize',
        label: 'Background Size',
        icon: <Frame size={18} />,
        active: state.activePanel === 'canvasSize',
        onClick: run(() => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasSize' })),
      },
    ],
    // Inspector panels that used to live on the right dock rail. Text and
    // Vectors already have tools above, so they are not repeated here.
    // Canvas Background lives in the top Image menu on desktop.
    DOCK_TABS.filter((tab) => tab.id !== 'text' && tab.id !== 'vectors' && tab.id !== 'canvasBg').map((tab) => ({
      id: `panel-${tab.id}`,
      label: tab.label,
      icon: tab.icon,
      active: state.activePanel === tab.id,
      disabled: (!!tab.needsSelection && !hasSelection) || (!!tab.needsText && !selectedIsText),
      onClick: () => onSelectPanel(tab.id),
    })),
  ];

  return (
    <nav
      aria-label="Tools"
      className="dock-scroll flex min-h-0 w-[92px] min-w-[92px] flex-shrink-0 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden px-2 py-2"
      style={{
        background: '#11141A',
        borderRight: '1px solid rgba(0,245,255,0.1)',
        scrollbarWidth: 'none',
      }}
      data-testid="desktop-tool-palette"
    >
      {groups.map((group, groupIndex) => (
        <div key={groupIndex} className="flex w-full flex-shrink-0 flex-col items-center gap-1">
          {groupIndex > 0 && (
            <div className="my-1 h-px w-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
          )}
          <div className="grid w-full grid-cols-2 justify-items-center gap-1">
          {group.map((tool) => (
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
          ))}
          </div>
        </div>
      ))}
      <SelectionQuickStrip anchorEl={selectAnchor} placement="right" />
    </nav>
  );
}
