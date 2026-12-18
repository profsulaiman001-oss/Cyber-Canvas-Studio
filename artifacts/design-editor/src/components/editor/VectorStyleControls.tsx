import { useEffect, useRef, useState } from 'react';
import type { FabricObject } from 'fabric';
import { ChevronRight, Image as ImageIcon, PaintBucket, PenLine } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { CanvasController, extractColorAlpha, withAlpha } from '@/hooks/useFabricCanvas';
import { colorToHex, readFillState, writeObjectProps, writeStrokeStyle } from '@/lib/objectStyle';
import { ColorRow, StudioSlider } from './PropertiesPanel';

type FillMode = 'solid' | 'linear' | 'radial';

interface VectorStyleControlsProps {
  controller: CanvasController;
  /** The path open in the Vector Node Editor. */
  target: FabricObject | null;
  /**
   * Opens the full Style & Fill / Stroke panel for advanced options while the
   * node-edit session stays alive. The caller records the return target.
   */
  onAdvanced: (panel: 'stroke' | 'properties') => void;
}

const SECTION_LABEL = 'block text-[10px] font-semibold uppercase tracking-wider text-cyan-300';
const ADVANCED_BTN =
  'flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-white/10 bg-white/[0.035] px-2.5 text-[10px] font-medium text-slate-300 transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary';

/**
 * Fill and Stroke controls embedded in the Vector Node Editor.
 *
 * Nothing here owns style logic: every change goes through the same handlers
 * Style & Fill and Stroke use (`applyGradientFill`, `applyFillOpacity`,
 * `fillShapeWithImage`, `writeObjectProps`, `writeStrokeStyle`), against the
 * path being edited, so the node-edit session is never interrupted.
 */
