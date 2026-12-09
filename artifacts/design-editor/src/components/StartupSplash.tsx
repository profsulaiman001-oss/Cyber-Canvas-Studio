import { useEffect, useRef, useState } from 'react';

/**
 * Spiexel animated "S" startup splash (PWA, Capacitor Android, Electron).
 *
 * Uses the existing Spiexel "S" artwork (public/icon.png, extracted to a
 * transparent mark: public/spiexel-s-mark.webp). The mark is cut into three
 * ribbon segments that glide together along the ribbon's own direction, then a
 * #00F5FF -> #0066FF light sweep passes over the finished "S".
 *
 * Performance: only transform + opacity are animated, no backdrop-filter, no
 * blur filters. The overlay is removed from the DOM when dismissed, so it can
 * never intercept canvas input or Android back/gesture navigation afterwards.
 */

export const SPLASH_BG = '#0d1117';
const EXIT_MS = 280;
const MIN_VISIBLE_MS = 1300; // assemble (~0.8s) + sweep (~0.45s)
const MIN_VISIBLE_REDUCED_MS = 500;

const MARK_URL = `${import.meta.env.BASE_URL}spiexel-s-mark.webp`;

const CSS = `
.spx-splash{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:${SPLASH_BG};opacity:1;transition:opacity ${EXIT_MS}ms ease-out;overflow:hidden;-webkit-user-select:none;user-select:none;touch-action:none}
.spx-splash[data-phase="exit"]{opacity:0;pointer-events:none}
.spx-stage{position:relative;width:clamp(200px,52vmin,340px);aspect-ratio:1/1;transition:transform ${EXIT_MS}ms ease-out}
.spx-splash[data-phase="exit"] .spx-stage{transform:scale(1.06)}
.spx-halo{position:absolute;inset:-30%;border-radius:50%;background:radial-gradient(circle,rgba(0,245,255,.22) 0%,rgba(0,102,255,.10) 40%,rgba(0,102,255,0) 68%);opacity:0;will-change:transform,opacity;animation:spx-halo 1.3s ease-out both}
.spx-layer{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;-webkit-user-drag:none}
.spx-piece{opacity:0;will-change:transform,opacity}
.spx-a{clip-path:inset(0 0 54.3% 0);animation:spx-a .62s cubic-bezier(.22,1,.36,1) .05s both,spx-off 1ms linear .82s forwards}
.spx-b{clip-path:inset(44.9% 0 34.2% 0);animation:spx-b .55s cubic-bezier(.22,1,.36,1) .25s both,spx-off 1ms linear .82s forwards}
.spx-c{clip-path:inset(65.0% 0 0 0);animation:spx-c .62s cubic-bezier(.22,1,.36,1) .13s both,spx-off 1ms linear .82s forwards}
.spx-full{opacity:0;animation:spx-on 1ms linear .82s forwards}
.spx-sweep{position:absolute;inset:0;overflow:hidden;opacity:0;-webkit-mask:url(${MARK_URL}) center/contain no-repeat;mask:url(${MARK_URL}) center/contain no-repeat;animation:spx-on 1ms linear .82s forwards}
.spx-band{position:absolute;top:-10%;bottom:-10%;left:0;width:55%;background:linear-gradient(100deg,rgba(0,245,255,0) 0%,rgba(0,245,255,.95) 40%,rgba(0,102,255,.9) 60%,rgba(0,102,255,0) 100%);transform:translate3d(-110%,0,0);will-change:transform;animation:spx-band .45s cubic-bezier(.4,0,.2,1) .82s both}
@keyframes spx-a{from{opacity:0;transform:translate3d(30%,-15%,0)}to{opacity:1;transform:translate3d(0,0,0)}}
@keyframes spx-c{from{opacity:0;transform:translate3d(-30%,15%,0)}to{opacity:1;transform:translate3d(0,0,0)}}
@keyframes spx-b{from{opacity:0;transform:scale(.86)}to{opacity:1;transform:scale(1)}}
@keyframes spx-off{to{opacity:0}}
@keyframes spx-on{to{opacity:1}}
@keyframes spx-band{from{transform:translate3d(-110%,0,0)}to{transform:translate3d(200%,0,0)}}
@keyframes spx-halo{0%{opacity:0;transform:scale(.85)}60%{opacity:.75;transform:scale(1)}72%{opacity:1}100%{opacity:.8;transform:scale(1.03)}}
@media (prefers-reduced-motion:reduce){
  .spx-piece,.spx-sweep{display:none}
  .spx-full{opacity:0;animation:spx-on .2s linear both}
  .spx-halo{animation:spx-on .2s linear both}
}
`;

export interface StartupSplashProps {
  /** Set to true once the app has mounted and painted. */
  ready: boolean;
  /** Called after the exit fade; the host should unmount the splash here. */
  onDone?: () => void;
}

export default function StartupSplash({ ready, onDone }: StartupSplashProps) {
  const [phase, setPhase] = useState<'show' | 'exit'>('show');
  const startedAt = useRef(performance.now());
  const reduced = useRef(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    if (!ready) return;
    const minMs = reduced.current ? MIN_VISIBLE_REDUCED_MS : MIN_VISIBLE_MS;
    const wait = Math.max(0, minMs - (performance.now() - startedAt.current));
    const t = window.setTimeout(() => setPhase('exit'), wait);
    return () => window.clearTimeout(t);
  }, [ready]);

  useEffect(() => {
    if (phase !== 'exit') return;
    const t = window.setTimeout(() => onDone?.(), EXIT_MS + 40);
    return () => window.clearTimeout(t);
  }, [phase, onDone]);

  return (
    <div className="spx-splash" data-phase={phase} role="status" aria-label="Loading Spiexel">
      <style>{CSS}</style>
      <div className="spx-stage">
        <div className="spx-halo" />
        <img className="spx-layer spx-piece spx-a" src={MARK_URL} alt="" draggable={false} decoding="async" />
        <img className="spx-layer spx-piece spx-b" src={MARK_URL} alt="" draggable={false} decoding="async" />
        <img className="spx-layer spx-piece spx-c" src={MARK_URL} alt="" draggable={false} decoding="async" />
        <img className="spx-layer spx-full" src={MARK_URL} alt="Spiexel" draggable={false} decoding="async" />
        <div className="spx-sweep" aria-hidden="true">
          <div className="spx-band" />
        </div>
      </div>
    </div>
  );
}
