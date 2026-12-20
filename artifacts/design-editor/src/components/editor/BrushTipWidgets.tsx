import { useEffect, useRef } from 'react';
import { buildTipSprite, getBrushTip, type BrushSymmetry, type BrushTip } from '@/lib/brushTips';

/* ───────── tip stamp preview ───────── */

const THUMB_W = 64;
const THUMB_H = 28;

/** A short stroke stamped with the real tip sprite builder, at the tip's own defaults. */
export function TipStampThumb({ tip, active }: { tip: BrushTip; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = THUMB_W * dpr;
    canvas.height = THUMB_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, THUMB_W, THUMB_H);

    const def = getBrushTip(tip);
    const { feather, spacing, roundness, angle } = def.defaults;
    const diameter = 15;
    const color = active ? '#00F5FF' : '#C9D4E0';
    const sprites = Array.from({ length: def.shape === 'round' ? 1 : 6 }, (_, variant) =>
      buildTipSprite({ shape: def.shape, color, diameter: diameter * dpr, softness: feather / 100, roundness: roundness / 100, variant }));
    const unit = diameter / sprites[0].diameter;
    // Per-dab alpha the same way the engine derives it from spacing.
    ctx.globalAlpha = Math.min(1, 1 - Math.pow(0.12, spacing / 100));

    const step = Math.max(1.2, diameter * (spacing / 100));
    const x0 = 9;
    const x1 = THUMB_W - 9;
    const len = x1 - x0;
    const count = Math.min(220, Math.ceil(len / step) + 1);
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, (i * step) / len);
      const x = x0 + len * t;
      const y = THUMB_H / 2 + Math.sin(t * Math.PI * 2) * 5.5;
      const sprite = sprites[i % sprites.length];
      const half = (sprite.side * unit) / 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.drawImage(sprite.canvas, -half, -half, half * 2, half * 2);
      ctx.restore();
    }
  }, [tip, active]);

  return <canvas ref={ref} style={{ width: THUMB_W, height: THUMB_H }} className="block" aria-hidden="true" />;
}

/* ───────── angle & roundness dial ───────── */

const DIAL = 96;
const CENTER = DIAL / 2;
const RING = 44;
/** Radius of the tip ellipse's long axis. */
const TIP_R = 30;
const ARROW_R = 42;

type DragTarget = 'angle' | 'round';

