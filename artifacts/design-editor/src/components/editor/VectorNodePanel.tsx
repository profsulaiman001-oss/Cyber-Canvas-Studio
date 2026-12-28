import { useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ArrowLeftRight,
  Crosshair,
  Minus,
  Move,
  PenTool,
  Plus,
  Scissors,
  Spline,
  Square,
  Waves,
} from 'lucide-react';
import { VectorAnchor } from '@/hooks/useFabricCanvas';
import type { NodeSmoothInfo } from '@/lib/vectorSmooth';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';

type VectorParameter = 'point' | 'nudge' | 'addDelete' | 'smooth' | 'path' | 'pen';

const NUDGE_STEPS = [0.5, 1, 5, 10];
/** Remembered between edit sessions (the panel remounts for each one). */
let lastNudgeStep = 1;

interface VectorNodePanelProps {
  vectorAnchors: VectorAnchor[];
  selectedAnchorIdx: number | null;
  onSelectAnchor: (idx: number | null) => void;
  onAddNode: () => void;
  onDeleteNode: () => void;
  onNudgeNode: (dx: number, dy: number) => void;
  onReverseDirection: () => void;
  onSplitAtPoint: () => void;
  /** What splitting at the selected node would do; null disables the button. */
  splitKind: 'open' | 'split' | null;
  onSetNodePosition: (x: number, y: number) => void;
  onSetCurveType: (curve: 'corner' | 'curve') => void;
  /** Smooth availability and current percent of the selected node. */
  smoothInfo: NodeSmoothInfo;
  /** Live smoothing (0-100) while the slider moves; must not create history. */
  onSmoothChange: (percent: number) => void;
  /** Slider released: commit one undo/redo entry. */
  onSmoothCommit: () => void;
  /** Node indices (anchor order) whose opposite handles are explicitly mirrored. */
  mirroredNodes: number[];
  onSetNodeMirrored: (enabled: boolean) => void;
  onReactivatePen: () => void;
  /** Docked layout only: finish node editing and return to the normal selection. */
  onFinish?: () => void;
  /**
   * Docked layout only: Fill and Stroke controls rendered inside the editor
   * (wired by the host to the existing Style & Fill / Stroke handlers), so
   * styling never ends the node-edit session.
   */
  styleSlot?: ReactNode;
}

/** Mobile / floating tray position: identical to the 3D and Zoom trays. */
const FLOATING =
  'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2';

const PARAMETER_LABELS: Record<VectorParameter, string> = {
  point: 'Point Select',
  nudge: 'Nudge',
  addDelete: 'Add / Delete',
  smooth: 'Smooth',
  path: 'Reverse / Split',
  pen: 'Pen Draw',
};

const parameterIcons = {
  point: Crosshair,
  nudge: Move,
  addDelete: Plus,
  smooth: Waves,
  path: ArrowLeftRight,
  pen: PenTool,
};

/* Shared control styling for the docked layout (matches the 3D / Zoom cards). */
const DOCK_BTN =
  'flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40';
const DOCK_BTN_IDLE =
  'border-white/10 bg-white/[0.035] text-slate-300 hover:border-primary/30 hover:bg-primary/10 hover:text-primary';
const DOCK_BTN_ACTIVE = 'border-primary/40 bg-primary/10 text-primary';
const DOCK_SECTION_LABEL = 'mb-2 block text-[10px] font-semibold uppercase tracking-wider text-cyan-300';

