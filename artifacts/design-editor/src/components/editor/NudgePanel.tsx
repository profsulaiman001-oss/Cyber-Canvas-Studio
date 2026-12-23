import { useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Minus,
  Move,
  Plus,
} from 'lucide-react';
import { useEditor } from '@/store/editorStore';
import type { AlignType } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import DockableTray, { MINI_TRAY_FLOATING } from '@/components/layout/DockableTray';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface NudgePanelProps {
  onNudge: (direction: 'up' | 'down' | 'left' | 'right', amount: number) => void;
  onAlign?: (type: AlignType) => void;
  onDistribute?: (axis: 'horizontal' | 'vertical') => void;
}

const STEPS = [1, 2, 5, 10, 20] as const;

const iconButtonClass =
  'flex h-7 w-7 items-center justify-center rounded-md text-cyan-300 transition-colors hover:bg-cyan-400/10 hover:text-cyan-100 active:scale-95';

const alignmentButtonClass =
  'flex min-w-[72px] items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.035] px-2 py-2 text-[10px] text-slate-300 transition-colors hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-100 active:scale-[0.98]';

export default function NudgePanel({ onNudge, onAlign, onDistribute }: NudgePanelProps) {
  const { state } = useEditor();
  const isOpen = state.activePanel === 'nudge';
  const [stepIdx, setStepIdx] = useState(1);
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  const nudgeStep = STEPS[stepIdx];

  if (!isOpen) return null;

  const alignCenter = () => {
    onAlign?.('centerH');
    onAlign?.('centerV');
  };

  const alignActions = [
    { label: 'Top', icon: AlignStartHorizontal, run: () => onAlign?.('top'), disabled: !onAlign },
    { label: 'Center', icon: AlignCenterHorizontal, run: alignCenter, disabled: !onAlign },
    { label: 'Bottom', icon: AlignEndHorizontal, run: () => onAlign?.('bottom'), disabled: !onAlign },
    { label: 'Left', icon: AlignStartVertical, run: () => onAlign?.('left'), disabled: !onAlign },
    { label: 'Right', icon: AlignEndVertical, run: () => onAlign?.('right'), disabled: !onAlign },
    { label: 'Distribute H', icon: AlignHorizontalSpaceBetween, run: () => onDistribute?.('horizontal'), disabled: !onDistribute },
    { label: 'Distribute V', icon: AlignVerticalSpaceBetween, run: () => onDistribute?.('vertical'), disabled: !onDistribute },
  ];

  // Mobile: the same single-row bar as Eraser / Brush / Radius.
  if (!docked) {
    const stepButton = 'flex h-full w-7 items-center justify-center text-slate-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35';
    return (
      <DockableTray floatingClassName={MINI_TRAY_FLOATING} data-testid="nudge-panel">
        {expanded && (
          <div
            className="mb-2 max-h-[min(44vh,420px)] space-y-3 overflow-y-auto rounded-2xl px-4 pb-4 pt-3"
            style={{ background: '#11141A', border: '1px solid rgba(0,245,255,0.25)', boxShadow: '0 -8px 30px rgba(0,0,0,0.45)' }}
          >
            <div className="flex items-center gap-2">
              <Move size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Precision align</span>
            </div>
            <p className="text-[11px] text-muted-foreground">Selected objects or canvas bounds</p>
            <div className="flex flex-wrap gap-2">
              {alignActions.map(({ label, icon: Icon, run, disabled }) => (
                <button key={label} type="button" className={alignmentButtonClass} onClick={run} disabled={disabled}>
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div
          className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
          data-testid="nudge-mini-bar"
        >
          <div className="flex h-8 min-w-0 flex-1 overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]" role="group" aria-label="Nudge directions">
            {([
              ['left', ArrowLeft], ['up', ArrowUp], ['down', ArrowDown], ['right', ArrowRight],
            ] as const).map(([direction, Icon]) => (
              <button
                key={direction}
                type="button"
                className="flex h-full min-w-0 flex-1 items-center justify-center text-primary hover:bg-primary/10 active:bg-primary/20"
                onClick={() => onNudge(direction, nudgeStep)}
                aria-label={`Nudge ${direction}`}
              >
                <Icon size={15} />
              </button>
            ))}
          </div>

          <div className="flex h-8 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
            <button type="button" className={stepButton} onClick={() => setStepIdx((idx) => Math.max(0, idx - 1))} disabled={stepIdx === 0} aria-label="Decrease nudge step">
              <Minus size={13} />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-full w-[52px] items-center justify-center gap-0.5 font-mono text-[11px] font-semibold text-primary hover:bg-primary/10"
                  aria-label={`Nudge step size: ${nudgeStep}px`}
                  data-testid="nudge-step-select"
                >
                  {nudgeStep}px
                  <ChevronDown size={11} className="shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" sideOffset={8} className="z-[10000] w-32 border-cyan-400/20 bg-[#11141A] text-foreground">
                <DropdownMenuLabel className="text-[11px] text-cyan-300">Step size</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={String(stepIdx)} onValueChange={(value) => setStepIdx(Number(value))}>
                  {STEPS.map((step, idx) => (
                    <DropdownMenuRadioItem key={step} value={String(idx)} className="text-xs data-[state=checked]:text-primary">
                      {step}px
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className={stepButton} onClick={() => setStepIdx((idx) => Math.min(STEPS.length - 1, idx + 1))} disabled={stepIdx === STEPS.length - 1} aria-label="Increase nudge step">
              <Plus size={13} />
            </button>
          </div>

          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse precision alignment options' : 'Expand precision alignment options'}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </DockableTray>
    );
  }

  // Desktop dock: unchanged inspector layout.
  return (
    <div className="absolute bottom-full left-0 right-0 z-50 dock-reset">
    <div className="pointer-events-none flex justify-center px-3 pb-2" data-testid="nudge-panel">
      <div
        className="pointer-events-auto w-fit max-w-[min(760px,calc(100vw-24px))] overflow-hidden rounded-2xl border"
        style={{
          background: 'rgba(17,20,26,0.97)',
          borderColor: 'rgba(0,245,255,0.24)',
          boxShadow: '0 -8px 30px rgba(0,0,0,0.5), 0 0 18px rgba(0,245,255,0.05)',
          backdropFilter: 'blur(16px)',
        }}
      >
        <div className="flex min-h-12 items-center gap-2 px-2.5 py-2 sm:gap-2.5 sm:px-3">
          <div
            className="flex shrink-0 items-center gap-0.5 rounded-xl border p-1"
            style={{ background: 'rgba(255,255,255,0.035)', borderColor: 'rgba(255,255,255,0.1)' }}
            aria-label="Nudge directions"
          >
            <button className={iconButtonClass} onClick={() => onNudge('left', nudgeStep)} aria-label="Nudge left">
              <ArrowLeft size={15} />
            </button>
            <div className="flex flex-col gap-0.5">
              <button className={iconButtonClass} onClick={() => onNudge('up', nudgeStep)} aria-label="Nudge up">
                <ArrowUp size={14} />
              </button>
              <button className={iconButtonClass} onClick={() => onNudge('down', nudgeStep)} aria-label="Nudge down">
                <ArrowDown size={14} />
              </button>
            </div>
            <button className={iconButtonClass} onClick={() => onNudge('right', nudgeStep)} aria-label="Nudge right">
              <ArrowRight size={15} />
            </button>
          </div>

          <div className="h-7 w-px shrink-0 bg-white/10" />

          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.035] p-1">
            <button
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              onClick={() => setStepIdx((idx) => Math.max(0, idx - 1))}
              disabled={stepIdx === 0}
              aria-label="Decrease nudge step"
            >
              <Minus size={13} />
            </button>
            <span className="min-w-9 text-center font-mono text-[11px] font-semibold text-cyan-300">{nudgeStep}px</span>
            <button
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              onClick={() => setStepIdx((idx) => Math.min(STEPS.length - 1, idx + 1))}
              disabled={stepIdx === STEPS.length - 1}
              aria-label="Increase nudge step"
            >
              <Plus size={13} />
            </button>
          </div>

          <div className="h-7 w-px shrink-0 bg-white/10" />
          <div className="flex min-w-[30px] items-center gap-1.5 sm:min-w-[76px]">
            <Move size={13} className="shrink-0 text-cyan-300" />
            <span className="hidden text-[10px] text-slate-400 sm:inline">Nudge:</span>
            <span className="font-mono text-[11px] font-semibold text-cyan-300">{nudgeStep}px</span>
          </div>

          <button
            className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-cyan-400/10 hover:text-cyan-200"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            data-dock-toggle="true"
          aria-label={expanded ? 'Collapse precision alignment options' : 'Expand precision alignment options'}
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {expanded && (
          <div
            className="border-t px-2.5 pb-2.5 pt-2.5 sm:px-3"
            style={{ borderColor: 'rgba(255,255,255,0.08)' }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">Precision align</span>
              <span className="text-[10px] text-slate-500">Selected objects or canvas bounds</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button className={alignmentButtonClass} onClick={() => onAlign?.('top')} disabled={!onAlign}>
                <AlignStartHorizontal size={13} /> Top
              </button>
              <button className={alignmentButtonClass} onClick={alignCenter} disabled={!onAlign}>
                <AlignCenterHorizontal size={13} /> Center
              </button>
              <button className={alignmentButtonClass} onClick={() => onAlign?.('bottom')} disabled={!onAlign}>
                <AlignEndHorizontal size={13} /> Bottom
              </button>
              <button className={alignmentButtonClass} onClick={() => onAlign?.('left')} disabled={!onAlign}>
                <AlignStartVertical size={13} /> Left
              </button>
              <button className={alignmentButtonClass} onClick={() => onAlign?.('right')} disabled={!onAlign}>
                <AlignEndVertical size={13} /> Right
              </button>
              <button className={alignmentButtonClass} onClick={() => onDistribute?.('horizontal')} disabled={!onDistribute}>
                <AlignHorizontalSpaceBetween size={13} /> Distribute H
              </button>
              <button className={alignmentButtonClass} onClick={() => onDistribute?.('vertical')} disabled={!onDistribute}>
                <AlignVerticalSpaceBetween size={13} /> Distribute V
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