export function TipDial({
  angle,
  roundness,
  onAngleChange,
  onRoundnessChange,
}: {
  angle: number;
  roundness: number;
  onAngleChange: (angle: number) => void;
  onRoundnessChange: (roundness: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<DragTarget | null>(null);

  const rad = (angle * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const ry = TIP_R * (roundness / 100);
  const arrowX = CENTER + ux * ARROW_R;
  const arrowY = CENTER + uy * ARROW_R;
  // Roundness handles sit on the ellipse's minor axis.
  const h1 = { x: CENTER - uy * ry, y: CENTER + ux * ry };
  const h2 = { x: CENTER + uy * ry, y: CENTER - ux * ry };

  const toLocal = (event: React.PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * DIAL - CENTER,
      y: ((event.clientY - rect.top) / rect.height) * DIAL - CENTER,
    };
  };

  const apply = (target: DragTarget, p: { x: number; y: number }, snap: boolean) => {
    if (target === 'angle') {
      if (Math.hypot(p.x, p.y) < 4) return;
      let deg = (Math.atan2(p.y, p.x) * 180) / Math.PI;
      if (snap) deg = Math.round(deg / 15) * 15;
      onAngleChange(((deg % 360) + 360) % 360);
    } else {
      // Distance from the long axis, as a share of the tip radius.
      const across = Math.abs(-uy * p.x + ux * p.y);
      onRoundnessChange(Math.max(10, Math.min(100, Math.round((across / TIP_R) * 100))));
    }
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const p = toLocal(event);
    const near = (x: number, y: number) => Math.hypot(p.x + CENTER - x, p.y + CENTER - y);
    const dRound = Math.min(near(h1.x, h1.y), near(h2.x, h2.y));
    const dArrow = near(arrowX, arrowY);
    // Roundness handles win only when clearly closer; otherwise the arrow takes the drag.
    const target: DragTarget = dRound < 11 && dRound < dArrow ? 'round' : 'angle';
    drag.current = target;
    event.currentTarget.setPointerCapture(event.pointerId);
    apply(target, p, event.shiftKey);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return;
    apply(drag.current, toLocal(event), event.shiftKey);
  };

  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 15 : 1;
    if (event.key === 'ArrowRight') onAngleChange(((angle + step) % 360 + 360) % 360);
    else if (event.key === 'ArrowLeft') onAngleChange(((angle - step) % 360 + 360) % 360);
    else if (event.key === 'ArrowUp') onRoundnessChange(Math.min(100, roundness + step));
    else if (event.key === 'ArrowDown') onRoundnessChange(Math.max(10, roundness - step));
    else return;
    event.preventDefault();
  };

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${DIAL} ${DIAL}`}
      width={DIAL}
      height={DIAL}
      className="shrink-0 cursor-pointer touch-none select-none rounded-full outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      tabIndex={0}
      role="group"
      aria-label={`Tip angle ${Math.round(angle)} degrees, roundness ${Math.round(roundness)} percent`}
      data-testid="brush-tip-dial"
    >
      <circle cx={CENTER} cy={CENTER} r={RING} fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.14)" />
      {/* Crosshair tick marks every 90° */}
      <g stroke="rgba(255,255,255,0.12)" strokeWidth="1">
        <line x1={CENTER} y1={CENTER - RING} x2={CENTER} y2={CENTER - RING + 4} />
        <line x1={CENTER} y1={CENTER + RING} x2={CENTER} y2={CENTER + RING - 4} />
        <line x1={CENTER - RING} y1={CENTER} x2={CENTER - RING + 4} y2={CENTER} />
        <line x1={CENTER + RING} y1={CENTER} x2={CENTER + RING - 4} y2={CENTER} />
      </g>
      {/* Live tip shape */}
      <ellipse
        cx={CENTER}
        cy={CENTER}
        rx={TIP_R}
        ry={ry}
        transform={`rotate(${angle} ${CENTER} ${CENTER})`}
        fill="rgba(0,245,255,0.16)"
        stroke="#00F5FF"
        strokeWidth="1.25"
      />
      {/* Angle arrow */}
      <line x1={CENTER} y1={CENTER} x2={arrowX} y2={arrowY} stroke="rgba(0,245,255,0.55)" strokeWidth="1.25" />
      <g transform={`translate(${arrowX} ${arrowY}) rotate(${angle})`}>
        <path d="M 3 0 L -4 -4.5 L -4 4.5 Z" fill="#00F5FF" />
      </g>
      {/* Roundness handles */}
      {[h1, h2].map((h, i) => (
        <circle key={i} cx={h.x} cy={h.y} r="3.6" fill="#11141A" stroke="#00F5FF" strokeWidth="1.5" />
      ))}
      <circle cx={CENTER} cy={CENTER} r="1.5" fill="#00F5FF" />
    </svg>
  );
}

/* ───────── symmetry icons ───────── */

/** Tiny glyph: a square with the active centerline(s) drawn through it. */
export function SymmetryIcon({ mode, size = 15 }: { mode: BrushSymmetry; size?: number }) {
  const line = { stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.2" opacity={mode === 'off' ? 0.55 : 0.85} />
      {mode === 'off' && <path d="M4.5 11.5 L11.5 4.5" {...line} opacity="0.7" />}
      {/* Horizontal centerline: mirrors top ↔ bottom */}
      {(mode === 'horizontal' || mode === 'quad') && <path d="M1 8 H15" {...line} strokeDasharray="1.6 2" />}
      {/* Vertical centerline: mirrors left ↔ right */}
      {(mode === 'vertical' || mode === 'quad') && <path d="M8 1 V15" {...line} strokeDasharray="1.6 2" />}
    </svg>
  );
}
