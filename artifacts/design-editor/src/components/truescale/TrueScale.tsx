import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { CANVAS_UNITS, formatSize } from '@/lib/units';
import { PRESETS, setLock, setOverlay, trueScaleTarget, useTrueScale } from '@/lib/trueScale';
import CalibrateRuler, { ACTIVE, IDLE, PILL } from './CalibrateRuler';

function useReadout() {
  const { state } = useEditor();
  const unit = state.canvasUnit === 'px' ? 'mm' : state.canvasUnit;
  return formatSize(state.canvasSize.width, state.canvasSize.height, unit, state.canvasDpi);
}

/** Toggle pill plus options popover. */
export default function TrueScaleControl({ controller }: { controller: CanvasController }) {
  const { state, dispatch } = useEditor();
  const { pxPerMm, calibrated, lock, overlay } = useTrueScale();
  const size = useReadout();
  const target = trueScaleTarget(state.canvasDpi, pxPerMm);

  const toggle = () => {
    if (lock) return setLock(null);
    controller.setZoomLevel(target.zoom * 100);
    setLock({ zoom: target.zoom, key: target.key });
  };

  return (
    <div className="flex items-center gap-1">
      <button type="button" className={`${PILL} ${lock ? ACTIVE : IDLE}`} aria-pressed={!!lock} onClick={toggle} data-testid="true-scale-toggle">
        1:1 True scale
      </button>
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={`${PILL} ${IDLE} px-2`} aria-label="True scale options"><ChevronDown size={13} /></button>
        </PopoverTrigger>
        <PopoverContent className="z-[10000] w-72 space-y-3 border-cyan-400/20 bg-[#11141A] p-3 text-xs">
          <p className="text-foreground">{size} at {state.canvasDpi} dpi</p>
          <p className={calibrated ? 'text-primary' : 'text-amber-300'}>
            {calibrated ? 'Calibrated' : 'Estimated. Calibrate for accurate size.'}
          </p>
          {target.clamped && <p className="text-amber-300">True size is outside the zoom limits for this dpi.</p>}
          <CalibrateRuler />
          <div>
            <p className="mb-1 text-muted-foreground">Ruler units</p>
            <div className="flex gap-1">
              {CANVAS_UNITS.map((unit) => (
                <button key={unit} type="button" className={`${PILL} ${state.canvasUnit === unit ? ACTIVE : IDLE}`}
                  onClick={() => dispatch({ type: 'SET_CANVAS_UNITS', payload: { unit, dpi: state.canvasDpi } })}>
                  {unit}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 text-muted-foreground">Size check overlay</p>
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" className={`${PILL} ${overlay === p.id ? ACTIVE : IDLE}`}
                  onClick={() => setOverlay(overlay === p.id ? null : p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Mount once in the editor: keeps the lock honest and draws badge + overlay. */
export function TrueScaleHost({ controller }: { controller: CanvasController }) {
  const { state } = useEditor();
  const { pxPerMm, calibrated, lock, overlay } = useTrueScale();
  const size = useReadout();
  const { zoom, key, clamped } = trueScaleTarget(state.canvasDpi, pxPerMm);

  useEffect(() => {
    if (!lock) return;
    if (lock.key !== key) {
      // Recalibrated or dpi changed. Deferred: setZoomLevel uses flushSync.
      queueMicrotask(() => {
        controller.setZoomLevel(zoom * 100);
        setLock({ zoom, key });
      });
    } else if (Math.abs(controller.zoom - lock.zoom) > 0.002) {
      setLock(null); // any manual zoom, pinch or fit wins
    }
  }, [controller, controller.zoom, lock, zoom, key]);

  useEffect(() => () => { setLock(null); setOverlay(null); }, []);

  const preset = PRESETS.find((p) => p.id === overlay);
  return createPortal(
    <>
      {preset && (
        <div aria-hidden="true" className="pointer-events-none fixed left-1/2 top-1/2 z-[45] -translate-x-1/2 -translate-y-1/2 border border-dashed border-cyan-300"
          style={{ width: preset.w * pxPerMm, height: preset.h * pxPerMm }} />
      )}
      {(lock || preset) && (
        <button type="button" onClick={() => { setLock(null); setOverlay(null); }}
          className={`${PILL} ${ACTIVE} fixed left-1/2 z-[46] -translate-x-1/2 !bg-[#11141A]`}
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 104px)' }} data-testid="true-scale-badge">
          {lock ? `${clamped ? 'Zoom limit' : '1:1'} · ${size}` : preset?.label}
          {!calibrated && ' · estimated'}
          <X size={12} />
        </button>
      )}
    </>,
    document.body,
  );
}