export default function VectorStyleControls({ controller, target, onAdvanced }: VectorStyleControlsProps) {
  const [fillMode, setFillMode] = useState<FillMode>('solid');
  const [solid, setSolid] = useState('#00F5FF');
  const [stop1, setStop1] = useState('#00F5FF');
  const [stop2, setStop2] = useState('#0066FF');
  const [fillOpacity, setFillOpacity] = useState(100);

  const [strokeOn, setStrokeOn] = useState(false);
  const [strokeColor, setStrokeColor] = useState('#000000');
  const [strokeOpacity, setStrokeOpacity] = useState(100);
  const [strokeWidth, setStrokeWidth] = useState(2);

  const fillImageRef = useRef<HTMLInputElement>(null);
  const fillSnapshotRef = useRef({ solid, stop1, stop2 });
  fillSnapshotRef.current = { solid, stop1, stop2 };
  // Dash pattern survives toggling the stroke off and on again (Stroke panel does the same).
  const lastDashRef = useRef<number[] | null>(null);

  const { getFillOpacity, historyVersion } = controller;

  // Re-read the path when it changes and after Undo / Redo or edits made in the advanced panels.
  useEffect(() => {
    if (!target) return;
    const fill = readFillState(target, fillSnapshotRef.current);
    setFillMode(fill.mode);
    setSolid(fill.solid);
    setStop1(fill.stop1);
    setStop2(fill.stop2);
    setFillOpacity(Math.round(getFillOpacity(target) * 100));

    const o = target as FabricObject & { strokeDashArray?: number[] | null };
    const width = typeof o.strokeWidth === 'number' ? o.strokeWidth : 0;
    const rawStroke = typeof o.stroke === 'string' && o.stroke ? o.stroke : '#000000';
    setStrokeOn(width > 0);
    setStrokeWidth(width > 0 ? width : 2);
    setStrokeColor(colorToHex(rawStroke));
    setStrokeOpacity(Math.round(extractColorAlpha(rawStroke) * 100));
    if (o.strokeDashArray?.length) lastDashRef.current = o.strokeDashArray;
  }, [target, historyVersion, getFillOpacity]);

  if (!target) return null;

  /* ─── Fill: same handlers as Style & Fill ─── */
  const alpha = fillOpacity / 100;
  const withFillAlpha = (color: string) => (alpha < 1 ? withAlpha(colorToHex(color), alpha) : color);
  const gradientStops = (a: string, b: string) => [
    { offset: 0, color: withFillAlpha(a) },
    { offset: 1, color: withFillAlpha(b) },
  ];

  const applySolid = (color: string) => {
    setSolid(color);
    writeObjectProps(controller, target, { fill: withFillAlpha(color) });
  };
  const applyGradient = (mode: 'linear' | 'radial', a: string, b: string) => {
    controller.applyGradientFill(target, mode, gradientStops(a, b));
  };
  const selectFillMode = (mode: FillMode) => {
    setFillMode(mode);
    if (mode === 'solid') applySolid(solid);
    else applyGradient(mode, stop1, stop2);
  };
  const changeFillOpacity = (value: number) => {
    setFillOpacity(value);
    controller.applyFillOpacity(target, value / 100);
  };

  /* ─── Stroke: same writer as the Stroke panel ─── */
  const writeStroke = (next: { on: boolean; color: string; width: number; opacity: number }) => {
    const o = target as FabricObject & {
      strokeDashArray?: number[] | null;
      strokeLineCap?: 'butt' | 'round' | 'square';
      strokeLineJoin?: 'miter' | 'round' | 'bevel';
    };
    if (o.strokeDashArray?.length) lastDashRef.current = o.strokeDashArray;
    writeStrokeStyle(controller, target, {
      stroke: next.on ? withAlpha(next.color, next.opacity / 100) : undefined,
      strokeWidth: next.on ? next.width : 0,
      strokeDashArray: next.on ? lastDashRef.current : null,
      strokeLineCap: o.strokeLineCap || 'round',
      strokeLineJoin: o.strokeLineJoin || 'round',
    });
  };
  const stroke = { on: strokeOn, color: strokeColor, width: strokeWidth, opacity: strokeOpacity };

  return (
    <div className="space-y-4" data-testid="vector-style-controls">
      {/* ── Fill ── */}
      <div className="space-y-3 border-t border-border pt-3" data-testid="vector-fill-controls">
        <span className={SECTION_LABEL}>Fill</span>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Fill type">
          {(['solid', 'linear', 'radial'] as const).map((mode) => {
            const active = fillMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => selectFillMode(mode)}
                aria-pressed={active}
                className={`h-8 min-w-0 truncate rounded-lg border px-2 text-[10px] font-medium capitalize transition-colors ${
                  active
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-white/10 bg-white/[0.035] text-slate-300 hover:border-primary/30 hover:bg-primary/10 hover:text-primary'
                }`}
                data-testid={`vector-fill-${mode}`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        {fillMode === 'solid' ? (
          <ColorRow label="Fill color" value={colorToHex(solid)} onChange={applySolid} testId="vector-color-fill" />
        ) : (
          <div className="space-y-1">
            <ColorRow
              label="Color 1"
              value={colorToHex(stop1)}
              onChange={(v) => { setStop1(v); applyGradient(fillMode, v, stop2); }}
              testId="vector-color-grad1"
            />
            <ColorRow
              label="Color 2"
              value={colorToHex(stop2)}
              onChange={(v) => { setStop2(v); applyGradient(fillMode, stop1, v); }}
              testId="vector-color-grad2"
            />
          </div>
        )}

        <StudioSlider
          label="Fill opacity"
          value={fillOpacity}
          min={0}
          max={100}
          unit="%"
          onChange={changeFillOpacity}
          testId="vector-fill-opacity"
        />

        <button
          type="button"
          onClick={() => fillImageRef.current?.click()}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
          data-testid="vector-fill-with-image"
        >
          <ImageIcon size={12} aria-hidden="true" />
          Fill with image
        </button>
        <input
          ref={fillImageRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void controller.fillShapeWithImage(target, file);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => onAdvanced('properties')}
          className={ADVANCED_BTN}
          data-testid="vector-open-fill"
          title="Open Style & Fill; you can return to the Vector Node Editor from there"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <PaintBucket size={13} className="shrink-0" />
            <span className="truncate">More fill options</span>
          </span>
          <ChevronRight size={13} className="shrink-0" />
        </button>
      </div>

      {/* ── Stroke ── */}
      <div className="space-y-3 border-t border-border pt-3" data-testid="vector-stroke-controls">
        <span className={SECTION_LABEL}>Stroke</span>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
          <Label className="text-[11px] text-foreground">Border stroke</Label>
          <Switch
            checked={strokeOn}
            onCheckedChange={(on) => {
              setStrokeOn(on);
              writeStroke({ ...stroke, on });
            }}
            aria-label="Toggle stroke"
          />
        </div>

        <div className={strokeOn ? 'space-y-3' : 'pointer-events-none space-y-3 opacity-45'} aria-disabled={!strokeOn}>
          <ColorRow
            label="Stroke color"
            value={strokeColor}
            onChange={(v) => {
              const hex = colorToHex(v);
              setStrokeColor(hex);
              writeStroke({ ...stroke, on: true, color: hex });
            }}
            testId="vector-color-stroke"
          />
          <StudioSlider
            label="Stroke width"
            value={strokeWidth}
            min={0}
            max={40}
            step={0.05}
            unit="px"
            onChange={(v) => {
              setStrokeWidth(v);
              writeStroke({ ...stroke, on: true, width: v });
            }}
            testId="vector-stroke-width"
          />
          <StudioSlider
            label="Stroke opacity"
            value={strokeOpacity}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => {
              setStrokeOpacity(v);
              writeStroke({ ...stroke, on: true, opacity: v });
            }}
            testId="vector-stroke-opacity"
          />
        </div>

        <button
          type="button"
          onClick={() => onAdvanced('stroke')}
          className={ADVANCED_BTN}
          data-testid="vector-open-stroke"
          title="Open Stroke; you can return to the Vector Node Editor from there"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <PenLine size={13} className="shrink-0" />
            <span className="truncate">More stroke options</span>
          </span>
          <ChevronRight size={13} className="shrink-0" />
        </button>
      </div>
    </div>
  );
}