function formatCoord(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function coordinateRange(value: number) {
  const lower = Math.floor(value / 100) * 100 - 500;
  const upper = Math.ceil(value / 100) * 100 + 500;
  return { min: Math.min(-5000, lower), max: Math.max(5000, upper) };
}

export default function VectorNodePanel({
  vectorAnchors,
  selectedAnchorIdx,
  onSelectAnchor,
  onAddNode,
  onDeleteNode,
  onNudgeNode,
  onReverseDirection,
  onSplitAtPoint,
  splitKind,
  onSetNodePosition,
  onSetCurveType,
  smoothInfo,
  onSmoothChange,
  onSmoothCommit,
  mirroredNodes,
  onSetNodeMirrored,
  onReactivatePen,
  onFinish,
  styleSlot,
}: VectorNodePanelProps) {
  const [activeParameter, setActiveParameter] = useState<VectorParameter>('point');
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  const ActiveParamIcon = parameterIcons[activeParameter];
  const anchorOnlyList = vectorAnchors.filter((anchor) => anchor.kind === 'anchor');
  const totalAnchors = anchorOnlyList.length;
  const selectedAnchor = selectedAnchorIdx === null ? null : anchorOnlyList[selectedAnchorIdx] ?? null;
  const currentAnchorDisplay = selectedAnchorIdx === null ? '-' : selectedAnchorIdx + 1;
  const xRange = coordinateRange(selectedAnchor?.localX ?? 0);
  const yRange = coordinateRange(selectedAnchor?.localY ?? 0);
  const isCurve = selectedAnchor?.commandType === 'C' || selectedAnchor?.commandType === 'Q';

  // Local value while dragging keeps the thumb steady; falls back to the node's measured smoothness.
  const [smoothDraft, setSmoothDraft] = useState<number | null>(null);
  const smoothReady = smoothInfo.status === 'ready';
  const smoothValue = smoothReady ? smoothDraft ?? smoothInfo.percent : 0;
  const smoothHint =
    smoothInfo.status === 'no-selection'
      ? 'Select a node'
      : smoothInfo.status === 'end-node'
        ? 'End node has one segment'
        : smoothInfo.status === 'unsupported'
          ? 'Node can’t be smoothed'
          : null;
  const handleSmoothChange = ([value]: number[]) => {
    setSmoothDraft(value);
    onSmoothChange(value);
  };
  const handleSmoothCommit = () => {
    onSmoothCommit();
    setSmoothDraft(null);
  };

  const selectAnchor = (nextIndex: number) => {
    if (totalAnchors === 0) return;
    onSelectAnchor((nextIndex + totalAnchors) % totalAnchors);
  };

  // Handles are independent by default; mirroring is opt-in per node.
  const isMirrored = selectedAnchorIdx !== null && mirroredNodes.includes(selectedAnchorIdx);

  const nudgeActions = [
    { label: 'Nudge left', dx: -1, dy: 0, Icon: ArrowLeft },
    { label: 'Nudge right', dx: 1, dy: 0, Icon: ArrowRight },
    { label: 'Nudge up', dx: 0, dy: -1, Icon: ArrowUp },
    { label: 'Nudge down', dx: 0, dy: 1, Icon: ArrowDown },
  ];

  const [nudgeStep, setNudgeStep] = useState(lastNudgeStep);
  const nudge = (dx: number, dy: number) => onNudgeNode(dx * nudgeStep, dy * nudgeStep);
  const stepPicker = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.04] px-1.5 font-mono text-[10px] text-primary hover:bg-primary/10"
          aria-label={`Nudge step: ${nudgeStep}px`}
          title="Nudge step"
          data-testid="button-nudge-step"
        >
          {nudgeStep}px
          <ChevronDown size={10} className="shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" sideOffset={8} className="z-[10000] min-w-[88px] border-cyan-400/20 bg-[#11141A] text-foreground">
        <DropdownMenuRadioGroup
          value={String(nudgeStep)}
          onValueChange={(value) => {
            lastNudgeStep = Number(value);
            setNudgeStep(lastNudgeStep);
          }}
        >
          {NUDGE_STEPS.map((step) => (
            <DropdownMenuRadioItem key={step} value={String(step)} className="font-mono text-xs data-[state=checked]:text-primary">
              {step}px
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const pathActions = (buttonClass: string) => (
    <>
      <button
        type="button"
        onClick={onReverseDirection}
        disabled={totalAnchors < 2}
        className={buttonClass}
        data-testid="vector-reverse"
      >
        <ArrowLeftRight size={13} className="shrink-0" /> <span className="truncate">Reverse Direction</span>
      </button>
      <button
        type="button"
        onClick={onSplitAtPoint}
        disabled={!splitKind}
        className={buttonClass}
        title={splitKind === 'open' ? 'Open the outline at this node' : splitKind === 'split' ? 'Cut into two paths at this node' : 'Select a node that is not a path end'}
        data-testid="vector-split"
      >
        <Scissors size={13} className="shrink-0" /> <span className="truncate">Split at Point</span>
      </button>
    </>
  );

  const curveTypeDisabledCorner = !selectedAnchor || selectedAnchor.commandType === 'M' || !isCurve;
  const curveTypeDisabledCurve = !selectedAnchor || selectedAnchor.commandType === 'M' || isCurve;

  /* ─── Desktop right dock: one vertical card, every control reachable by scrolling the dock ─── */
  if (docked) {
    return (
      <DockableTray floatingClassName={FLOATING} data-testid="vector-node-toolbar">
        <div
          className="overflow-hidden rounded-2xl"
          style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.25)' }}
          data-testid="vector-node-studio"
        >
          <div className="space-y-4 px-4 pb-4 pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Crosshair size={14} className="shrink-0 text-primary" />
                <span className="truncate text-xs font-semibold text-primary">Vector Node Studio</span>
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-primary" data-testid="vector-point-readout">
                {totalAnchors === 0 ? 'No nodes' : `Point ${currentAnchorDisplay} / ${totalAnchors}`}
              </span>
            </div>

            {/* Mode: node editing (current) vs. drawing more points with the pen */}
            <div>
              <span className={DOCK_SECTION_LABEL}>Mode</span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Vector editing mode">
                <button
                  type="button"
                  aria-pressed="true"
                  className={`${DOCK_BTN} ${DOCK_BTN_ACTIVE}`}
                  data-testid="vector-mode-node"
                >
                  <Crosshair size={13} className="shrink-0" />
                  <span className="truncate">Node Edit</span>
                </button>
                <button
                  type="button"
                  onClick={onReactivatePen}
                  aria-pressed="false"
                  className={`${DOCK_BTN} ${DOCK_BTN_IDLE}`}
                  data-testid="vector-mode-pen"
                >
                  <PenTool size={13} className="shrink-0" />
                  <span className="truncate">Draw with Pen</span>
                </button>
              </div>
            </div>

            <div>
              <span className={DOCK_SECTION_LABEL}>Anchor point</span>
              <div className="flex h-8 min-w-0 items-center gap-1 rounded-lg border border-primary/20 bg-primary/[0.06] px-0.5">
                <button
                  type="button"
                  onClick={() => selectAnchor((selectedAnchorIdx ?? 0) - 1)}
                  disabled={totalAnchors === 0}
                  aria-label="Previous vector point"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 disabled:opacity-35"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="min-w-0 flex-1 truncate text-center font-mono text-[10px] font-semibold text-primary">
                  {totalAnchors === 0 ? 'No nodes' : `Point ${currentAnchorDisplay} / ${totalAnchors}`}
                </span>
                <button
                  type="button"
                  onClick={() => selectAnchor((selectedAnchorIdx ?? -1) + 1)}
                  disabled={totalAnchors === 0}
                  aria-label="Next vector point"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 disabled:opacity-35"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onAddNode}
                  disabled={totalAnchors === 0}
                  className={`${DOCK_BTN} ${DOCK_BTN_IDLE}`}
                  aria-label="Add node"
                >
                  <Plus size={14} className="shrink-0" /> <span className="truncate">Add Node</span>
                </button>
                <button
                  type="button"
                  onClick={onDeleteNode}
                  disabled={!selectedAnchor}
                  className={`${DOCK_BTN} ${DOCK_BTN_IDLE}`}
                  aria-label="Delete selected node"
                >
                  <Minus size={14} className="shrink-0" /> <span className="truncate">Delete Node</span>
                </button>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">Nudge</span>
                {stepPicker}
              </div>
              <div className="grid grid-cols-4 gap-2" role="group" aria-label={`Nudge selected vector point by ${nudgeStep} pixels`}>
                {nudgeActions.map(({ label, dx, dy, Icon }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => nudge(dx, dy)}
                    disabled={!selectedAnchor}
                    aria-label={label}
                    className={`${DOCK_BTN} ${DOCK_BTN_IDLE}`}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className={DOCK_SECTION_LABEL}>Path</span>
              <div className="grid grid-cols-2 gap-2">{pathActions(`${DOCK_BTN} ${DOCK_BTN_IDLE}`)}</div>
            </div>

            <div className="space-y-3">
              <span className={DOCK_SECTION_LABEL}>Position</span>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Point X</Label>
                  <span className="font-mono text-[11px] text-primary">{selectedAnchor ? formatCoord(selectedAnchor.localX) : '—'}</span>
                </div>
                <Slider
                  min={xRange.min}
                  max={xRange.max}
                  step={0.1}
                  value={[selectedAnchor?.localX ?? 0]}
                  onValueChange={([x]) => selectedAnchor && onSetNodePosition(x, selectedAnchor.localY)}
                  disabled={!selectedAnchor}
                  aria-label="Selected point X coordinate"
                  className="w-full"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Point Y</Label>
                  <span className="font-mono text-[11px] text-primary">{selectedAnchor ? formatCoord(selectedAnchor.localY) : '—'}</span>
                </div>
                <Slider
                  min={yRange.min}
                  max={yRange.max}
                  step={0.1}
                  value={[selectedAnchor?.localY ?? 0]}
                  onValueChange={([y]) => selectedAnchor && onSetNodePosition(selectedAnchor.localX, y)}
                  disabled={!selectedAnchor}
                  aria-label="Selected point Y coordinate"
                  className="w-full"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-3">
              <div>
                <span className={DOCK_SECTION_LABEL}>Handle type</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSetCurveType('corner')}
                    disabled={curveTypeDisabledCorner}
                    aria-pressed={!isCurve}
                    className={`${DOCK_BTN} ${!isCurve ? DOCK_BTN_ACTIVE : DOCK_BTN_IDLE}`}
                  >
                    <Square size={13} className="shrink-0" /> Corner
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetCurveType('curve')}
                    disabled={curveTypeDisabledCurve}
                    aria-pressed={isCurve}
                    className={`${DOCK_BTN} ${isCurve ? DOCK_BTN_ACTIVE : DOCK_BTN_IDLE}`}
                  >
                    <Spline size={13} className="shrink-0" /> Smooth curve
                  </button>
                </div>
                <p className="mt-1.5 text-[9px] leading-snug text-muted-foreground">
                  Straight segments stay straight until you choose a curve.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Smoothness</Label>
                  <span className="font-mono text-[11px] text-primary">{smoothReady ? `${Math.round(smoothValue)}%` : smoothHint}</span>
                </div>
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  value={[smoothValue]}
                  onValueChange={handleSmoothChange}
                  onValueCommit={handleSmoothCommit}
                  disabled={!smoothReady}
                  aria-label="Selected point smoothness"
                  className="w-full"
                />
                <p className="text-[9px] leading-snug text-muted-foreground">
                  0% keeps a sharp corner; 100% is a full tangent curve. Other segments are untouched.
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-foreground">Mirror handles</div>
                  <div className="text-[10px] text-muted-foreground">Off: each handle moves independently</div>
                </div>
                <Switch
                  checked={isMirrored}
                  onCheckedChange={onSetNodeMirrored}
                  disabled={!selectedAnchor}
                  aria-label="Mirror opposite Bezier handles on selected point"
                />
              </div>
            </div>

            {styleSlot}

            {onFinish && (
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  onClick={onFinish}
                  className="flex h-9 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors hover:bg-primary/20"
                  style={{ borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.1)', color: '#00F5FF' }}
                  data-testid="vector-finish"
                >
                  <Check size={14} className="shrink-0" /> Finish editing
                </button>
              </div>
            )}
          </div>
        </div>
      </DockableTray>
    );
  }

  /* ─── Mobile: floating capsule + expandable studio above the toolbar (unchanged) ─── */
  return (
    <DockableTray floatingClassName={FLOATING} data-testid="vector-node-toolbar">
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ${
          expanded ? 'mb-2 max-h-[min(72vh,650px)] overflow-y-auto opacity-100' : 'pointer-events-none max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
        aria-hidden={!expanded}
      >
        <div className="space-y-4 px-4 pb-4 pt-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crosshair size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Vector Node Studio</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">{pathActions(`${DOCK_BTN} ${DOCK_BTN_IDLE}`)}</div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Point X</Label>
                  <span className="font-mono text-[11px] text-primary">{selectedAnchor ? formatCoord(selectedAnchor.localX) : '—'}</span>
                </div>
                <Slider
                  min={xRange.min}
                  max={xRange.max}
                  step={0.1}
                  value={[selectedAnchor?.localX ?? 0]}
                  onValueChange={([x]) => selectedAnchor && onSetNodePosition(x, selectedAnchor.localY)}
                  disabled={!selectedAnchor}
                  aria-label="Selected point X coordinate"
                  className="w-full"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Point Y</Label>
                  <span className="font-mono text-[11px] text-primary">{selectedAnchor ? formatCoord(selectedAnchor.localY) : '—'}</span>
                </div>
                <Slider
                  min={yRange.min}
                  max={yRange.max}
                  step={0.1}
                  value={[selectedAnchor?.localY ?? 0]}
                  onValueChange={([y]) => selectedAnchor && onSetNodePosition(selectedAnchor.localX, y)}
                  disabled={!selectedAnchor}
                  aria-label="Selected point Y coordinate"
                  className="w-full"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Smooth</Label>
                  <span className="font-mono text-[11px] text-primary">{smoothReady ? `${Math.round(smoothValue)}%` : smoothHint}</span>
                </div>
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  value={[smoothValue]}
                  onValueChange={handleSmoothChange}
                  onValueCommit={handleSmoothCommit}
                  disabled={!smoothReady}
                  aria-label="Selected point smoothness"
                  className="w-full"
                />
                <p className="text-[9px] text-muted-foreground">0% keeps a sharp corner; 100% is a full tangent curve. Other segments are untouched.</p>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                <div className="min-w-0 pr-2">
                  <div className="text-[11px] font-medium text-foreground">Mirror handles</div>
                  <div className="text-[10px] text-muted-foreground">Off: each handle moves independently</div>
                </div>
                <Switch
                  checked={isMirrored}
                  onCheckedChange={onSetNodeMirrored}
                  disabled={!selectedAnchor}
                  aria-label="Mirror opposite Bezier handles on selected point"
                />
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] text-muted-foreground">Selected point curve type</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onSetCurveType('corner')}
                    disabled={curveTypeDisabledCorner}
                    aria-pressed={!isCurve}
                    className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      !isCurve
                        ? 'border-primary/40 bg-primary/10 text-primary'
                        : 'border-white/10 bg-white/[0.035] text-slate-300 hover:bg-primary/10 hover:text-primary'
                    }`}
                  >
                    <Square size={13} /> Corner
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetCurveType('curve')}
                    disabled={curveTypeDisabledCurve}
                    aria-pressed={isCurve}
                    className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isCurve
                        ? 'border-primary/40 bg-primary/10 text-primary'
                        : 'border-white/10 bg-white/[0.035] text-slate-300 hover:bg-primary/10 hover:text-primary'
                    }`}
                  >
                    <Spline size={13} /> Curve
                  </button>
                </div>
                <p className="text-[9px] text-muted-foreground">Straight segments stay straight until you choose Curve.</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        className="flex w-full min-w-0 items-center gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{
          background: '#11141A',
          borderColor: 'rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-8 w-12 max-w-[48px] shrink-0 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-primary transition-colors hover:bg-primary/10"
              aria-label={`Vector parameter: ${PARAMETER_LABELS[activeParameter]}`}
              title="Vector parameter"
              data-testid="button-vector-parameter"
            >
              <ActiveParamIcon size={14} />
              <ChevronDown size={11} className="shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-48 border-cyan-400/20 bg-[#11141A] text-foreground">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Vector parameter</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={activeParameter} onValueChange={(value) => setActiveParameter(value as VectorParameter)}>
              {(Object.keys(PARAMETER_LABELS) as VectorParameter[]).map((parameter) => {
                const Icon = parameterIcons[parameter];
                return (
                  <DropdownMenuRadioItem key={parameter} value={parameter} className="gap-2 text-xs data-[state=checked]:text-primary">
                    <Icon size={14} className="text-primary" />
                    {PARAMETER_LABELS[parameter]}
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-2" data-testid="vector-parameter-controls">
          {activeParameter === 'point' && (
            <div className="flex h-8 min-w-0 w-full max-w-[260px] items-center gap-1 rounded-lg border border-primary/20 bg-primary/[0.06] px-0.5">
              <button
                type="button"
                onClick={() => selectAnchor((selectedAnchorIdx ?? 0) - 1)}
                disabled={totalAnchors === 0}
                aria-label="Previous vector point"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 disabled:opacity-35"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="min-w-0 flex-1 truncate text-center font-mono text-[10px] font-semibold text-primary">
                {totalAnchors === 0 ? 'No nodes' : `Point ${currentAnchorDisplay} / ${totalAnchors}`}
              </span>
              <button
                type="button"
                onClick={() => selectAnchor((selectedAnchorIdx ?? -1) + 1)}
                disabled={totalAnchors === 0}
                aria-label="Next vector point"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 disabled:opacity-35"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}

          {activeParameter === 'nudge' && (
            <div className="flex min-w-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/[0.03] p-0.5" role="group" aria-label={`Nudge selected vector point by ${nudgeStep} pixels`}>
              {nudgeActions.map(({ label, dx, dy, Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => nudge(dx, dy)}
                  disabled={!selectedAnchor}
                  aria-label={label}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10 disabled:opacity-35"
                >
                  <Icon size={14} />
                </button>
              ))}
              {stepPicker}
            </div>
          )}

          {activeParameter === 'path' && pathActions('flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1.5 text-[10px] font-medium text-slate-200 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary disabled:opacity-35')}

          {activeParameter === 'addDelete' && (
            <>
              <button
                type="button"
                onClick={onAddNode}
                disabled={totalAnchors === 0}
                className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] font-medium text-slate-200 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary disabled:opacity-35"
                aria-label="Add node"
              >
                <Plus size={14} /> Node
              </button>
              <button
                type="button"
                onClick={onDeleteNode}
                disabled={!selectedAnchor}
                className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] font-medium text-slate-200 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary disabled:opacity-35"
                aria-label="Delete selected node"
              >
                <Minus size={14} /> Node
              </button>
            </>
          )}

          {activeParameter === 'smooth' && (
            <div
              className={`flex h-8 min-w-0 w-full flex-1 items-center gap-2 rounded-full border px-3 ${
                smoothReady ? 'border-primary/30 bg-primary/[0.07]' : 'border-white/10 bg-white/[0.035]'
              }`}
              data-testid="vector-smooth-capsule"
            >
              <Waves size={13} className={smoothReady ? 'shrink-0 text-primary' : 'shrink-0 text-slate-500'} />
              {smoothReady ? (
                <>
                  <Slider
                    min={0}
                    max={100}
                    step={1}
                    value={[smoothValue]}
                    onValueChange={handleSmoothChange}
                    onValueCommit={handleSmoothCommit}
                    aria-label="Smoothness of selected point"
                    className="min-w-0 flex-1"
                  />
                  <span className="min-w-[34px] shrink-0 text-right font-mono text-[10px] font-semibold text-primary" aria-live="polite">
                    {Math.round(smoothValue)}%
                  </span>
                </>
              ) : (
                <>
                  <Slider min={0} max={100} value={[0]} disabled aria-label="Smoothness of selected point" className="min-w-0 flex-1" />
                  <span className="min-w-0 truncate text-[10px] text-muted-foreground">{smoothHint}</span>
                </>
              )}
            </div>
          )}

          {activeParameter === 'pen' && (
            <button
              type="button"
              onClick={onReactivatePen}
              className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] font-medium text-slate-200 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary"
            >
              <PenTool size={14} /> Draw with Pen
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10"
          data-dock-toggle="true"
          aria-label={expanded ? 'Collapse vector node controls' : 'Expand vector node controls'}
          aria-expanded={expanded}
          data-testid="button-toggle-vector-drawer"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}
