import { useState } from 'react';
import { Minus, Plus, Ruler } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { MAX_PPMM, MIN_PPMM, saveCalibration, useTrueScale } from '@/lib/trueScale';

export const PILL =
  'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[11px] transition-colors';
export const IDLE = 'border-white/10 bg-white/[0.035] text-muted-foreground hover:border-primary/30 hover:text-primary';
export const ACTIVE = 'border-primary/50 bg-primary/10 text-primary';

export default function CalibrateRuler() {
  const { pxPerMm, calibrated } = useTrueScale();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(pxPerMm);
  const [inches, setInches] = useState(false);
  const change = (v: number) => setDraft(Math.min(MAX_PPMM, Math.max(MIN_PPMM, v)));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setDraft(pxPerMm); setOpen(o); }}>
      <DialogTrigger asChild>
        <button type="button" className={`${PILL} ${IDLE}`} data-testid="calibrate-ruler">
          <Ruler size={13} />Calibrate ruler
        </button>
      </DialogTrigger>
      <DialogContent className="z-[10001] max-w-[100vw] border-cyan-400/25 bg-[#11141A] px-2 sm:max-w-2xl sm:px-6">
        <DialogTitle className="text-sm text-primary">Calibrate ruler</DialogTitle>
        <DialogDescription className="text-xs">
          Hold a real ruler to the screen and adjust until the bar measures {inches ? '2 in' : '50 mm'}.
          {calibrated ? ' Calibrated.' : ' Estimated.'}
        </DialogDescription>
        <div className="overflow-x-auto py-4">
          <div
            className="mx-auto h-8 border-x-2 border-b-2 border-cyan-300 bg-cyan-300/10"
            style={{ width: (inches ? 50.8 : 50) * draft }}
          />
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={`${PILL} ${IDLE}`} onClick={() => change(draft - 0.01)} aria-label="Shorter"><Minus size={13} /></button>
          <input
            type="range" className="min-w-0 flex-1 accent-cyan-300" aria-label="Bar length"
            min={MIN_PPMM} max={MAX_PPMM} step={0.01} value={draft}
            onChange={(e) => change(Number(e.target.value))}
          />
          <button type="button" className={`${PILL} ${IDLE}`} onClick={() => change(draft + 0.01)} aria-label="Longer"><Plus size={13} /></button>
        </div>
        <div className="flex justify-between gap-2">
          <button type="button" className={`${PILL} ${IDLE}`} onClick={() => setInches(!inches)}>
            {inches ? 'Use 50 mm' : 'Use 2 in'}
          </button>
          <button type="button" className={`${PILL} ${ACTIVE}`} onClick={() => { saveCalibration(draft); setOpen(false); }}>
            Save calibration
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
