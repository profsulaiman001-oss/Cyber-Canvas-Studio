import { useState, useCallback } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { useToast } from '@/hooks/use-toast';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { Layers2 } from 'lucide-react';
import { performBooleanOp, type BoolOp } from '@/lib/shapeModifiers';

interface OpDef {
  id: BoolOp;
  label: string;
  description: string;
  emoji: string;
}

const OPS: OpDef[] = [
  { id: 'unite',     label: 'Union',       description: 'Merge all selected shapes into one outline',       emoji: '⊕' },
  { id: 'subtract',  label: 'Subtract',    description: 'Top shape cuts away from bottom shape',            emoji: '⊖' },
  { id: 'intersect', label: 'Intersect',   description: 'Keep only the overlapping region',                emoji: '⊗' },
  { id: 'exclude',   label: 'Exclude',     description: 'Keep everything except the overlap (XOR)',        emoji: '⊘' },
  { id: 'divide',    label: 'Divide',      description: 'Split shapes at every intersection',              emoji: '⊞' },
  { id: 'trim',      label: 'Trim',        description: 'Remove portions hidden by overlapping shapes',    emoji: '✂' },
  { id: 'weld',      label: 'Weld',        description: 'Fuse touching outlines into a single shape',      emoji: '⊛' },
  { id: 'compound',  label: 'Compound',    description: 'Combine into a compound path (even-odd fill)',    emoji: '◈' },
];

interface ShapeModifiersPanelProps { controller: CanvasController }

export default function ShapeModifiersPanel({ controller }: ShapeModifiersPanelProps) {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const isOpen = state.activePanel === 'shapeModifiers';
  const [processing, setProcessing] = useState<BoolOp | null>(null);

  const canvas = controller.getCanvas();
  const activeObjs = canvas?.getActiveObjects() || [];
  const canOperate = activeObjs.length >= 2;

  const handleOp = useCallback(async (op: BoolOp) => {
    const c = controller.getCanvas();
    if (!c) return;
    const objs = c.getActiveObjects().filter((o) => !['activeselection'].includes(o.type || ''));
    if (objs.length < 2) {
      toast({ title: 'Select at least 2 objects', variant: 'destructive' });
      return;
    }
    setProcessing(op);
    try {
      // Commit any edit still waiting in the history debounce, so one Undo
      // returns exactly to the layers as they were before this modifier.
      controller.pushUndoNow();
      const result = await performBooleanOp(objs, op, c);
      if (result) {
        controller.pushUndoNow();
        controller.syncObjects();
        toast({
          title: result === 'styled-group'
            ? `${OPS.find(o => o.id === op)?.label} kept as a styled group`
            : `${OPS.find(o => o.id === op)?.label} applied`,
          description: result === 'styled-group'
            ? 'Different fills, effects or image pixels cannot be represented by one path, so the original styled objects were preserved.'
            : undefined,
        });
      } else {
        toast({ title: 'Operation produced no result', description: 'Objects may not overlap', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'Operation failed', description: String(e), variant: 'destructive' });
    } finally {
      setProcessing(null);
    }
  }, [controller, toast]);

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={{ maxHeight: '70vh', background: '#11141A', border: 'none', overflowY: 'auto' }}
        data-testid="shape-modifiers-panel"
      >
        <SheetHeader className="px-4 pt-4 pb-2">
          <SheetTitle className="text-sm font-semibold flex items-center gap-2">
            <Layers2 size={15} className="text-primary" />
            Shape Modifiers
          </SheetTitle>
        </SheetHeader>

        <div className="px-4 pb-4 space-y-4" style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
          {!canOperate && (
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
                color: '#6b7280',
              }}
            >
              <span>Select 2 or more shapes to enable boolean operations</span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {OPS.map((op) => (
              <button
                key={op.id}
                disabled={!canOperate || processing !== null}
                onClick={() => handleOp(op.id)}
                className="flex min-w-0 w-full flex-col items-start gap-1 p-3 rounded-xl text-left transition-all disabled:opacity-40"
                style={{
                  background: processing === op.id ? 'rgba(0,245,255,0.15)' : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${processing === op.id ? '#00F5FF' : 'rgba(255,255,255,0.1)'}`,
                }}
              >
                <div className="flex items-center gap-2 w-full">
                  <span className="text-xl leading-none">{op.emoji}</span>
                  <span className="text-sm font-semibold text-foreground">{op.label}</span>
                  {processing === op.id && (
                    <span className="ml-auto text-[10px] text-primary animate-pulse">working…</span>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground leading-snug">{op.description}</p>
              </button>
            ))}
          </div>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
