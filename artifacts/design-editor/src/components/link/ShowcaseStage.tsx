import { useEffect, useRef, type MutableRefObject } from 'react';

export interface Laser { x: number; y: number; active: boolean }

export interface Stroke { color: string; width: number; points: number[] }

interface Props { ink: MutableRefObject<Record<number, Stroke[]>>; slide: MutableRefObject<{ index: number }>; src: string; zoom: number; blackout: boolean; laser: MutableRefObject<Laser> }

const TRAIL_MS = 260;

export default function ShowcaseStage({ src, zoom, blackout, laser, ink, slide }: Props) {
  const image = useRef<HTMLImageElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);

  // Drawn outside React: laser packets arrive every frame.
  useEffect(() => {
    let frame = 0;
    let alpha = 0;
    let trail: { x: number; y: number; t: number }[] = [];
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const c = overlay.current;
      const box = image.current?.getBoundingClientRect();
      const g = c?.getContext('2d');
      if (!c || !g || !box) return;
      if (c.width !== window.innerWidth || c.height !== window.innerHeight) {
        c.width = window.innerWidth;
        c.height = window.innerHeight;
      }
      g.clearRect(0, 0, c.width, c.height);
      const { x, y, active } = laser.current;
      alpha = active ? 1 : Math.max(0, alpha - 0.08);
      if (active) trail.push({ x, y, t: now });
      trail = trail.filter((p) => now - p.t < TRAIL_MS);
      // Ink uses the same box; width is a fraction of the slide width.
      g.globalAlpha = 1;
      g.lineCap = g.lineJoin = 'round';
      for (const s of ink.current[slide.current.index] ?? []) {
        g.strokeStyle = s.color;
        g.lineWidth = s.width * box.width;
        g.beginPath();
        g.moveTo(box.left + s.points[0] * box.width, box.top + s.points[1] * box.height);
        for (let i = 2; i < s.points.length; i += 2) g.lineTo(box.left + s.points[i] * box.width, box.top + s.points[i + 1] * box.height);
        g.stroke();
      }
      if (!alpha) return;
      // Normalized slide coordinates -> the slide's on-screen box (zoom included).
      const px = (n: number) => box.left + n * box.width;
      const py = (n: number) => box.top + n * box.height;
      g.strokeStyle = '#00e5ff';
      g.lineCap = 'round';
      for (let i = 1; i < trail.length; i += 1) {
        const life = 1 - (now - trail[i].t) / TRAIL_MS;
        g.globalAlpha = life * 0.6 * alpha;
        g.lineWidth = 2 + life * 6;
        g.beginPath();
        g.moveTo(px(trail[i - 1].x), py(trail[i - 1].y));
        g.lineTo(px(trail[i].x), py(trail[i].y));
        g.stroke();
      }
      g.globalAlpha = alpha;
      g.shadowColor = g.fillStyle = '#00e5ff';
      g.shadowBlur = 22;
      g.beginPath();
      g.arc(px(x), py(y), 8, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = '#eaffff';
      g.beginPath();
      g.arc(px(x), py(y), 3, 0, Math.PI * 2);
      g.fill();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [laser, ink, slide]);

  return (
    <div className="pointer-events-auto fixed inset-0 z-[2147483000] flex cursor-none items-center justify-center overflow-hidden bg-[#07090D]" data-testid="showcase-stage">
      <img ref={image} src={src} alt="Current slide" draggable={false}
        className="shrink-0 transition-transform duration-200"
        style={{ transform: `scale(${zoom})`, maxWidth: '100%', maxHeight: '100%' }} />
      <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0 bg-[#07090D] transition-opacity duration-500" style={{ opacity: blackout ? 1 : 0 }} />
    </div>
  );
}
