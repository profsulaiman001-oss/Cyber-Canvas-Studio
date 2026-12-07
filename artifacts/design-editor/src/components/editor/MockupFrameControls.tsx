import { useRef, useState } from 'react';
import { ImageOff, ImagePlus, RotateCcw } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import DockableTray from '@/components/layout/DockableTray';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { MOCKUP_MAX_SCALE, MOCKUP_MIN_SCALE, type MockupFit } from '@/lib/mockupFrames';

interface MockupFrameControlsProps {
  controller: CanvasController;
}

const ACCENT = '#00F5FF';

/**
 * Contextual controls for a selected mockup frame: place / replace image,
 * Cover / Contain, scale + offset, clear. Mobile: floating capsule above the
 * bottom toolbar. Desktop: flows inside the right dock (DockableTray).
 * The file picker is a plain <input type="file">, which works in browsers and
 * in the Capacitor Android WebView (same mechanism as image import).
 */
export default function MockupFrameControls({ controller }: MockupFrameControlsProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const bump = () => setTick((n) => n + 1);

  const info = controller.getMockupInfo();
  if (!info) return null;

  const live = (patch: Parameters<typeof controller.updateMockupImageLayout>[0]) => {
    controller.updateMockupImageLayout(patch, false);
    bump();
  };
  const commit = () => { controller.commitChange(); bump(); };
  const setFit = (fit: MockupFit) => { controller.updateMockupImageLayout({ fit }, true); bump(); };

  const onFile = async (file: File) => {
    setBusy(true);
    try { await controller.placeMockupImageFromFile(file); } finally { setBusy(false); bump(); }
  };

  const sliderRow = (label: string, value: number, min: number, max: number, onChange: (v: number) => void, unit: string, testId: string) => (
    <div className="flex items-center gap-2">
      <span className="w-9 shrink-0 text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <Slider
        min={min} max={max} step={1}
        value={[Math.round(value)]}
        onValueChange={([v]) => onChange(v)}
        onValueCommit={commit}
        className="min-w-0 flex-1 py-1"
        aria-label={label}
        data-testid={testId}
      />
      <span className="min-w-[42px] shrink-0 text-right font-mono text-[10px] text-primary">{Math.round(value)}{unit}</span>
    </div>
  );

  const btn = 'flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors disabled:opacity-40';

  return (
    <DockableTray
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="mockup-controls"
    >
      <div
        className="flex w-full flex-col gap-2 rounded-2xl border px-2.5 py-2.5"
        style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className={`${btn} min-w-0 flex-1`}
            style={{ color: ACCENT, background: 'rgba(0,245,255,0.12)', borderColor: 'rgba(0,245,255,0.45)', touchAction: 'manipulation' }}
            data-testid="mockup-place-image"
          >
            <ImagePlus size={14} aria-hidden="true" />
            <span className="truncate">{info.hasImage ? 'Replace Image' : 'Place Image'}</span>
          </button>
          <button
            type="button"
            disabled={!info.hasImage}
            onClick={() => { controller.clearMockupFrameImage(); bump(); }}
            className={btn}
            style={{ color: '#e5e7eb', background: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.1)', touchAction: 'manipulation' }}
            aria-label="Clear image from frame"
            data-testid="mockup-clear-image"
          >
            <ImageOff size={14} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>

        {info.hasImage ? (
          <>
            <div role="radiogroup" aria-label="Image fit" className="flex gap-1.5">
              {(['cover', 'contain'] as MockupFit[]).map((fit) => {
                const active = info.fit === fit;
                return (
                  <button
                    key={fit}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setFit(fit)}
                    className={`${btn} flex-1 capitalize`}
                    style={{
                      color: active ? ACCENT : '#9ca3af',
                      background: active ? 'rgba(0,245,255,0.12)' : 'rgba(255,255,255,0.04)',
                      borderColor: active ? 'rgba(0,245,255,0.55)' : 'rgba(255,255,255,0.08)',
                      touchAction: 'manipulation',
                    }}
                    data-testid={`mockup-fit-${fit}`}
                  >
                    {fit}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => { controller.updateMockupImageLayout({ scale: 1, offsetX: 0, offsetY: 0 }, true); bump(); }}
                className={btn}
                style={{ color: '#9ca3af', background: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.08)', touchAction: 'manipulation' }}
                aria-label="Reset scale and offset"
                title="Reset scale and offset"
                data-testid="mockup-reset-layout"
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
            </div>
            {sliderRow('Scale', info.scale * 100, MOCKUP_MIN_SCALE * 100, MOCKUP_MAX_SCALE * 100, (v) => live({ scale: v / 100 }), '%', 'mockup-scale')}
            {sliderRow('X', info.offsetX, -100, 100, (v) => live({ offsetX: v }), '', 'mockup-offset-x')}
            {sliderRow('Y', info.offsetY, -100, 100, (v) => live({ offsetY: v }), '', 'mockup-offset-y')}
          </>
        ) : (
          <p className="px-1 text-[10px] leading-snug text-muted-foreground">
            Tap Place Image, or drag a photo from the canvas onto this frame.
          </p>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void onFile(file);
        }}
      />
    </DockableTray>
  );
}
