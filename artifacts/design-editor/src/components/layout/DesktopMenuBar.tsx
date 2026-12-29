import { useEffect, useRef, useState } from 'react';
import type { FabricObject } from 'fabric';
import { ChevronDown, Redo2, Share2, Undo2 } from 'lucide-react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { CsLogoMark } from '@/components/CyberStudioLogo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from '@/components/ui/menubar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import HistoryDropdown from './HistoryDropdown';
import SpiexelLinkButton from '@/components/link/SpiexelLinkButton';
import ShowcaseButton from '@/components/link/ShowcaseButton';
import { useAnimation } from '@/components/animation/AnimationContext';
import { DOCK_TABS, type DockTabId } from './DesktopRightDock';
import { isDocumentFullscreen, subscribeFullscreen, toggleDocumentFullscreen } from '@/lib/fullscreen';

interface DesktopMenuBarProps {
  controller: CanvasController;
  hasSelection: boolean;
  selectedIsText: boolean;
  selectedIsImage: boolean;
  onNewProject: () => void | Promise<void>;
  onOpenProjects: () => void;
  /** Save and return to the Home screen. Hidden when omitted. */
  onGoHome?: () => void;
  onSaveProject: () => void | Promise<void>;
  onImportImages: () => void;
  onImportSpx: () => void;
  onExportSpx: () => void;
  /** Electron only: offline QR handoff. Hidden when omitted. */
  onSendToPhone?: () => void;
  onReceiveFromPhone?: () => void;
  /** Android tablets in the desktop layout. */
  onSendToPc?: () => void;
  /** Android tablets in the desktop layout. Hidden when omitted. */
  onReceiveFromPc?: () => void;
  onQuickExport: () => void;
  onExportSelection: () => void;
  onCropImage: () => void;
  onFillWithImage: () => void;
  onRemoveBackground: () => void;
  onShowShortcuts: () => void;
  onShowQuickGuides: () => void;
  onResetWorkspace: () => void;
  onShowWhatsNew: () => void;
  onShowAbout: () => void;
  onGridSettingsOpenChange: (open: boolean) => void;
  dockOpen: boolean;
  onToggleDock: () => void;
  /** Left tool rail visibility (Window → Show Tool Rail). */
  toolRailOpen: boolean;
  onToggleToolRail: () => void;
  onSelectPanel: (panel: DockTabId) => void;
}

const MENU_CONTENT_CLASS = 'min-w-[230px] border-cyan-400/20 bg-[#11141A] text-foreground';
const MENU_TRIGGER_CLASS = 'h-7 px-2.5 py-0 text-xs font-medium text-foreground/80 hover:text-foreground';
const ZOOM_PRESETS = [25, 50, 75, 100, 150, 200, 300];

/** Window menu rows are tighter than the other menus so all groups fit a laptop screen. */
const WINDOW_ITEM_CLASS = 'gap-8 py-[3px] text-xs';
const WINDOW_LABEL_CLASS = 'px-2 pb-0.5 pt-1 text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground/70';
const WINDOW_CONTENT_CLASS = `${MENU_CONTENT_CLASS} !overflow-y-auto max-h-[var(--radix-menubar-content-available-height)]`;

/**
 * Window menu grouping. Ids are the existing dock panel ids; labels and the
 * needs-selection / needs-text rules come from DOCK_TABS. Panels that open in
 * the dock without a rail tab of their own carry their label here.
 */
type WindowEntry = { id: DockTabId; label?: string };
const WINDOW_GROUPS: { label: string; entries: WindowEntry[] }[] = [
  {
    label: 'Design',
    entries: [
      { id: 'layers' },
      { id: 'add', label: 'Add Element' },
      { id: 'qrCode', label: 'QR Code' },
      { id: 'properties' },
      { id: 'colorStudio' },
      { id: 'canvasBg' },
      { id: 'text' },
      { id: 'typography' },
      { id: 'texture-tool' },
    ],
  },
  {
    label: 'Effects',
    entries: [
      { id: 'shadows' },
      { id: 'threeD' },
      { id: 'animate' },
      { id: 'stroke' },
      { id: 'adjust' },
      { id: 'transform' },
      { id: 'perspective' },
      { id: 'alignment' },
      { id: 'nudge' },
      { id: 'shapeModifiers' },
      { id: 'vectors' },
      // Brush is an active tool rather than a dock panel, so it is not listed here.
      { id: 'eraser', label: 'Eraser' },
      { id: 'colorEraser', label: 'Color Eraser' },
      { id: 'slice', label: 'Slice / Curved Mask' },
    ],
  },
];

