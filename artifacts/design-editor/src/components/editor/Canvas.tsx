import { isValidColorInput } from './colorUtils';
import { Fragment, RefObject, useRef, useEffect, useLayoutEffect, useState, type MouseEventHandler, type PointerEvent as ReactPointerEvent } from 'react';
import { DrawPreview, PenPoint, SmartGuide, VectorAnchor, VectorDrawTool } from '@/hooks/useFabricCanvas';
import { pathToString } from '@/lib/vectorDraw';
import { useLongPress, type LongPressPosition } from '@/hooks/useContextMenu';
import { TRANSPARENT_CHECKERBOARD_BACKGROUND } from '@/lib/canvasBackground';
import { PAN_MARGIN, getPanMargin } from '@/lib/panGeometry';
import { DEFAULT_DPI, buildRulerTicks, type CanvasUnit } from '@/lib/units';

/** Ruler thickness (px): top ruler height / left ruler width. */
const RULER_X_HEIGHT = 20;
const RULER_Y_WIDTH = 32;

/** Build an SVG path string from committed bezier nodes, in canvas-pixel coords */
function buildSvgBezierPath(
  pts: PenPoint[], zoom: number, vpX: number, vpY: number,
): string {
  if (pts.length < 1) return '';
  const sx = (x: number) => x * zoom + vpX;
  const sy = (y: number) => y * zoom + vpY;
  let d = `M ${sx(pts[0].x)} ${sy(pts[0].y)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const cp1 = prev.cpOut ?? { x: prev.x, y: prev.y };
    const cp2 = curr.cpIn ?? { x: curr.x, y: curr.y };
    if (cp1.x === prev.x && cp1.y === prev.y && cp2.x === curr.x && cp2.y === curr.y) {
      d += ` L ${sx(curr.x)} ${sy(curr.y)}`;
    } else {
      d += ` C ${sx(cp1.x)} ${sy(cp1.y)} ${sx(cp2.x)} ${sy(cp2.y)} ${sx(curr.x)} ${sy(curr.y)}`;
    }
  }
  return d;
}

function getGridGap(value: number, unit: 'px' | 'percent', size: number): number {
  return unit === 'percent' ? size * (value / 100) : value;
}

function buildDividerPositions(count: number, size: number, gapValue: number, gapUnit: 'px' | 'percent'): number[] {
  if (count <= 1) return [];
  const gap = Math.min(Math.max(0, getGridGap(gapValue, gapUnit, size)), Math.max(0, (size - 1) / (count - 1)));
  const track = Math.max(1, (size - gap * (count - 1)) / count);
  return Array.from({ length: count - 1 }, (_, index) => (index + 1) * track + index * gap);
}

export interface DragInfo {
  w: number;
  h: number;
  angle: number;
  clientX: number;
  clientY: number;
  angleSnapped: boolean;
}

interface CanvasProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  gridEnabled: boolean;
  showGuides?: boolean;
  showRulers?: boolean;
  gridSize: number;
  transparentBg: boolean;
  penPoints: PenPoint[];
  penActive: boolean;
  /** Freehand / Arc session, when one of those is driving the pen tool. */
  drawTool?: VectorDrawTool | null;
  drawPreview?: DrawPreview | null;
  onPenClose: () => void;
  zoom: number;
  vpX: number;
  vpY: number;
  dragInfo: DragInfo | null;
  smartGuides?: SmartGuide[];
  brushActive?: boolean;
  eyedropperActive?: boolean;
  canvasWidth?: number;
  canvasHeight?: number;
  /** Document unit + DPI: rulers are graduated in this unit (layer geometry stays px). */
  canvasUnit?: CanvasUnit;
  canvasDpi?: number;
  vectorAnchors?: VectorAnchor[];
  onVectorAnchorDragStart?: (idx: number) => void;
  onVectorAnchorDragMove?: (totalDx: number, totalDy: number) => void;
  onVectorAnchorDragEnd?: () => void;
  guides?: { h: number[]; v: number[] };
  gridLocked?: boolean;
  /** Desktop-only override for guide dragging. When undefined, guides follow `gridLocked` (mobile behaviour). */
  guidesLocked?: boolean;
  onGuideMove?: (axis: 'h' | 'v', idx: number, newDesignPos: number) => void;
  gridColumns?: number;
  gridRows?: number;
  gridColumnGap?: number;
  gridRowGap?: number;
  gridGapUnit?: 'px' | 'percent';
  gridColor?: string;
  gridOpacity?: number;
  gridLineWeight?: number;
  gridSlanted?: boolean;
  gridSlantAngle?: number;
  gridColumnPositions?: number[];
  gridRowPositions?: number[];
  onGridPositionMove?: (axis: 'h' | 'v', idx: number, newDesignPos: number, positions: number[]) => void;
  panActive?: boolean;
  onEyedropperSample?: (clientX: number, clientY: number) => void;
  onEyedropperFinish?: () => void;
  /** Live bezier handle being dragged for the in-progress pen node */
  penLiveHandle?: { x: number; y: number; cpOut: { x: number; y: number } } | null;
  /** Index of the currently highlighted anchor in the node editor */
  selectedAnchorIdx?: number | null;
  vectorAnchorOnly?: VectorAnchor[];
  onContextMenu?: MouseEventHandler<HTMLElement>;
  onLongPressContextMenu?: (position: LongPressPosition) => void;
}

/* Extra scroll room on each side for panning — canvas element stays design-sized,
   the outer scroll area is always this much wider/taller so the user can pan freely. */
export { PAN_MARGIN };

export default function CanvasWorkspace({
  canvasRef, containerRef,
  gridEnabled, gridSize, transparentBg,
  penPoints, penActive, drawTool = null, drawPreview = null,
  zoom, vpX, vpY,
  dragInfo, smartGuides = [], brushActive, eyedropperActive,
  canvasWidth = 1080,
  canvasHeight = 1080,
  canvasUnit = 'px',
  canvasDpi = DEFAULT_DPI,
  vectorAnchors = [],
  onVectorAnchorDragStart,
  onVectorAnchorDragMove,
  onVectorAnchorDragEnd,
  guides,
  gridLocked = false,
  guidesLocked,
  onGuideMove,
  gridColumns = 12,
  gridRows = 12,
  gridColumnGap = 24,
  gridRowGap = 24,
  gridGapUnit = 'px',
  gridColor = '#00F5FF',
  gridOpacity = 0.3,
  gridLineWeight = 1,
  gridSlanted = false,
  gridSlantAngle = 30,
  gridColumnPositions = [],
  gridRowPositions = [],
  onGridPositionMove,
  panActive = false,
  penLiveHandle = null,
  selectedAnchorIdx = null,
  onEyedropperSample,
  onEyedropperFinish,
  showGuides = true,
  showRulers = false,
  onContextMenu,
  onLongPressContextMenu,
}: CanvasProps) {
  const longPressHandlers = useLongPress(onLongPressContextMenu ?? (() => {}));

  // Viewport size drives the scroll-area margins (see getPanMargin) so the
  // artboard can always be centered, even when zoomed out below viewport size.
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const host = containerRef.current;
    if (!host) return;
    const measure = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [containerRef]);
  const surfaceWidth = canvasWidth * zoom;
  const surfaceHeight = canvasHeight * zoom;
  const marginX = getPanMargin(viewportSize.w, surfaceWidth);
  const marginY = getPanMargin(viewportSize.h, surfaceHeight);
  const scrollWidth = surfaceWidth + 2 * marginX;
  const scrollHeight = surfaceHeight + 2 * marginY;
  const showPenSvg = penActive && penPoints.length > 0;
  const gridColumnsResolved = gridColumnPositions.length === Math.max(0, gridColumns - 1)
    ? gridColumnPositions
    : buildDividerPositions(gridColumns, canvasWidth, gridColumnGap, gridGapUnit);
  const gridRowsResolved = gridRowPositions.length === Math.max(0, gridRows - 1)
    ? gridRowPositions
    : buildDividerPositions(gridRows, canvasHeight, gridRowGap, gridGapUnit);
  const gridAngleRadians = (gridSlanted ? gridSlantAngle : 0) * Math.PI / 180;
  const gridSlantOffset = Math.tan(gridAngleRadians);
  const gridCoverage = Math.hypot(canvasWidth, canvasHeight);
  const gridHandleY = Math.max(8, Math.min(24, canvasHeight * 0.1));
  const gridHandleX = Math.max(8, Math.min(24, canvasWidth * 0.1));
  const safeGridColor = isValidColorInput(gridColor) ? gridColor : '#00F5FF';

  const canvasCursor = eyedropperActive ? 'crosshair' : penActive ? 'crosshair' : brushActive ? 'none' : panActive ? 'grab' : 'default';
  const [eyedropperPoint, setEyedropperPoint] = useState<{ x: number; y: number } | null>(null);
  const eyedropperSampleRef = useRef(onEyedropperSample);
  const eyedropperFinishRef = useRef(onEyedropperFinish);
  useEffect(() => { eyedropperSampleRef.current = onEyedropperSample; }, [onEyedropperSample]);
  useEffect(() => { eyedropperFinishRef.current = onEyedropperFinish; }, [onEyedropperFinish]);
  useEffect(() => {
    if (!eyedropperActive) setEyedropperPoint(null);
  }, [eyedropperActive]);

  const updateEyedropperPoint = (clientX: number, clientY: number, sample: boolean) => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      setEyedropperPoint(null);
      return;
    }
    setEyedropperPoint({ x: clientX - rect.left, y: clientY - rect.top });
    if (sample) eyedropperSampleRef.current?.(clientX, clientY);
  };

  /* ── Transform HUD position ──
     Prefer pasteboard space above or beside the artboard. The HUD is mounted
     on the workspace rather than inside the printable page so it never covers
     the design while an object is being transformed. */
  let hudLeft = 0;
  let hudTop = 0;
  if (dragInfo && containerRef.current) {
    const containerRect = containerRef.current.getBoundingClientRect();
    const artboardRect = canvasRef.current?.getBoundingClientRect();
    const hudWidth = 206;
    const hudHeight = 30;
    const gap = 10;

    if (artboardRect) {
      const artLeft = artboardRect.left - containerRect.left;
      const artTop = artboardRect.top - containerRect.top;
      const artRight = artboardRect.right - containerRect.left;
      const artBottom = artboardRect.bottom - containerRect.top;
      const candidates = [
        { left: artLeft + (artRight - artLeft - hudWidth) / 2, top: artTop - hudHeight - gap },
        { left: artRight + gap, top: artTop + 12 },
        { left: artLeft - hudWidth - gap, top: artTop + 12 },
        { left: artLeft + (artRight - artLeft - hudWidth) / 2, top: artBottom + gap },
      ];
      const isInsideWorkspace = (candidate: { left: number; top: number }) => (
        candidate.left >= 8
        && candidate.top >= 8
        && candidate.left + hudWidth <= containerRect.width - 8
        && candidate.top + hudHeight <= containerRect.height - 8
      );
      const staysOutsideArtboard = (candidate: { left: number; top: number }) => (
        candidate.left + hudWidth <= artLeft
        || candidate.left >= artRight
        || candidate.top + hudHeight <= artTop
        || candidate.top >= artBottom
      );
      const preferred = candidates.find((candidate) => (
        isInsideWorkspace(candidate) && staysOutsideArtboard(candidate)
      )) ?? candidates.find(staysOutsideArtboard) ?? candidates[0];
      hudLeft = Math.max(8, Math.min(preferred.left, containerRect.width - hudWidth - 8));
      hudTop = Math.max(8, Math.min(preferred.top, containerRect.height - hudHeight - 8));
    } else {
      hudLeft = Math.max(8, Math.min(dragInfo.clientX - containerRect.left + 14, containerRect.width - hudWidth - 8));
      hudTop = Math.max(8, Math.min(dragInfo.clientY - containerRect.top - hudHeight - 8, containerRect.height - hudHeight - 8));
    }
  }

  /* ── Vector anchor drag ── */
  const anchorDragRef = useRef<{ idx: number; startClientX: number; startClientY: number; pointerId: number } | null>(null);
  const onVectorDragMoveRef = useRef(onVectorAnchorDragMove);
  const onVectorDragEndRef = useRef(onVectorAnchorDragEnd);
  useEffect(() => { onVectorDragMoveRef.current = onVectorAnchorDragMove; }, [onVectorAnchorDragMove]);
  useEffect(() => { onVectorDragEndRef.current = onVectorAnchorDragEnd; }, [onVectorAnchorDragEnd]);

  const startVectorAnchorDrag = (e: ReactPointerEvent<SVGGElement>, idx: number) => {
    if (e.button === 2) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* Older browsers may not support pointer capture. */ }
    onVectorAnchorDragStart?.(idx);
    anchorDragRef.current = {
      idx,
      startClientX: e.clientX,
      startClientY: e.clientY,
      pointerId: e.pointerId,
    };
  };
  const moveVectorAnchorDrag = (e: ReactPointerEvent<SVGGElement>) => {
    const drag = anchorDragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    onVectorDragMoveRef.current?.(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
  };
  const endVectorAnchorDrag = (e: ReactPointerEvent<SVGGElement>) => {
    const drag = anchorDragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    anchorDragRef.current = null;
    onVectorDragEndRef.current?.();
  };

  /* ── Guide line drag ── */
  const guideDragRef = useRef<{ axis: 'h' | 'v'; idx: number; startClient: number; startDesign: number } | null>(null);
  const onGuideMoveRef = useRef(onGuideMove);
  useEffect(() => { onGuideMoveRef.current = onGuideMove; }, [onGuideMove]);

  const guideLocked = guidesLocked ?? gridLocked;
  const gridDragRef = useRef<{
    axis: 'h' | 'v';
    idx: number;
    startClient: number;
    startDesign: number;
    positions: number[];
    pointerId: number;
  } | null>(null);
  const onGridPositionMoveRef = useRef(onGridPositionMove);
  useEffect(() => { onGridPositionMoveRef.current = onGridPositionMove; }, [onGridPositionMove]);

  useEffect(() => {
    if (gridLocked) {
      gridDragRef.current = null;
      return;
    }
    const onPointerMove = (e: PointerEvent) => {
      const drag = gridDragRef.current;
      if (!drag) return;
      const delta = (drag.axis === 'h' ? e.clientY : e.clientX) - drag.startClient;
      const size = drag.axis === 'h' ? canvasHeight : canvasWidth;
      const previous = drag.positions[drag.idx - 1];
      const next = drag.positions[drag.idx + 1];
      const minimum = previous === undefined ? 4 : previous + 4;
      const maximum = next === undefined ? size - 4 : next - 4;
      const newDesignPos = Math.max(minimum, Math.min(maximum, Math.round(drag.startDesign + delta / zoom)));
      const positions = drag.positions.map((position, index) => index === drag.idx ? newDesignPos : position);
      drag.positions = positions;
      onGridPositionMoveRef.current?.(drag.axis, drag.idx, newDesignPos, positions);
    };
    const onPointerUp = () => { gridDragRef.current = null; };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [canvasHeight, canvasWidth, gridLocked, zoom]);

  useEffect(() => {
    if (guideLocked) { guideDragRef.current = null; return; }
    const onMove = (e: PointerEvent) => {
      const drag = guideDragRef.current; if (!drag) return;
      const delta = drag.axis === 'h' ? e.clientY - drag.startClient : e.clientX - drag.startClient;
      const newDesignPos = Math.max(0, Math.round(drag.startDesign + delta / zoom));
      onGuideMoveRef.current?.(drag.axis, drag.idx, newDesignPos);
    };
    const onUp = () => { guideDragRef.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [guideLocked, zoom]);

  /* ── Single-finger touch pan on container when pan tool is active ── */
  const touchPanRef = useRef<{ lastX: number; lastY: number } | null>(null);
  useEffect(() => {
    const ct = containerRef.current;
    if (!ct) return;
    const onTouchStart = (e: TouchEvent) => {
      // Always prevent native browser touch-scroll — we own scrolling via JS.
      // This is the sole fix for "panning when tool is OFF": the browser never
      // gets a chance to scroll the overflow:auto container natively.
      e.preventDefault();
      if (eyedropperActive && e.touches.length === 1) {
        const touch = e.touches[0];
        updateEyedropperPoint(touch.clientX, touch.clientY, true);
        return;
      }
      if (!panActive || e.touches.length !== 1) return;
      const t = e.touches[0];
      touchPanRef.current = { lastX: t.clientX, lastY: t.clientY };
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault(); // always block native scroll
      if (eyedropperActive && e.touches.length === 1) {
        const touch = e.touches[0];
        updateEyedropperPoint(touch.clientX, touch.clientY, true);
        return;
      }
      if (!touchPanRef.current || !panActive || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touchPanRef.current.lastX;
      const dy = t.clientY - touchPanRef.current.lastY;
      touchPanRef.current = { lastX: t.clientX, lastY: t.clientY };
      ct.scrollLeft -= dx;
      ct.scrollTop -= dy;
    };
    const onTouchEnd = () => {
      if (eyedropperActive) {
        eyedropperFinishRef.current?.();
        setEyedropperPoint(null);
      }
      touchPanRef.current = null;
    };
    const onTouchCancel = () => { touchPanRef.current = null; };
    ct.addEventListener('touchstart', onTouchStart, { passive: false });
    ct.addEventListener('touchmove', onTouchMove, { passive: false });
    ct.addEventListener('touchend', onTouchEnd);
    ct.addEventListener('touchcancel', onTouchCancel);
    return () => {
      ct.removeEventListener('touchstart', onTouchStart);
      ct.removeEventListener('touchmove', onTouchMove);
      ct.removeEventListener('touchend', onTouchEnd);
      ct.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [containerRef, panActive, eyedropperActive]);

  useEffect(() => {
    const clearInterruptedCanvasDrags = () => {
      touchPanRef.current = null;
      gridDragRef.current = null;
      guideDragRef.current = null;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') clearInterruptedCanvasDrags();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', clearInterruptedCanvasDrags);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', clearInterruptedCanvasDrags);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex-1 relative select-none"
      style={{
        background: `radial-gradient(circle at 50% 50%, #141722 0%, #08090C 100%)`,
        cursor: canvasCursor,
        overflow: 'auto',
        scrollbarWidth: 'none',
        touchAction: 'none', // disable native browser touch-scroll; JS owns all scrolling
      }}
      data-testid="canvas-workspace"
      onContextMenu={onContextMenu}
      onPointerDown={longPressHandlers.onPointerDown}
      onPointerMove={longPressHandlers.onPointerMove}
      onPointerUp={longPressHandlers.onPointerUp}
      onPointerCancel={longPressHandlers.onPointerCancel}
      onTouchStart={longPressHandlers.onTouchStart}
      onTouchMove={longPressHandlers.onTouchMove}
      onTouchEnd={longPressHandlers.onTouchEnd}
      onTouchCancel={longPressHandlers.onTouchCancel}
    >
      {/* Large scroll area — at least PAN_MARGIN wider/taller than the canvas on each side
          (more when zoomed out, so the artboard can always be centered).
          This gives the user room to pan in any direction without objects disappearing. */}
      <div
        style={{
          width: `${surfaceWidth + 2 * marginX}px`,
          height: `${surfaceHeight + 2 * marginY}px`,
          position: 'relative',
          flexShrink: 0,
        }}
      >
        {showRulers && (
          <>
            {/* Rulers live in the scroll area (not the artboard) so they span the
                whole workspace: ticks are placed in the same scroll coordinates as
                the artboard (margin + design px × zoom), which keeps 0 on the
                artboard's top-left corner and the max on its right/bottom edge
                through every zoom and pan. Zero-size sticky wrappers pin each
                ruler to the viewport edge on the perpendicular axis only. */}
            <div
              aria-hidden="true"
              data-testid="ruler-x"
              data-unit={canvasUnit}
              data-dpi={canvasDpi}
              data-length-px={canvasWidth}
              data-origin-px={marginX}
              data-zoom={zoom}
              className="pointer-events-none sticky top-0 z-30"
              style={{ height: 0, width: scrollWidth }}
            >
              <div
                className="absolute left-0 top-0 overflow-hidden border-b border-cyan-300/30 bg-[#0B0D12]/90"
                style={{ height: RULER_X_HEIGHT, width: scrollWidth }}
              >
                <div
                  className="absolute inset-y-0 border-x border-b-2 border-cyan-300/50 bg-cyan-300/10"
                  data-testid="ruler-x-span"
                  style={{ left: marginX, width: surfaceWidth, borderBottomColor: 'rgba(103,232,249,0.7)' }}
                />
                {buildRulerTicks(canvasWidth, zoom, canvasUnit, canvasDpi).map((tick) => (
                  tick.major ? (
                    <span
                      key={`ruler-x-${tick.px}${tick.edge ? '-edge' : ''}`}
                      className={`absolute top-0 h-full whitespace-nowrap text-[8px] leading-[14px] text-cyan-100/80 ${tick.edge ? 'border-r pr-1' : 'border-l pl-1'} border-cyan-300/50`}
                      style={{ left: marginX + tick.px * zoom, transform: tick.edge ? 'translateX(-100%)' : undefined }}
                    >
                      {tick.label}
                    </span>
                  ) : (
                    <span
                      key={`ruler-x-${tick.px}`}
                      className="absolute bottom-0 h-1.5 border-l border-cyan-300/30"
                      style={{ left: marginX + tick.px * zoom }}
                    />
                  )
                ))}
              </div>
            </div>
            <div
              aria-hidden="true"
              data-testid="ruler-y"
              data-unit={canvasUnit}
              data-dpi={canvasDpi}
              data-length-px={canvasHeight}
              data-origin-px={marginY}
              data-zoom={zoom}
              className="pointer-events-none sticky left-0 z-30"
              style={{ height: 0, width: 0 }}
            >
              <div
                className="absolute left-0 top-0 overflow-hidden border-r border-cyan-300/30 bg-[#0B0D12]/90"
                style={{ width: RULER_Y_WIDTH, height: scrollHeight }}
              >
                <div
                  className="absolute inset-x-0 border-y border-r-2 border-cyan-300/50 bg-cyan-300/10"
                  data-testid="ruler-y-span"
                  style={{ top: marginY, height: surfaceHeight, borderRightColor: 'rgba(103,232,249,0.7)' }}
                />
                {buildRulerTicks(canvasHeight, zoom, canvasUnit, canvasDpi).map((tick) => (
                  tick.major ? (
                    <span
                      key={`ruler-y-${tick.px}${tick.edge ? '-edge' : ''}`}
                      className={`absolute left-0 w-full whitespace-nowrap text-[8px] leading-[10px] text-cyan-100/80 ${tick.edge ? 'border-b pb-px pl-1' : 'border-t pt-px pl-1'} border-cyan-300/50`}
                      style={{ top: marginY + tick.px * zoom, transform: tick.edge ? 'translateY(-100%)' : undefined }}
                    >
                      {tick.label}
                    </span>
                  ) : (
                    <span
                      key={`ruler-y-${tick.px}`}
                      className="absolute right-0 w-1.5 border-t border-cyan-300/30"
                      style={{ top: marginY + tick.px * zoom }}
                    />
                  )
                ))}
              </div>
            </div>
            <div
              aria-hidden="true"
              data-testid="ruler-unit"
              className="pointer-events-none sticky left-0 top-0 z-[31]"
              style={{ height: 0, width: 0 }}
            >
              <div
                className="absolute left-0 top-0 flex items-center justify-center border-b border-r border-cyan-300/30 bg-[#11141A] text-[8px] font-semibold uppercase text-cyan-300"
                style={{ width: RULER_Y_WIDTH, height: RULER_X_HEIGHT }}
                title={`${canvasUnit} @ ${canvasDpi} dpi`}
              >
                {canvasUnit}
              </div>
            </div>
          </>
        )}

        {/* The actual design canvas, centered inside the scroll area */}
        <div
          className="overflow-hidden shadow-2xl border border-neutral-800/40"
          data-canvas-surface
          style={{
            position: 'absolute',
            left: `${marginX}px`,
            top: `${marginY}px`,
            width: `${canvasWidth * zoom}px`,
            height: `${canvasHeight * zoom}px`,
            background: transparentBg ? TRANSPARENT_CHECKERBOARD_BACKGROUND : '#ffffff',
          }}
          onMouseMove={(event) => {
            if (eyedropperActive) {
              updateEyedropperPoint(event.clientX, event.clientY, event.buttons === 1);
            }
          }}
          onMouseLeave={() => {
            if (eyedropperActive) setEyedropperPoint(null);
          }}
          onContextMenuCapture={onContextMenu}
          onContextMenu={onContextMenu}
        >
          <canvas
            ref={canvasRef}
            id="fabric-canvas"
            className="absolute top-0 left-0 w-full h-full"
            data-testid="fabric-canvas"
            onContextMenu={onContextMenu}
          />

          {eyedropperActive && eyedropperPoint && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-40"
              style={{
                left: eyedropperPoint.x,
                top: eyedropperPoint.y,
                width: 22,
                height: 22,
                transform: 'translate(-50%, -50%)',
                border: '2px solid #fff',
                borderRadius: '50%',
                boxShadow: '0 0 0 2px rgba(0,0,0,0.8), 0 0 12px rgba(0,245,255,0.9)',
              }}
            >
              <span
                className="absolute"
                style={{
                  left: '50%',
                  top: -7,
                  width: 2,
                  height: 32,
                  transform: 'translateX(-50%)',
                  background: '#00F5FF',
                  opacity: 0.9,
                }}
              />
              <span
                className="absolute"
                style={{
                  left: -7,
                  top: '50%',
                  width: 32,
                  height: 2,
                  transform: 'translateY(-50%)',
                  background: '#00F5FF',
                  opacity: 0.9,
                }}
              />
            </div>
          )}

          {/* Non-exportable grid guide layer. It sits above Fabric but outside its
              bitmap, so it remains an editing aid and never enters exports. */}
          <svg
            aria-label="Canvas alignment grid"
            className="absolute z-10"
            viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
            preserveAspectRatio="none"
            style={{
              left: vpX,
              top: vpY,
              width: canvasWidth * zoom,
              height: canvasHeight * zoom,
              display: gridEnabled ? 'block' : 'none',
              overflow: 'visible',
              // Visual grid geometry must never intercept Fabric canvas events.
              // Only the explicit adjustment handles below opt back into events.
              pointerEvents: 'none',
            }}
          >
            <g
              fill="none"
              stroke={safeGridColor}
              strokeOpacity={gridOpacity}
              strokeWidth={gridLineWeight / Math.max(zoom, 0.01)}
              pointerEvents="none"
            >
              {gridColumnsResolved.map((x, index) => {
                const startY = -gridCoverage;
                const endY = canvasHeight + gridCoverage;
                const startX = x + gridSlantOffset * startY;
                const endX = x + gridSlantOffset * endY;
                const handleX = x + gridSlantOffset * gridHandleY;
                return (
                  <g key={`grid-v-${index}`}>
                    <line x1={startX} y1={startY} x2={endX} y2={endY} pointerEvents="none" />
                    {!gridLocked && (
                      <rect
                        x={handleX - 7}
                        y={gridHandleY - 12}
                        width={14}
                        height={24}
                        rx={5}
                        fill="#00F5FF"
                        fillOpacity={0.2}
                        stroke="#00F5FF"
                        strokeOpacity={0.9}
                        strokeWidth={1.25 / Math.max(zoom, 0.01)}
                        pointerEvents="all"
                        cursor="ew-resize"
                        role="slider"
                        aria-label={`Adjust column ${index + 1}`}
                        onPointerDown={(e) => {
                          if (e.button === 2) return;
                          e.preventDefault();
                          e.stopPropagation();
                          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
                          const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                          if (!svgRect) return;
                          gridDragRef.current = {
                            axis: 'v',
                            idx: index,
                            startClient: e.clientX,
                            startDesign: (e.clientX - svgRect.left) / zoom - gridSlantOffset * gridHandleY,
                            positions: [...gridColumnsResolved],
                            pointerId: e.pointerId,
                          };
                        }}
                      />
                    )}
                  </g>
                );
              })}
              {gridRowsResolved.map((y, index) => {
                const offset = gridSlantOffset * y;
                return (
                  <g key={`grid-h-${index}`}>
                    <line
                      x1={offset - gridCoverage}
                      y1={y}
                      x2={canvasWidth + offset + gridCoverage}
                      y2={y}
                      pointerEvents="none"
                    />
                    {!gridLocked && (
                      <rect
                        x={gridHandleX + offset - 12}
                        y={y - 7}
                        width={24}
                        height={14}
                        rx={5}
                        fill="#00F5FF"
                        fillOpacity={0.2}
                        stroke="#00F5FF"
                        strokeOpacity={0.9}
                        strokeWidth={1.25 / Math.max(zoom, 0.01)}
                        pointerEvents="all"
                        cursor="ns-resize"
                        role="slider"
                        aria-label={`Adjust row ${index + 1}`}
                        onPointerDown={(e) => {
                          if (e.button === 2) return;
                          e.preventDefault();
                          e.stopPropagation();
                          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
                          const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                          if (!svgRect) return;
                          gridDragRef.current = {
                            axis: 'h',
                            idx: index,
                            startClient: e.clientY,
                            startDesign: (e.clientY - svgRect.top) / zoom,
                            positions: [...gridRowsResolved],
                            pointerId: e.pointerId,
                          };
                        }}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {smartGuides.length > 0 && (
            <svg
              aria-label="Smart alignment guides"
              className="absolute z-20 pointer-events-none"
              viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
              preserveAspectRatio="none"
              style={{
                left: vpX,
                top: vpY,
                width: canvasWidth * zoom,
                height: canvasHeight * zoom,
                overflow: 'visible',
                pointerEvents: 'none',
              }}
            >
              <g
                fill="none"
                stroke="#00F5FF"
                strokeOpacity={0.85}
                strokeWidth={1 / Math.max(zoom, 0.01)}
                strokeDasharray={`${5 / Math.max(zoom, 0.01)} ${3 / Math.max(zoom, 0.01)}`}
              >
                {smartGuides.map((guide) => guide.axis === 'vertical'
                  ? <line key={`snap-v-${guide.position}`} x1={guide.position} y1={0} x2={guide.position} y2={canvasHeight} />
                  : <line key={`snap-h-${guide.position}`} x1={0} y1={guide.position} x2={canvasWidth} y2={guide.position} />
                )}
              </g>
            </svg>
          )}

          {/* Horizontal guide lines */}
          {showGuides && guides?.h.map((pos, i) => {
            const yPx = pos * zoom + vpY;
            if (yPx < 0 || yPx > canvasHeight * zoom) return null;
            return (
              <Fragment key={`gh${i}`}>
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute', left: 0, right: 0,
                    top: yPx, height: 0,
                    borderTop: '1px dashed rgba(0,245,255,0.85)',
                    boxShadow: '0 0 5px rgba(0,245,255,0.7)',
                    pointerEvents: 'none',
                    zIndex: 15,
                  }}
                />
                <div
                  role="slider"
                  aria-label={`Move horizontal guide ${i + 1}`}
                  tabIndex={guideLocked ? -1 : 0}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: yPx,
                    width: 34,
                    height: 14,
                    transform: 'translateY(-50%)',
                    borderRadius: 999,
                    background: guideLocked ? 'rgba(148,163,184,0.12)' : 'rgba(0,245,255,0.2)',
                    border: `1px solid ${guideLocked ? 'rgba(148,163,184,0.35)' : 'rgba(0,245,255,0.9)'}`,
                    boxShadow: guideLocked ? 'none' : '0 0 8px rgba(0,245,255,0.35)',
                    cursor: guideLocked ? 'default' : 'ns-resize',
                    pointerEvents: guideLocked ? 'none' : 'auto',
                    touchAction: 'none',
                    zIndex: 16,
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 2 || guideLocked) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
                    guideDragRef.current = { axis: 'h', idx: i, startClient: e.clientY, startDesign: pos };
                  }}
                />
              </Fragment>
            );
          })}

          {/* Vertical guide lines */}
          {showGuides && guides?.v.map((pos, i) => {
            const xPx = pos * zoom + vpX;
            if (xPx < 0 || xPx > canvasWidth * zoom) return null;
            return (
              <Fragment key={`gv${i}`}>
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute', top: 0, bottom: 0,
                    left: xPx, width: 0,
                    borderLeft: '1px dashed rgba(0,245,255,0.85)',
                    boxShadow: '0 0 5px rgba(0,245,255,0.7)',
                    pointerEvents: 'none',
                    zIndex: 15,
                  }}
                />
                <div
                  role="slider"
                  aria-label={`Move vertical guide ${i + 1}`}
                  tabIndex={guideLocked ? -1 : 0}
                  style={{
                    position: 'absolute',
                    left: xPx,
                    top: 12,
                    width: 14,
                    height: 34,
                    transform: 'translateX(-50%)',
                    borderRadius: 999,
                    background: guideLocked ? 'rgba(148,163,184,0.12)' : 'rgba(0,245,255,0.2)',
                    border: `1px solid ${guideLocked ? 'rgba(148,163,184,0.35)' : 'rgba(0,245,255,0.9)'}`,
                    boxShadow: guideLocked ? 'none' : '0 0 8px rgba(0,245,255,0.35)',
                    cursor: guideLocked ? 'default' : 'ew-resize',
                    pointerEvents: guideLocked ? 'none' : 'auto',
                    touchAction: 'none',
                    zIndex: 16,
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 2 || guideLocked) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
                    guideDragRef.current = { axis: 'v', idx: i, startClient: e.clientX, startDesign: pos };
                  }}
                />
              </Fragment>
            );
          })}

          {/* Bezier Pen SVG overlay */}
          <svg
            aria-hidden={!showPenSvg}
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
            style={{ overflow: 'visible', display: showPenSvg ? 'block' : 'none' }}
          >
            {/* Committed bezier path */}
            {penPoints.length >= 2 && (
              <path
                d={buildSvgBezierPath(penPoints, zoom, vpX, vpY)}
                fill="none" stroke="#00F5FF" strokeWidth="1.5" strokeDasharray="6 3" opacity="0.7"
              />
            )}
            {/* Handle tangent lines for each committed node */}
            {penPoints.map((p, i) => {
              if (!p.cpOut) return null;
              const ax = p.x * zoom + vpX, ay = p.y * zoom + vpY;
              const hx = p.cpOut.x * zoom + vpX, hy = p.cpOut.y * zoom + vpY;
              // mirror: cpIn
              const mx = (2 * p.x - p.cpOut.x) * zoom + vpX;
              const my = (2 * p.y - p.cpOut.y) * zoom + vpY;
              return (
                <g key={`h-${i}`} pointerEvents="none">
                  <line x1={mx} y1={my} x2={hx} y2={hy} stroke="rgba(0,245,255,0.45)" strokeWidth="1" strokeDasharray="3 2" />
                  <rect x={hx - 4} y={hy - 4} width={8} height={8} fill="#00F5FF" stroke="white" strokeWidth={1.2} transform={`rotate(45 ${hx} ${hy})`} opacity="0.85" />
                  <rect x={mx - 4} y={my - 4} width={8} height={8} fill="#00F5FF" stroke="white" strokeWidth={1.2} transform={`rotate(45 ${mx} ${my})`} opacity="0.6" />
                  <line x1={ax} y1={ay} x2={hx} y2={hy} stroke="rgba(0,245,255,0.25)" strokeWidth="1" />
                  <line x1={ax} y1={ay} x2={mx} y2={my} stroke="rgba(0,245,255,0.25)" strokeWidth="1" />
                </g>
              );
            })}
            {/* Live handle being dragged for the in-progress node */}
            {penLiveHandle && (() => {
              const ax = penLiveHandle.x * zoom + vpX, ay = penLiveHandle.y * zoom + vpY;
              const hx = penLiveHandle.cpOut.x * zoom + vpX, hy = penLiveHandle.cpOut.y * zoom + vpY;
              const mx = (2 * penLiveHandle.x - penLiveHandle.cpOut.x) * zoom + vpX;
              const my = (2 * penLiveHandle.y - penLiveHandle.cpOut.y) * zoom + vpY;
              return (
                <g pointerEvents="none">
                  <circle cx={ax} cy={ay} r={6} fill="#00F5FF" stroke="white" strokeWidth={1.5} opacity="0.9" />
                  <line x1={mx} y1={my} x2={hx} y2={hy} stroke="rgba(0,245,255,0.7)" strokeWidth="1.5" strokeDasharray="4 2" />
                  <rect x={hx - 5} y={hy - 5} width={10} height={10} fill="#00F5FF" stroke="white" strokeWidth={1.5} transform={`rotate(45 ${hx} ${hy})`} />
                  <rect x={mx - 5} y={my - 5} width={10} height={10} fill="transparent" stroke="#00F5FF" strokeWidth={1.5} transform={`rotate(45 ${mx} ${my})`} />
                </g>
              );
            })()}
            {/* Anchor dots */}
            {penPoints.map((p, i) => {
              const cx = p.x * zoom + vpX;
              const cy = p.y * zoom + vpY;
              const isFirst = i === 0;
              return (
                <g key={`pt-${i}-${Math.round(p.x)}-${Math.round(p.y)}`}>
                  <circle cx={cx} cy={cy} r={isFirst ? 7 : 5} fill={isFirst ? '#ff6b6b' : '#00F5FF'} stroke="#fff" strokeWidth="1.5" />
                  {isFirst && penPoints.length >= 3 && (
                    <circle cx={cx} cy={cy} r={13} fill="none" stroke="#ff6b6b" strokeWidth="1.5" opacity="0.6" strokeDasharray="4 2" />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Freehand / Arc live preview */}
          {drawTool && drawPreview && (
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none z-20"
              style={{ overflow: 'visible' }}
              aria-hidden="true"
              data-testid="vector-draw-preview"
            >
              {drawPreview.path.length > 1 && (
                <path
                  d={pathToString(drawPreview.path)}
                  transform={`translate(${vpX} ${vpY}) scale(${zoom})`}
                  fill={drawPreview.brush?.filled ? '#00F5FF' : 'none'}
                  stroke={drawPreview.brush?.filled ? 'none' : '#00F5FF'}
                  strokeWidth={drawPreview.brush?.width ?? 2} strokeLinecap="round" strokeLinejoin="round"
                  vectorEffect={drawPreview.brush ? undefined : 'non-scaling-stroke'}
                />
              )}
              {drawPreview.markers.map((p, i) => (
                <circle key={i} cx={p.x * zoom + vpX} cy={p.y * zoom + vpY} r={5} fill="#00F5FF" stroke="#fff" strokeWidth={1.5} />
              ))}
            </svg>
          )}

          {/* Vector anchor + handle editor overlay */}
          {vectorAnchors.length > 0 && (
            <svg
              className="absolute inset-0 w-full h-full z-30"
              style={{ overflow: 'visible', pointerEvents: 'none', touchAction: 'none', userSelect: 'none' }}
            >
              {/* Handle tangent arms */}
              {vectorAnchors
                .filter(a => a.kind === 'handle' && a.nodeIndex === selectedAnchorIdx && a.pairScreenX !== null)
                .map((a, i) => (
                  <line key={`arm-${i}`}
                    x1={a.screenX} y1={a.screenY}
                    x2={a.pairScreenX!} y2={a.pairScreenY!}
                    stroke="rgba(0,245,255,0.6)" strokeWidth="1.2" strokeDasharray="4 2"
                    pointerEvents="none"
                  />
                ))}

              {/* Anchors and handles */}
              {vectorAnchors
                .map((anchor, i) => ({ anchor, i }))
                // Keep selected diamonds above overlapping anchor hit pads so
                // their touch targets remain draggable on compact paths.
                .sort((a, b) => Number(a.anchor.kind === 'handle') - Number(b.anchor.kind === 'handle'))
                .map(({ anchor, i }) => {
                const isHandle = anchor.kind === 'handle';
                const isSelected = anchor.nodeIndex === selectedAnchorIdx;
                if (isHandle && !isSelected) return null;
                return (
                  <g
                    key={`va-${i}`}
                    style={{ pointerEvents: 'auto', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(e) => startVectorAnchorDrag(e, i)}
                    onPointerMove={moveVectorAnchorDrag}
                    onPointerUp={endVectorAnchorDrag}
                    onPointerCancel={endVectorAnchorDrag}
                  >
                    {/* Fixed CSS-pixel hit target; visual handles stay at their crisp design scale. */}
                    <rect
                      x={anchor.screenX - 22}
                      y={anchor.screenY - 22}
                      width={44}
                      height={44}
                      fill="transparent"
                      pointerEvents="all"
                    />
                    {isHandle ? (
                      <>
                        <rect
                          x={anchor.screenX - 5} y={anchor.screenY - 5}
                          width={10} height={10}
                          fill="#00F5FF" stroke="white" strokeWidth={1.5}
                          transform={`rotate(45 ${anchor.screenX} ${anchor.screenY})`}
                        />
                      </>
                    ) : (
                      <>
                        {/* Selection ring */}
                        {isSelected && (
                          <circle cx={anchor.screenX} cy={anchor.screenY} r={14}
                            fill="none" stroke="#00F5FF" strokeWidth={2} opacity={0.8} strokeDasharray="4 2" />
                        )}
                        <circle cx={anchor.screenX} cy={anchor.screenY} r={11}
                          fill={isSelected ? 'rgba(0,245,255,0.18)' : 'rgba(0,245,255,0.1)'}
                          stroke={isSelected ? '#00F5FF' : 'rgba(0,245,255,0.4)'} strokeWidth={1.5} />
                        <circle cx={anchor.screenX} cy={anchor.screenY} r={5}
                          fill="#00F5FF" stroke="white" strokeWidth={1.5} />
                      </>
                    )}
                  </g>
                );
                })}
            </svg>
          )}
        </div>
      </div>

      {/* Pen instruction — absolute over the whole container */}
      <div aria-hidden={!penActive} className="absolute bottom-4 left-0 right-0 flex justify-center pointer-events-none z-20" style={{ display: penActive ? 'flex' : 'none' }}>
        <div className="px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: 'rgba(0,0,0,0.8)', color: '#00F5FF', border: '1px solid rgba(0,245,255,0.35)' }}>
          {drawTool === 'freehand' ? 'Drag to draw'
            : drawTool === 'arc'
              ? ['Drag an arc, or tap the start point', 'Tap the end point', 'Tap or drag to set the curve'][drawPreview?.markers.length ?? 0]
              : penPoints.length === 0 ? 'Tap to place first anchor point' : penPoints.length < 3 ? `${penPoints.length} point${penPoints.length > 1 ? 's' : ''} — keep tapping` : 'Tap first point to close shape'}
        </div>
      </div>

      {/* External transform HUD */}
      <div
        aria-hidden={!dragInfo}
        className="absolute pointer-events-none z-30 px-2 py-1 rounded-lg text-xs font-mono whitespace-nowrap"
        style={{
          display: dragInfo ? 'block' : 'none', left: hudLeft, top: hudTop,
          background: 'rgba(0,0,0,0.92)',
          color: dragInfo?.angleSnapped ? '#FFD166' : '#00F5FF',
          border: dragInfo?.angleSnapped ? '1px solid rgba(255,209,102,0.9)' : '1px solid rgba(0,245,255,0.4)',
          boxShadow: dragInfo?.angleSnapped ? '0 0 12px rgba(255,209,102,0.45)' : '0 0 10px rgba(0,245,255,0.25)',
        }}
        data-testid="transform-hud"
      >
        {dragInfo ? `W: ${dragInfo.w}px | H: ${dragInfo.h}px | ${dragInfo.angle}°${dragInfo.angleSnapped ? ' SNAP' : ''}` : ''}
      </div>
    </div>
  );
}
