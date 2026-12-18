import { useCallback, useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import type { FabricObject } from 'fabric';
import {
  ChevronDown,
  ChevronUp,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  Maximize2,
  RotateCcw,
  RotateCw,
  Unlock,
} from 'lucide-react';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import { UNIT_STEP, formatLength, pxToUnit, unitToPx, type CanvasUnit } from '@/lib/units';

interface TransformPanelProps {
  controller: CanvasController;
}

type TransformProperty = 'scale' | 'rotation';

const MIN_SCALE_PERCENT = 10;
const MAX_TRANSFORM_DIMENSION = 3000;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number) {
  const normalized = value % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

function readDimension(obj: FabricObject, axis: 'width' | 'height') {
  const value = axis === 'width' ? obj.getScaledWidth() : obj.getScaledHeight();
  return Math.max(1, Math.round(value));
}

function readScalePercent(obj: FabricObject) {
  const scaleX = Math.abs(obj.scaleX ?? 1);
  const scaleY = Math.abs(obj.scaleY ?? 1);
  return Math.max(MIN_SCALE_PERCENT, Math.round(((scaleX + scaleY) / 2) * 100));
}

function readScaleMax(obj: FabricObject) {
  const currentScale = readScalePercent(obj);
  const currentLargestDimension = Math.max(obj.getScaledWidth(), obj.getScaledHeight(), 1);
  const dimensionLimitedMax = Math.floor(
    (currentScale * MAX_TRANSFORM_DIMENSION) / currentLargestDimension,
  );
  return Math.max(MIN_SCALE_PERCENT, dimensionLimitedMax);
}

function formatCoordinate(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function readAngle(obj: FabricObject) {
  return Math.round(normalizeAngle(obj.angle ?? 0));
}

function NumericInput({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
  onFocus,
  onBlur,
}: {
  label: string;
  value: string;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: (value: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="flex items-center rounded-xl border border-white/10 bg-white/[0.04] px-2.5 transition-colors focus-within:border-primary/60 focus-within:bg-primary/[0.06]">
        <input
          type={max !== undefined ? 'number' : 'text'}
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) => {
            event.currentTarget.select();
            onFocus();
          }}
          onBlur={(event) => onBlur(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm font-mono tabular-nums text-foreground outline-none"
          aria-label={`${label} (${unit})`}
        />
        <span className="text-[10px] font-semibold text-primary">{unit}</span>
      </span>
    </label>
  );
}

export default function TransformPanel({ controller }: TransformPanelProps) {
  const { state } = useEditor();
  const obj = controller.selectedObject;
  const isOpen = state.activePanel === 'transform';
  // Layer geometry stays in px; only the inspector's W / H / X / Y are shown in the document unit.
  const unit: CanvasUnit = state.canvasUnit;
  const dpi = state.canvasDpi;
  const fmtDim = useCallback((px: number) => (unit === 'px'
    ? String(Math.max(1, Math.round(px)))
    : formatLength(px, unit, dpi)), [unit, dpi]);
  const fmtPos = useCallback((px: number) => (unit === 'px'
    ? formatCoordinate(px)
    : formatLength(px, unit, dpi)), [unit, dpi]);
  const [activeProperty, setActiveProperty] = useState<TransformProperty>('scale');
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [expandedLocal, setExpanded] = useState(false);
  // Docked panels are permanent inspectors: the studio drawer is always open
  // and the collapse chevron is hidden (see `data-dock-toggle` in index.css).
  const { docked } = useDock();
  const expanded = expandedLocal || docked;
  const [aspectLocked, setAspectLocked] = useState(true);
  const [widthInput, setWidthInput] = useState('');
  const [heightInput, setHeightInput] = useState('');
  const [xInput, setXInput] = useState('');
  const [yInput, setYInput] = useState('');
  const [rotationInput, setRotationInput] = useState('');
  const [scalePercent, setScalePercent] = useState(100);
  const [rotation, setRotation] = useState(0);

  const syncFromObject = useCallback(() => {
    if (!obj) {
      setWidthInput('');
      setHeightInput('');
      setXInput('');
      setYInput('');
      setRotationInput('');
      setScalePercent(100);
      setRotation(0);
      return;
    }
    setWidthInput(fmtDim(unit === 'px' ? readDimension(obj, 'width') : obj.getScaledWidth()));
    setHeightInput(fmtDim(unit === 'px' ? readDimension(obj, 'height') : obj.getScaledHeight()));
    setXInput(fmtPos(obj.left ?? 0));
    setYInput(fmtPos(obj.top ?? 0));
    setRotationInput(String(readAngle(obj)));
    setScalePercent(Math.min(readScalePercent(obj), readScaleMax(obj)));
    setRotation(readAngle(obj));
  }, [obj, unit, fmtDim, fmtPos]);

  useEffect(() => {
    syncFromObject();
    setSelectorOpen(false);
    setExpanded(false);
  }, [syncFromObject]);

  useEffect(() => {
    syncFromObject();
  }, [syncFromObject, controller.dragInfo?.w, controller.dragInfo?.h, controller.dragInfo?.angle]);

  const showHud = useCallback(() => {
    if (obj) controller.showTransformHud(obj);
  }, [controller, obj]);

  const hideHud = useCallback(() => {
    controller.hideTransformHud();
  }, [controller]);

  const applyObjectTransform = useCallback((changes: Partial<{
    scaleX: number;
    scaleY: number;
    left: number;
    top: number;
    skewX: number;
    skewY: number;
    angle: number;
    flipX: boolean;
    flipY: boolean;
  }>, keepHud = true) => {
    if (!obj) return;
    obj.set(changes);
    obj.setCoords();
    controller.getCanvas()?.requestRenderAll();
    controller.commitChange();
    syncFromObject();
    if (keepHud) controller.showTransformHud(obj);
  }, [controller, obj, syncFromObject]);

  const applyScale = (value: number) => {
    if (!obj) return;
    const scaleMax = readScaleMax(obj);
    const next = clamp(Math.round(value), MIN_SCALE_PERCENT, scaleMax);
    const currentScalePercent = Math.max(MIN_SCALE_PERCENT, readScalePercent(obj));
    const requestedFactor = next / currentScalePercent;
    const currentLargestDimension = Math.max(obj.getScaledWidth(), obj.getScaledHeight(), 0.001);
    const dimensionLimitedFactor = MAX_TRANSFORM_DIMENSION / currentLargestDimension;
    const relativeFactor = Math.min(requestedFactor, dimensionLimitedFactor);
    const currentScaleX = obj.scaleX ?? 1;
    const currentScaleY = obj.scaleY ?? 1;
    setScalePercent(next);
    // Scale relative to the object's current transform rather than replacing
    // both axes with one uniform base value. This preserves manual stretching
    // such as a square changed into a rectangle or a circle changed into an
    // ellipse.
    applyObjectTransform({
      scaleX: currentScaleX * relativeFactor,
      scaleY: currentScaleY * relativeFactor,
    });
  };

  const applyRotation = (value: number) => {
    const next = clamp(Number.isFinite(value) ? value : 0, 0, 360);
    setRotation(next);
    setRotationInput(String(Math.round(next)));
    applyObjectTransform({ angle: next });
  };

  const applyDimension = (axis: 'width' | 'height', rawValue: string) => {
    if (!obj) return;
    if (axis === 'width') setWidthInput(rawValue);
    else setHeightInput(rawValue);
    if (!rawValue.trim()) return;

    const typed = Number(rawValue);
    if (!Number.isFinite(typed) || typed <= 0) return;
    const parsed = unitToPx(typed, unit, dpi); // the layer always works in px

    const currentWidth = Math.max(0.001, obj.getScaledWidth());
    const currentHeight = Math.max(0.001, obj.getScaledHeight());
    const maxInput = axis === 'width'
      ? Math.min(MAX_TRANSFORM_DIMENSION, aspectLocked ? (MAX_TRANSFORM_DIMENSION * currentWidth) / currentHeight : MAX_TRANSFORM_DIMENSION)
      : Math.min(MAX_TRANSFORM_DIMENSION, aspectLocked ? (MAX_TRANSFORM_DIMENSION * currentHeight) / currentWidth : MAX_TRANSFORM_DIMENSION);
    const requestedDimension = clamp(parsed, 1, maxInput);
    const nextWidth = axis === 'width'
      ? requestedDimension
      : (aspectLocked ? requestedDimension * (currentWidth / currentHeight) : Math.min(currentWidth, MAX_TRANSFORM_DIMENSION));
    const nextHeight = axis === 'height'
      ? requestedDimension
      : (aspectLocked ? requestedDimension * (currentHeight / currentWidth) : Math.min(currentHeight, MAX_TRANSFORM_DIMENSION));
    const baseWidth = Math.max(0.001, Math.abs(obj.width || 1));
    const baseHeight = Math.max(0.001, Math.abs(obj.height || 1));

    const scaleMax = readScaleMax(obj);
    setScalePercent(clamp(Math.round(((nextWidth / baseWidth + nextHeight / baseHeight) / 2) * 100), MIN_SCALE_PERCENT, scaleMax));
    applyObjectTransform({
      scaleX: nextWidth / baseWidth,
      scaleY: nextHeight / baseHeight,
    });
    // Preserve draft text while the controller synchronizes the canvas state.
    const boundedDraft = parsed > maxInput ? fmtDim(axis === 'width' ? nextWidth : nextHeight) : rawValue;
    if (axis === 'width') setWidthInput(boundedDraft);
    else setHeightInput(boundedDraft);
    if (aspectLocked || nextWidth !== currentWidth || nextHeight !== currentHeight) {
      if (axis === 'width') setHeightInput(fmtDim(nextHeight));
      else setWidthInput(fmtDim(nextWidth));
    }
  };

  const commitDimension = (axis: 'width' | 'height', rawValue: string) => {
    const typed = Number(rawValue);
    const px = Number.isFinite(typed) ? unitToPx(typed, unit, dpi) : 1;
    // px stays whole-pixel; physical units keep their fractional px so 5 cm stays 5 cm.
    const clampedPx = clamp(unit === 'px' ? Math.round(px) : px, 1, MAX_TRANSFORM_DIMENSION);
    applyDimension(axis, fmtDim(clampedPx));
  };

  const applyPosition = (axis: 'x' | 'y', rawValue: string) => {
    if (!obj) return;
    if (axis === 'x') setXInput(rawValue);
    else setYInput(rawValue);
    if (!rawValue.trim()) return;

    const typed = Number(rawValue);
    if (!Number.isFinite(typed)) return;
    const parsed = unitToPx(typed, unit, dpi);
    applyObjectTransform(axis === 'x' ? { left: parsed } : { top: parsed });
    if (axis === 'x') setXInput(rawValue);
    else setYInput(rawValue);
  };

  const commitPosition = (axis: 'x' | 'y', rawValue: string) => {
    const parsed = Number(rawValue);
    if (!rawValue.trim() || !Number.isFinite(parsed)) {
      if (axis === 'x') setXInput(fmtPos(obj?.left ?? 0));
      else setYInput(fmtPos(obj?.top ?? 0));
      return;
    }
    applyPosition(axis, fmtPos(unitToPx(parsed, unit, dpi)));
  };

  const applyRotationInput = (rawValue: string) => {
    setRotationInput(rawValue);
    if (!rawValue.trim()) return;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    applyRotation(parsed);
    setRotationInput(rawValue);
  };

  const commitRotation = (rawValue: string) => {
    if (!obj) return;
    const parsed = Number(rawValue);
    applyRotation(rawValue.trim() && Number.isFinite(parsed) ? parsed : readAngle(obj));
  };

  const resetTransform = () => {
    applyObjectTransform({
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      skewY: 0,
      angle: 0,
      flipX: false,
      flipY: false,
    });
    setScalePercent(100);
    setRotation(0);
    setRotationInput('0');
  };

  const runPreset = (action: () => void) => {
    showHud();
    action();
    window.setTimeout(hideHud, 450);
  };

  if (!isOpen || !obj) return null;

  const isScale = activeProperty === 'scale';
  const activeLabel = isScale ? 'Size' : 'Rotation';
  const scaleMax = readScaleMax(obj);

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2"
      data-testid="transform-panel"
    >
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ease-in-out ${
          expanded ? 'mb-2 max-h-[620px] opacity-100' : 'pointer-events-none max-h-0 opacity-0'
        }`}
        style={{
          background: '#11141A',
          border: expanded ? '1px solid rgba(0,245,255,0.25)' : '1px solid transparent',
          boxShadow: expanded ? '0 -8px 30px rgba(0,0,0,0.45)' : 'none',
        }}
      >
        <div className="space-y-3 px-4 pb-4 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Maximize2 size={14} className="text-primary" />
              <span className="text-xs font-semibold text-primary">Transform</span>
            </div>
            <button
              type="button"
              onClick={resetTransform}
              onPointerDown={showHud}
              onPointerUp={hideHud}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-primary transition-colors hover:bg-primary/10"
              data-testid="button-reset-transform"
            >
              <RotateCcw size={11} />
              Reset Transform
            </button>
          </div>

          <div className="flex items-end gap-2">
            <NumericInput
              label="Width"
              value={widthInput}
              unit={unit}
              min={pxToUnit(1, unit, dpi)}
              max={pxToUnit(MAX_TRANSFORM_DIMENSION, unit, dpi)}
              step={UNIT_STEP[unit]}
              onChange={(value) => applyDimension('width', value)}
              onFocus={showHud}
              onBlur={(value) => {
                commitDimension('width', value);
                hideHud();
              }}
            />
            <button
              type="button"
              onClick={() => setAspectLocked((locked) => !locked)}
              className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-primary/10"
              style={{
                color: aspectLocked ? '#00F5FF' : 'rgba(255,255,255,0.5)',
                borderColor: aspectLocked ? 'rgba(0,245,255,0.5)' : 'rgba(255,255,255,0.12)',
                background: aspectLocked ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.04)',
              }}
              aria-label={aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
              aria-pressed={aspectLocked}
              data-testid="button-toggle-aspect-lock"
            >
              {aspectLocked ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <NumericInput
              label="Height"
              value={heightInput}
              unit={unit}
              min={pxToUnit(1, unit, dpi)}
              max={pxToUnit(MAX_TRANSFORM_DIMENSION, unit, dpi)}
              step={UNIT_STEP[unit]}
              onChange={(value) => applyDimension('height', value)}
              onFocus={showHud}
              onBlur={(value) => {
                commitDimension('height', value);
                hideHud();
              }}
            />
          </div>

          <div className="flex items-end gap-2">
            <NumericInput
              label="X Position"
              value={xInput}
              unit={unit}
              onChange={(value) => applyPosition('x', value)}
              onFocus={showHud}
              onBlur={(value) => {
                commitPosition('x', value);
                hideHud();
              }}
            />
            <NumericInput
              label="Y Position"
              value={yInput}
              unit={unit}
              onChange={(value) => applyPosition('y', value)}
              onFocus={showHud}
              onBlur={(value) => {
                commitPosition('y', value);
                hideHud();
              }}
            />
          </div>

          <div className="space-y-2">
            <NumericInput
              label="Rotation"
              value={rotationInput}
              unit="deg"
              onChange={applyRotationInput}
              onFocus={showHud}
              onBlur={(value) => {
                commitRotation(value);
                hideHud();
              }}
            />
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => runPreset(() => applyRotation(rotation - 90))}
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                title="Rotate 90° counter-clockwise"
              >
                <RotateCcw size={12} />
                90° CCW
              </button>
              <button
                type="button"
                onClick={() => runPreset(() => applyRotation(rotation + 90))}
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                title="Rotate 90° clockwise"
              >
                <RotateCw size={12} />
                90° CW
              </button>
              <button
                type="button"
                onClick={() => runPreset(() => applyObjectTransform({ flipX: !obj.flipX }))}
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                title="Flip horizontal"
              >
                <FlipHorizontal2 size={14} />
                Flip H
              </button>
              <button
                type="button"
                onClick={() => runPreset(() => applyObjectTransform({ flipY: !obj.flipY }))}
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                title="Flip vertical"
              >
                <FlipVertical2 size={14} />
                Flip V
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <span className="text-[10px] text-muted-foreground">
              {aspectLocked ? 'Width and height stay proportional' : 'Width and height edit independently'}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground">Lock ratio</span>
              <Switch checked={aspectLocked} onCheckedChange={setAspectLocked} aria-label="Lock aspect ratio" />
            </div>
          </div>
        </div>
      </div>

      <div
        className="flex items-center gap-1 rounded-2xl px-2 py-2.5"
        style={{
          background: '#11141A',
          border: '1px solid rgba(0,245,255,0.3)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)',
        }}
        data-testid="transform-mini-bar"
      >
        <div className="relative min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => setSelectorOpen((open) => !open)}
            className="flex max-w-[116px] items-center gap-1 rounded-xl px-1.5 py-1.5 text-left text-xs font-semibold transition-colors hover:bg-white/10"
            style={{ color: '#00F5FF', background: selectorOpen ? 'rgba(0,245,255,0.14)' : 'rgba(255,255,255,0.05)' }}
            aria-expanded={selectorOpen}
            aria-haspopup="listbox"
            aria-controls="transform-property-selector"
            data-testid="button-toggle-transform-selector"
          >
            <Maximize2 size={13} />
            <span className="truncate">{activeLabel}</span>
            <ChevronDown size={13} className={`shrink-0 transition-transform ${selectorOpen ? 'rotate-180' : ''}`} />
          </button>
          {selectorOpen && (
            <div
              id="transform-property-selector"
              role="listbox"
              className="absolute bottom-full left-0 z-10 mb-2 w-36 rounded-xl border border-white/10 p-1.5 shadow-2xl"
              style={{ background: '#11141A' }}
            >
              {([
                ['scale', 'Size'],
                ['rotation', 'Rotation'],
              ] as [TransformProperty, string][]).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={activeProperty === value}
                  onClick={() => {
                    setActiveProperty(value);
                    setSelectorOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-white/10"
                  style={{
                    color: activeProperty === value ? '#00F5FF' : 'rgba(255,255,255,0.7)',
                    background: activeProperty === value ? 'rgba(0,245,255,0.1)' : 'transparent',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 basis-0 items-center gap-1">
          <Slider
            min={isScale ? MIN_SCALE_PERCENT : 0}
            max={isScale ? scaleMax : 360}
            step={1}
            value={[isScale ? scalePercent : rotation]}
            onPointerDown={showHud}
            onPointerUp={hideHud}
            onPointerCancel={hideHud}
            onValueChange={([value]) => (isScale ? applyScale(value) : applyRotation(value))}
            className="min-w-0 flex-1 basis-0"
            aria-label={activeLabel}
          />
          <span className="min-w-[42px] shrink-0 px-0.5 text-right text-[10px] font-mono tabular-nums text-primary">
            {isScale ? `${readDimension(obj, 'width')}px` : `${Math.round(rotation)}°`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10"
          style={{ color: '#00F5FF', background: expanded ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.05)' }}
          data-dock-toggle="true"
          aria-label={expanded ? 'Collapse transform controls' : 'Expand transform controls'}
          data-testid="button-toggle-transform-expanded"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </DockableTray>
  );
}