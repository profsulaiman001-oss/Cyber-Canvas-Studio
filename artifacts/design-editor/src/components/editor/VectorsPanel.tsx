import { useState } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { PenTool, Minus, Spline, GitBranch, Scissors, Unlink, Crosshair, Pencil } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { isEditableVectorPath } from '@/lib/vectorTarget';

/** Circular-arc glyph with its two end nodes (lucide has no matching icon). */
function ArcIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M4 18a14 14 0 0 1 14-14" />
      <circle cx="4" cy="19" r="2" />
      <circle cx="19" cy="4" r="2" />
    </svg>
  );
}

interface VectorsPanelProps {
  controller: CanvasController;
  onPenStart: () => void;
  /** Opens / focuses the Vector Node Editor for the editable path and enters node-edit mode. */
  onEditVector: () => void;
}

function ToolCard({
  icon, label, onClick, active = false, disabled = false, accent = '#00F5FF', testId,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  accent?: string;
  testId?: string;
}) {
  return (
    <button
      data-testid={testId}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="flex min-w-0 w-full flex-col gap-1.5 p-3 rounded-xl border transition-all active:scale-95 disabled:opacity-30 text-left"
      style={{
        background: active ? `${accent}1a` : 'rgba(255,255,255,0.03)',
        borderColor: active ? accent : 'rgba(255,255,255,0.1)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="shrink-0" style={{ color: accent }}>{icon}</div>
        <span className="min-w-0 text-xs font-semibold leading-tight" style={{ color: active ? accent : '#e5e7eb' }}>{label}</span>
      </div>
    </button>
  );
}

export default function VectorsPanel({ controller, onPenStart, onEditVector }: VectorsPanelProps) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const isOpen = state.activePanel === 'vectors';
  const isPenActive = state.activeTool === 'pen';
  const hasSelection = state.selectedObjectIds.length > 0;
  const multiSelection = state.selectedObjectIds.length >= 2;

  // `Edit Vector` is derived from the selection (or the path already being
  // edited), never from dock / panel state: dismissing the dock or this panel
  // cannot lose the target, and it stays reachable for as long as the path
  // remains selected. Hidden entirely when nothing editable is selected.
  const editingPath = controller.isVectorEditActive ? controller.getVectorEditObject() : null;
  const selectedPath = state.selectedObjectIds.length <= 1 ? controller.selectedObject : null;
  const canEditVector = isEditableVectorPath(editingPath) || isEditableVectorPath(selectedPath);
  const isEditingVector = !!editingPath;

  const [maskMode, setMaskMode] = useState<'apply' | 'release' | null>(null);

  const close = () => dispatch({ type: 'CLOSE_PANEL' });

  const startPen = () => {
    onPenStart();
    close();
  };

  const addLine = () => {
    controller.addLine();
    close();
  };

  const addBezier = () => {
    onPenStart();
    controller.activateBezierPen();
    close();
  };

  const addSpline = () => {
    onPenStart();
    controller.activateSplinePen();
    close();
  };

  const startDrawTool = (tool: 'freehand' | 'arc') => {
    onPenStart();
    controller.activateDrawTool(tool);
    close();
  };

  const applyMask = () => {
    if (!multiSelection) {
      toast({
        title: 'Select 2 objects',
        description: 'Select the content layer and the mask shape together, then apply mask.',
      });
      return;
    }
    controller.applyMaskFromSelection();
    toast({ title: 'Mask applied', description: 'Top object is now clipping the layer below it.' });
    setMaskMode(null);
    close();
  };

  const releaseMask = () => {
    if (!hasSelection) {
      toast({ title: 'Select an object', description: 'Select a masked object to release its clip.' });
      return;
    }
    controller.releaseMask();
    toast({ title: 'Mask released', description: 'Clipping path removed from selection.' });
    setMaskMode(null);
  };

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={{ maxHeight: '72vh', background: '#11141A', border: 'none', overflowY: 'auto' }}
        data-testid="vectors-panel"
      >
        <SheetHeader className="px-4 pt-4 pb-2">
          <SheetTitle className="text-sm font-semibold flex items-center gap-2">
            <GitBranch size={15} className="text-primary" />
            Vector Workshop
          </SheetTitle>
        </SheetHeader>

        <div className="px-4 space-y-5" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>

          {/* ── Path Creation Tools ── */}
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-2">Path Creation</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <ToolCard
                icon={<PenTool size={18} />}
                label="Pen Tool"
                onClick={startPen}
                active={isPenActive && !controller.drawTool}
                accent="#00F5FF"
              />
              <ToolCard
                icon={<Minus size={18} />}
                label="Line Tool"
                onClick={addLine}
                accent="#00F5FF"
              />
              <ToolCard
                icon={<GitBranch size={18} />}
                label="Bézier Curve"
                onClick={addBezier}
                accent="#00F5FF"
              />
              <ToolCard
                icon={<Spline size={18} />}
                label="Spline Path"
                onClick={addSpline}
                accent="#00F5FF"
              />
              <ToolCard
                icon={<Pencil size={18} />}
                label="Freehand / Pencil"
                onClick={() => startDrawTool('freehand')}
                active={isPenActive && controller.drawTool === 'freehand'}
                accent="#00F5FF"
                testId="vectors-freehand"
              />
              <ToolCard
                icon={<ArcIcon size={18} />}
                label="Arc"
                onClick={() => startDrawTool('arc')}
                active={isPenActive && controller.drawTool === 'arc'}
                accent="#00F5FF"
                testId="vectors-arc"
              />
              {canEditVector && (
                <ToolCard
                  icon={<Crosshair size={18} />}
                  label="Edit Vector"
                  onClick={onEditVector}
                  active={isEditingVector}
                  accent="#00F5FF"
                  testId="vectors-edit-vector"
                />
              )}
            </div>
          </div>

          {/* ── Universal Mask Tool ── */}
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-2">Clipping Mask</p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <ToolCard
                icon={<Scissors size={18} />}
                label="Apply Mask"
                onClick={applyMask}
                active={maskMode === 'apply'}
                accent="#00F5FF"
                disabled={!multiSelection}
              />
              <ToolCard
                icon={<Unlink size={18} />}
                label="Release Mask"
                onClick={releaseMask}
                active={maskMode === 'release'}
                accent="#00F5FF"
                disabled={!hasSelection}
              />
            </div>
          </div>

        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