function Entry({
  label,
  shortcut,
  disabled,
  onSelect,
}: {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <MenubarItem disabled={disabled} onSelect={() => onSelect()} className="gap-8 text-xs">
      {label}
      {shortcut ? <MenubarShortcut>{shortcut}</MenubarShortcut> : null}
    </MenubarItem>
  );
}

function Toggle({
  label,
  checked,
  shortcut,
  onSelect,
  className = 'gap-8 text-xs',
}: {
  label: string;
  checked: boolean;
  shortcut?: string;
  onSelect: () => void;
  className?: string;
}) {
  return (
    <MenubarCheckboxItem checked={checked} onCheckedChange={() => onSelect()} className={className}>
      {label}
      {shortcut ? <MenubarShortcut>{shortcut}</MenubarShortcut> : null}
    </MenubarCheckboxItem>
  );
}

/**
 * Traditional desktop menu bar (File / Edit / Image / Layer / Select / View /
 * Window / Help) plus the quick actions: project title, undo/redo, zoom level
 * and Share/Export.
 *
 * Every item calls an existing controller method or editor handler; nothing
 * here implements editing logic of its own.
 */
export default function DesktopMenuBar({
  controller,
  hasSelection,
  selectedIsText,
  selectedIsImage,
  onNewProject,
  onOpenProjects,
  onGoHome,
  onSaveProject,
  onImportImages,
  onImportSpx,
  onExportSpx,
  onSendToPhone,
  onReceiveFromPhone,
  onSendToPc,
  onReceiveFromPc,
  onQuickExport,
  onExportSelection,
  onCropImage,
  onFillWithImage,
  onRemoveBackground,
  onShowShortcuts,
  onShowQuickGuides,
  onResetWorkspace,
  onShowWhatsNew,
  onShowAbout,
  onGridSettingsOpenChange,
  dockOpen,
  onToggleDock,
  toolRailOpen,
  onToggleToolRail,
  onSelectPanel,
}: DesktopMenuBarProps) {
  const { state, dispatch } = useEditor();
  const { timelineOpen, toggleTimeline } = useAnimation();
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState(state.projectName);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [fullscreen, setFullscreen] = useState(isDocumentFullscreen);
  useEffect(() => subscribeFullscreen(setFullscreen), []);
  const hasGuides = state.guides.h.length > 0 || state.guides.v.length > 0;

  const zoomPercent = Math.round(controller.zoom * 100);

  const withActive = (action: (obj: FabricObject) => void) => () => {
    const obj = controller.getCanvas()?.getActiveObject();
    if (obj) action(obj);
  };

  const openPanel = (panel: DockTabId) => () => onSelectPanel(panel);

  const startRename = () => {
    setName(state.projectName);
    setEditingName(true);
    setTimeout(() => nameInputRef.current?.select(), 50);
  };

  const commitRename = () => {
    dispatch({ type: 'SET_PROJECT_NAME', payload: name.trim() || 'Untitled Design' });
    setEditingName(false);
  };

  return (
    <div
      className="flex h-10 flex-shrink-0 items-center gap-1 px-2"
      style={{ background: '#11141A', borderBottom: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="desktop-menu-bar"
    >
      <div className="mr-1 flex flex-shrink-0 items-center px-1" aria-hidden="true">
        <CsLogoMark size={20} />
      </div>

      <Menubar className="h-8 flex-shrink-0 space-x-0 border-0 bg-transparent p-0 shadow-none">
        {/* ── File ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>File</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            {onGoHome && <Entry label="Back to Home" onSelect={onGoHome} />}
            {onGoHome && <MenubarSeparator />}
            <Entry label="New Project" shortcut="Ctrl+N" onSelect={() => void onNewProject()} />
            <Entry label="Open Projects…" shortcut="Ctrl+O" onSelect={onOpenProjects} />
            <Entry label="Save" shortcut="Ctrl+S" onSelect={() => void onSaveProject()} />
            <MenubarSeparator />
            <Entry label="Import Project..." onSelect={onImportSpx} />
            <Entry label="Export Project" onSelect={onExportSpx} />
            {onSendToPhone && <Entry label="Send to Phone (QR)" onSelect={onSendToPhone} />}
            {onReceiveFromPhone && <Entry label="Receive from Phone (QR)" onSelect={onReceiveFromPhone} />}
            {onSendToPc && <Entry label="Send to PC" onSelect={onSendToPc} />}
            {onReceiveFromPc && <Entry label="Receive from PC" onSelect={onReceiveFromPc} />}
            <MenubarSeparator />
            <Entry label="Import Images…" onSelect={onImportImages} />
            <MenubarSeparator />
            <Entry label="Export…" onSelect={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'export' })} />
            <Entry label="Quick Export as PNG" shortcut="Ctrl+Shift+E" onSelect={onQuickExport} />
            <Entry label="Export Selection as PNG" disabled={!hasSelection} onSelect={onExportSelection} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── Edit ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Edit</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Undo" shortcut="Ctrl+Z" disabled={!state.canUndo} onSelect={controller.undo} />
            <Entry label="Redo" shortcut="Ctrl+Y" disabled={!state.canRedo} onSelect={controller.redo} />
            <MenubarSeparator />
            <Entry label="Copy" shortcut="Ctrl+C" disabled={!hasSelection} onSelect={controller.copySelected} />
            <Entry label="Paste" shortcut="Ctrl+V" onSelect={controller.pasteSelected} />
            <Entry label="Duplicate" shortcut="Ctrl+D" disabled={!hasSelection} onSelect={() => controller.duplicateSelected()} />
            <Entry label="Delete" shortcut="Del" disabled={!hasSelection} onSelect={controller.deleteSelected} />
            <MenubarSeparator />
            <Entry label="Copy Style" disabled={!hasSelection} onSelect={controller.copyStyle} />
            <Entry label="Paste Style" disabled={!hasSelection} onSelect={controller.pasteStyle} />
            <MenubarSeparator />
            <Entry label="Reset Rotation" disabled={!hasSelection} onSelect={controller.resetRotation} />
            <Entry label="Reset Scale" disabled={!hasSelection} onSelect={controller.resetScale} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── Image ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Image</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Canvas Size…" onSelect={() => dispatch({ type: 'OPEN_CANVAS_SIZE' })} />
            <Entry label="Canvas Background…" onSelect={openPanel('canvasBg')} />
            <MenubarSeparator />
            <Entry label="Crop…" onSelect={onCropImage} />
            <Entry label="Fill Shape with Image…" disabled={!hasSelection || selectedIsImage} onSelect={onFillWithImage} />
            <Entry label="Background Remover…" onSelect={onRemoveBackground} />
            <MenubarSeparator />
            <Entry label="Rotate 90°" disabled={!hasSelection} onSelect={controller.rotate90} />
            <Entry label="Flip Horizontal" disabled={!hasSelection} onSelect={controller.flipHorizontal} />
            <Entry label="Flip Vertical" disabled={!hasSelection} onSelect={controller.flipVertical} />
            <MenubarSeparator />
            <Entry label="Adjustments…" disabled={!hasSelection} onSelect={openPanel('adjust')} />
            <Entry label="Filter Gallery…" disabled={!hasSelection} onSelect={openPanel('filterGallery')} />
            <Entry label="Duotone…" disabled={!hasSelection} onSelect={openPanel('duotone')} />
            <Entry label="Style & Fill…" disabled={!hasSelection} onSelect={openPanel('properties')} />
            <Entry label="Texture…" disabled={!hasSelection} onSelect={openPanel('texture-tool')} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── Layer ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Layer</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Group" shortcut="Ctrl+G" disabled={!hasSelection} onSelect={controller.groupSelected} />
            <Entry label="Ungroup" shortcut="Ctrl+Shift+G" disabled={!hasSelection} onSelect={controller.ungroupSelected} />
            <MenubarSeparator />
            <Entry label="Bring to Front" shortcut="Ctrl+Shift+]" disabled={!hasSelection} onSelect={withActive(controller.bringToFront)} />
            <Entry label="Bring Forward" shortcut="Ctrl+]" disabled={!hasSelection} onSelect={withActive(controller.bringForward)} />
            <Entry label="Send Backward" shortcut="Ctrl+[" disabled={!hasSelection} onSelect={withActive(controller.sendBackward)} />
            <Entry label="Send to Back" shortcut="Ctrl+Shift+[" disabled={!hasSelection} onSelect={withActive(controller.sendToBack)} />
            <MenubarSeparator />
            <Entry label="Lock / Unlock" shortcut="Ctrl+L" disabled={!hasSelection} onSelect={withActive(controller.toggleLock)} />
            <Entry label="Show / Hide" disabled={!hasSelection} onSelect={withActive(controller.toggleVisibility)} />
            <MenubarSeparator />
            <Entry label="Create Mask from Selection" disabled={!hasSelection} onSelect={controller.applyMaskFromSelection} />
            <Entry label="Release Mask" disabled={!hasSelection} onSelect={controller.releaseMask} />
            <MenubarSeparator />
            <Entry label="Layers Panel" onSelect={openPanel('layers')} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── Select ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Select</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Select All" shortcut="Ctrl+A" onSelect={controller.selectAll} />
            <Entry label="Deselect" shortcut="Esc" disabled={!hasSelection} onSelect={controller.clearSelection} />
            <MenubarSeparator />
            <Entry label="Inverse Selection" onSelect={controller.selectInverse} />
            <Entry label="Select Same Type" disabled={!hasSelection} onSelect={controller.selectSameType} />
            <Entry label="Select Next Layer" shortcut="Tab" onSelect={controller.selectNextLayer} />
            <Entry label="Select Previous Layer" shortcut="Shift+Tab" onSelect={controller.selectPreviousLayer} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── View ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>View</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Zoom In" shortcut="Ctrl++" onSelect={controller.zoomIn} />
            <Entry label="Zoom Out" shortcut="Ctrl+-" onSelect={controller.zoomOut} />
            <Entry label="Fit to Screen" shortcut="Ctrl+0" onSelect={controller.resetZoom} />
            <Entry label="Actual Size (100%)" onSelect={() => controller.setZoomLevel(100)} />
            <Entry label="Zoom to Selection" disabled={!hasSelection} onSelect={controller.zoomToSelection} />
            <MenubarSeparator />
            <Toggle label="Rulers" checked={state.showRulers} onSelect={() => dispatch({ type: 'TOGGLE_RULERS' })} />
            <Toggle label="Guides" checked={state.showGuides} onSelect={() => dispatch({ type: 'TOGGLE_GUIDES' })} />
            <Toggle label="Grid" shortcut="Shift+G" checked={state.gridEnabled} onSelect={() => dispatch({ type: 'TOGGLE_GRID' })} />
            <Toggle label="Smart Snapping" checked={state.snapToGrid} onSelect={() => dispatch({ type: 'TOGGLE_SNAP' })} />
            <Entry label="Grid Settings…" onSelect={() => onGridSettingsOpenChange(true)} />
            <MenubarSeparator />
            <Toggle label="Lock Guides" checked={state.guidesLocked} onSelect={() => dispatch({ type: 'TOGGLE_GUIDES_LOCKED' })} />
            <Entry label="Clear Guides" disabled={!hasGuides} onSelect={() => dispatch({ type: 'SET_GUIDES', payload: { h: [], v: [] } })} />
            <MenubarSeparator />
            <Toggle label="Full Screen" shortcut="F11" checked={fullscreen} onSelect={() => void toggleDocumentFullscreen()} />
            <Toggle label="Show Panels" checked={dockOpen} onSelect={onToggleDock} />
          </MenubarContent>
        </MenubarMenu>

        {/* ── Window ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Window</MenubarTrigger>
          <MenubarContent className={WINDOW_CONTENT_CLASS}>
            {WINDOW_GROUPS.map((group) => (
              <MenubarGroup key={group.label}>
                <MenubarLabel className={WINDOW_LABEL_CLASS}>{group.label}</MenubarLabel>
                {group.entries.map((entry) => {
                  const tab = DOCK_TABS.find((t) => t.id === entry.id);
                  const label = entry.label ?? tab?.label ?? entry.id;
                  return (
                    <Toggle
                      key={entry.id}
                      label={label}
                      className={WINDOW_ITEM_CLASS}
                      checked={state.activePanel === entry.id}
                      onSelect={() => {
                        const disabled = (tab?.needsSelection && !hasSelection) || (tab?.needsText && !selectedIsText);
                        if (!disabled) onSelectPanel(entry.id);
                      }}
                    />
                  );
                })}
                <MenubarSeparator className="my-0.5 bg-white/[0.07]" />
              </MenubarGroup>
            ))}
            <MenubarGroup>
              <MenubarLabel className={WINDOW_LABEL_CLASS}>Workspace</MenubarLabel>
              <Toggle label="Show Panels" className={WINDOW_ITEM_CLASS} checked={dockOpen} onSelect={onToggleDock} />
              <Toggle label="Show Tool Rail" className={WINDOW_ITEM_CLASS} checked={toolRailOpen} onSelect={onToggleToolRail} />
              <Toggle label="Show Timeline" className={WINDOW_ITEM_CLASS} checked={timelineOpen} onSelect={toggleTimeline} />
              <MenubarItem onSelect={() => onResetWorkspace()} className={`${WINDOW_ITEM_CLASS} pl-8`}>
                Reset Workspace
              </MenubarItem>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>

        {/* ── Help ── */}
        <MenubarMenu>
          <MenubarTrigger className={MENU_TRIGGER_CLASS}>Help</MenubarTrigger>
          <MenubarContent className={MENU_CONTENT_CLASS}>
            <Entry label="Keyboard Shortcuts" shortcut="?" onSelect={onShowShortcuts} />
            <Entry label="Quick Guides" onSelect={onShowQuickGuides} />
            <Entry label="Reset Workspace" onSelect={onResetWorkspace} />
            <MenubarSeparator />
            <Entry label="What's New" onSelect={onShowWhatsNew} />
            <Entry label="About Spiexel" onSelect={onShowAbout} />
          </MenubarContent>
        </MenubarMenu>
      </Menubar>

      {/* ── Project title ── */}
      <div className="flex min-w-0 flex-1 items-center justify-center px-2">
        {editingName ? (
          <input
            ref={nameInputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              if (event.key === 'Enter') nameInputRef.current?.blur();
              if (event.key === 'Escape') {
                setName(state.projectName);
                setEditingName(false);
              }
            }}
            className="w-56 border-b border-primary bg-transparent text-center text-sm font-medium text-foreground outline-none"
            data-testid="input-project-title"
          />
        ) : (
          <button
            type="button"
            onClick={startRename}
            className="max-w-[320px] truncate px-2 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
            data-testid="button-project-title"
          >
            {state.projectName}
            {state.isDirty && <span className="ml-1 text-primary">•</span>}
          </button>
        )}
      </div>

      {/* ── Quick actions ── */}
      <div className="flex flex-shrink-0 items-center gap-0.5">
        <SpiexelLinkButton />
        <ShowcaseButton />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={controller.undo} disabled={!state.canUndo} data-testid="button-undo">
              <Undo2 size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
        </Tooltip>
        <HistoryDropdown controller={controller} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={controller.redo} disabled={!state.canRedo} data-testid="button-redo">
              <Redo2 size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Redo (Ctrl+Y)</TooltipContent>
        </Tooltip>

        <div className="mx-1 h-5 w-px" style={{ background: 'rgba(255,255,255,0.1)' }} />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 font-mono text-xs" data-testid="button-zoom-menu">
              {zoomPercent}%
              <ChevronDown size={12} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[140px] border-cyan-400/20 bg-[#11141A] text-foreground">
            {ZOOM_PRESETS.map((percent) => (
              <DropdownMenuItem key={percent} className="text-xs" onSelect={() => controller.setZoomLevel(percent)}>
                {percent}%
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-xs" onSelect={() => controller.resetZoom()}>
              Fit to Screen
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="mx-1 h-5 w-px" style={{ background: 'rgba(255,255,255,0.1)' }} />

        <Button
          size="sm"
          className="h-8 gap-1.5 px-3 text-xs"
          onClick={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'export' })}
          data-testid="button-share-export"
        >
          <Share2 size={13} />
          Export
        </Button>
      </div>

    </div>
  );
}
