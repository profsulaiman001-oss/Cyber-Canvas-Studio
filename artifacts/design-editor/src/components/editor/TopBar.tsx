import {
  ClipboardPaste,
  ChevronLeft,
  Copy,
  Grid3x3,
  LayoutTemplate,
  Magnet,
  Menu,
  Palette,
  Redo2,
  Ruler,
  Undo2,
} from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface TopBarProps {
  onUndo: () => void;
  onRedo: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onOpenProjects?: () => void;
  /** Save and return to the Home screen. Button is hidden when omitted. */
  onGoHome?: () => void;
  gridSettingsOpen: boolean;
  onGridSettingsOpenChange: (open: boolean) => void;
}

export default function TopBar({
  onUndo,
  onRedo,
  onCopy,
  onPaste,
  onOpenProjects,
  onGoHome,
  gridSettingsOpen,
  onGridSettingsOpenChange,
}: TopBarProps) {
  const { state, dispatch } = useEditor();
  // Narrow buttons on phones so every utility icon fits beside the project name.
  const btnSize = 'h-8 w-7 shrink-0 max-[339px]:w-6 min-[430px]:w-8';
  const iconBtn = (active: boolean) => ({
    color: active ? '#00F5FF' : undefined,
    filter: active ? 'drop-shadow(0 0 4px #00F5FF80)' : undefined,
  });

  return (
    <div
      className="flex-shrink-0 flex items-center"
      style={{ height: '52px', background: '#11141A', borderBottom: '1px solid rgba(0,245,255,0.1)' }}
      data-testid="top-bar"
    >
      <div className="flex items-center pl-0.5 shrink-0">
        {onGoHome && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={btnSize}
                onClick={onGoHome}
                aria-label="Back to Home"
                data-testid="button-go-home"
              >
                <ChevronLeft size={20} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Home</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={btnSize}
              onClick={() => {
                if (onOpenProjects) onOpenProjects();
                else dispatch({ type: 'TOGGLE_PANEL', payload: 'project' });
              }}
              data-testid="button-open-projects"
            >
              <Menu size={18} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Projects</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex min-w-[44px] flex-1 items-center justify-center">
        <span className="line-clamp-2 break-words px-0.5 text-center text-[11px] font-medium leading-tight text-foreground/80 min-[430px]:text-sm"
          title={state.projectName}>
          {state.projectName}{state.isDirty && <span className="text-primary ml-1">•</span>}
        </span>
      </div>

      <div
        className="flex min-w-0 items-center pr-0.5"
        style={{ overflowX: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className={btnSize} onClick={onUndo} disabled={!state.canUndo}>
              <Undo2 size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Undo</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className={btnSize} onClick={onRedo} disabled={!state.canRedo}>
              <Redo2 size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Redo</TooltipContent>
        </Tooltip>

        <div className="hidden h-5 w-px shrink-0 min-[480px]:mx-0.5 min-[480px]:block" style={{ background: 'rgba(255,255,255,0.1)' }} />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className={btnSize} onClick={onCopy}>
              <Copy size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy (Ctrl+C)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className={btnSize} onClick={onPaste}>
              <ClipboardPaste size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Paste (Ctrl+V)</TooltipContent>
        </Tooltip>

        <div className="hidden h-5 w-px shrink-0 min-[480px]:mx-0.5 min-[480px]:block" style={{ background: 'rgba(255,255,255,0.1)' }} />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={btnSize}
              onClick={() => onGridSettingsOpenChange(true)}
              style={iconBtn(state.gridEnabled || gridSettingsOpen)}
              data-testid="button-grid"
            >
              <Grid3x3 size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Grid Settings</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={btnSize}
              onClick={() => dispatch({ type: 'TOGGLE_RULERS' })}
              style={iconBtn(state.showRulers)}
              aria-label={state.showRulers ? 'Hide rulers' : 'Show rulers'}
              aria-pressed={state.showRulers}
              data-testid="button-rulers"
            >
              <Ruler size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Rulers</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={btnSize}
              onClick={() => dispatch({ type: 'TOGGLE_SNAP' })}
              style={iconBtn(state.snapToGrid)}
              aria-label={state.snapToGrid ? 'Disable smart snapping' : 'Enable smart snapping'}
              aria-pressed={state.snapToGrid}
              data-testid="button-snap"
            >
              <Magnet size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{state.snapToGrid ? 'Disable smart snapping' : 'Enable smart snapping'}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={btnSize}
              onClick={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasBg' })}
              style={iconBtn(state.activePanel === 'canvasBg')}
            >
              <Palette size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Canvas Background</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className={btnSize} onClick={() => dispatch({ type: 'TOGGLE_PANEL', payload: 'canvasSize' })}>
              <LayoutTemplate size={15} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Canvas Size</TooltipContent>
        </Tooltip>
      </div>

    </div>
  );
}