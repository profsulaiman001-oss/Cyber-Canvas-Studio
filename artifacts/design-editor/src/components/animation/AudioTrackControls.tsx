import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Loader2, Minus, Music, Plus, Volume2, VolumeX, X } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { useToast } from '@/hooks/use-toast';
import { snapKeyframeTime } from '@/lib/animation';
import { AUDIO_ACCEPT, AUDIO_OFFSET_MIN } from '@/lib/audioStored';
import { resumeAudioContext } from '@/lib/audioContext';
import { audioTrackStore, type AudioTrack } from '@/lib/audioTrack';
import { useAnimation } from '@/components/animation/AnimationContext';

const ACCENT = '#00F5FF';

/** The project's optional audio track (Animation Phase 4A). */
export function useAudioTrack(): AudioTrack | null {
  return useSyncExternalStore(audioTrackStore.subscribe, audioTrackStore.getSnapshot, audioTrackStore.getSnapshot);
}

export function formatOffset(value: number): string {
  const seconds = Number.isFinite(value) ? value : 0;
  return `${seconds < 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)}s`;
}

/* ── Picker ─────────────────────────────────────────────────────────── */

/**
 * `+ Audio`: a standard file picker (`.mp3` `.wav` `.m4a` `.ogg`), the same on
 * the web, Electron and Capacitor Android. With a track already loaded it
 * replaces it (a project holds one audio track).
 */
export function AddAudioButton({
  track,
  size,
  testId,
}: {
  track: AudioTrack | null;
  size: 'compact' | 'touch';
  testId: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // picking the same file again must still fire
    if (!file) return;
    setBusy(true);
    try {
      await audioTrackStore.loadFile(file);
    } catch (error) {
      toast({
        title: 'Audio could not be added',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={AUDIO_ACCEPT}
        className="hidden"
        onChange={(event) => { void onPick(event); }}
        data-testid={`${testId}-input`}
      />
      <button
        type="button"
        onClick={() => {
          // The tap is the user gesture browsers require before audio may start.
          void resumeAudioContext();
          inputRef.current?.click();
        }}
        disabled={busy}
        aria-label={track ? 'Replace audio track' : 'Add audio track'}
        title={track ? 'Replace the audio track' : 'Add a music or voice track (.mp3 .wav .m4a .ogg)'}
        data-testid={testId}
        className={`flex shrink-0 items-center gap-1 whitespace-nowrap border font-medium transition-colors hover:bg-[#00F5FF]/10 disabled:pointer-events-none disabled:opacity-50 ${
          size === 'compact' ? 'h-6 rounded-md px-2 text-[11px]' : 'h-8 rounded-lg px-2.5 text-[11px]'
        }`}
        style={{ color: ACCENT, borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.05)' }}
      >
        {busy ? <Loader2 size={11} className="animate-spin" /> : track ? <Music size={11} /> : <Plus size={11} />}
        {busy ? 'Reading…' : track ? 'Replace audio' : 'Audio'}
      </button>
    </>
  );
}

/* ── Small pieces ───────────────────────────────────────────────────── */

const THIN_SLIDER =
  '[&>span:first-child]:h-[3px] [&_[role=slider]]:h-3 [&_[role=slider]]:w-3 [&_[role=slider]]:border-[#00F5FF]/70 [&_[role=slider]]:bg-[#0d1117]';

function MiniButton({
  label, onClick, active, danger, size = 20, children, testId,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  size?: number;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      data-testid={testId}
      className="flex shrink-0 items-center justify-center rounded-md border transition-colors hover:bg-white/[0.08]"
      style={{
        width: size,
        height: size,
        color: danger ? '#ff6b6b' : active ? ACCENT : '#cbd5e1',
        borderColor: active ? 'rgba(0,245,255,0.55)' : 'rgba(255,255,255,0.12)',
        background: active ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.04)',
      }}
    >
      {children}
    </button>
  );
}

function MuteButton({ track, size, testId }: { track: AudioTrack; size?: number; testId?: string }) {
  return (
    <MiniButton
      label={track.muted ? 'Unmute audio' : 'Mute audio'}
      active={track.muted}
      size={size}
      testId={testId}
      onClick={() => audioTrackStore.setMuted(!track.muted)}
    >
      {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
    </MiniButton>
  );
}

function VolumeSlider({ track, testId }: { track: AudioTrack; testId?: string }) {
  const percent = Number.isFinite(track.volume) ? Math.round(track.volume * 100) : 100;
  return (
    <>
      <Slider
        min={0}
        max={100}
        step={1}
        value={[percent]}
        onValueChange={([value]) => audioTrackStore.setVolume(value / 100)}
        aria-label="Audio volume"
        data-testid={testId}
        className={THIN_SLIDER}
      />
      <span className="w-8 shrink-0 text-right font-mono text-[9px] text-slate-400">{percent}%</span>
    </>
  );
}

/** Offset readout with fine nudge buttons. Positive skips into the audio, negative delays it. */
function OffsetControl({ track, big, testId }: { track: AudioTrack; big?: boolean; testId?: string }) {
  const step = (delta: number) => audioTrackStore.setStartOffset(track.startOffset + delta);
  const btn = big ? 26 : 16;
  return (
    <div
      className="flex items-center gap-1"
      onPointerDown={(event) => event.stopPropagation()}
      title="Audio offset. Positive skips into the audio, negative starts it later."
    >
      <MiniButton label="Start audio 0.1 s later" size={btn} onClick={() => step(-0.1)} testId={testId ? `${testId}-later` : undefined}>
        <Minus size={big ? 12 : 9} />
      </MiniButton>
      <button
        type="button"
        onClick={() => audioTrackStore.setStartOffset(0)}
        aria-label="Reset audio offset"
        data-testid={testId ? `${testId}-readout` : undefined}
        className={`min-w-[52px] rounded font-mono ${big ? 'text-[11px]' : 'text-[9px]'}`}
        style={{ color: track.startOffset === 0 ? '#94a3b8' : ACCENT }}
      >
        {formatOffset(track.startOffset)}
      </button>
      <MiniButton label="Start audio 0.1 s earlier" size={btn} onClick={() => step(0.1)} testId={testId ? `${testId}-earlier` : undefined}>
        <Plus size={big ? 12 : 9} />
      </MiniButton>
    </div>
  );
}

/* ── Waveform lane ──────────────────────────────────────────────────── */

/**
 * The audio as it sits on the timeline: a cyan waveform drawn onto one small
 * canvas that is aligned with the ruler. Drag it sideways to line a beat up with
 * an animation (that sets the start offset); tap it to move the playhead.
 */
function AudioLane({
  track, duration, height, time,
}: {
  track: AudioTrack;
  duration: number;
  height: number;
  /** Draws a playhead line (the desktop panel has its own overlay). */
  time?: number;
}) {
  const animation = useAnimation();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const drag = useRef<{ startX: number; startOffset: number; width: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    // Zero / NaN widths (hidden or mid-layout on mobile portrait) are stored as 0 so nothing divides by them.
    const measure = () => {
      const w = el.clientWidth;
      setWidth(Number.isFinite(w) && w > 0 ? w : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Measured on the next frame (one-shot) rather than synchronously inside the mount commit.
    const frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !(width > 0) || !(height > 0)) return;
    try {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const peaks = track.peaks;
    const length = track.buffer?.duration ?? track.duration;
    const offset = Number.isFinite(track.startOffset) ? track.startOffset : 0;
    if (!peaks || peaks.length === 0 || !Number.isFinite(length) || length <= 0 || !(duration > 0)) return;

    // Timeline time t shows audio position t + startOffset.
    const x0 = (-offset / duration) * width;
    const x1 = x0 + (length / duration) * width;
    const from = Math.max(0, x0);
    const to = Math.min(width, x1);
    if (to <= from) return;
    ctx.fillStyle = track.muted ? 'rgba(148,163,184,0.06)' : 'rgba(0,245,255,0.07)';
    ctx.fillRect(from, 1, to - from, height - 2);
    ctx.fillStyle = track.muted ? 'rgba(148,163,184,0.18)' : 'rgba(0,245,255,0.35)';
    ctx.fillRect(from, 1, 1, height - 2);
    if (x1 <= width) ctx.fillRect(x1 - 1, 1, 1, height - 2);

    const mid = height / 2;
    const maxHalf = height / 2 - 3;
    const step = 2;
    ctx.fillStyle = track.muted ? 'rgba(148,163,184,0.45)' : 'rgba(0,245,255,0.9)';
    const last = peaks.length - 1;
    for (let x = Math.floor(from); x < to; x += step) {
      const a0 = ((x / width) * duration + offset) / length;
      const a1 = (((x + step) / width) * duration + offset) / length;
      const i0 = Math.max(0, Math.min(last, Math.floor(a0 * peaks.length)));
      const i1 = Math.max(i0, Math.min(last, Math.floor(a1 * peaks.length)));
      let peak = 0;
      for (let i = i0; i <= i1; i += 1) if (peaks[i] > peak) peak = peaks[i];
      const h = Math.max(1, peak * maxHalf);
      ctx.fillRect(x, mid - h, step - 0.5, h * 2);
    }
    } catch (error) {
      console.warn('[animation] waveform draw failed', error);
    }
  }, [track.peaks, track.buffer, track.startOffset, track.duration, track.muted, duration, width, height]);

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startX: event.clientX,
      startOffset: track.startOffset,
      width: event.currentTarget.getBoundingClientRect().width,
      moved: false,
    };
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    // Dragging the bar right makes the audio start later: the offset goes down.
    const next = d.startOffset - (dx / Math.max(1, d.width)) * duration;
    if (Number.isFinite(next)) audioTrackStore.setStartOffset(next);
  };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (d && !d.moved) {
      const rect = event.currentTarget.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
      animation.seek(snapKeyframeTime(p * duration, duration));
    }
  };

  const status = track.status;
  return (
    <div
      ref={wrapRef}
      className="relative w-full cursor-grab touch-none select-none active:cursor-grabbing"
      style={{ height }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      role="slider"
      aria-label="Audio start offset. Drag sideways to line the audio up with your animation."
      aria-valuemin={AUDIO_OFFSET_MIN}
      aria-valuemax={Math.round(Number.isFinite(track.duration) ? track.duration : 0)}
      aria-valuenow={Number.isFinite(track.startOffset) ? track.startOffset : 0}
      aria-valuetext={formatOffset(track.startOffset)}
      data-testid="audio-lane"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ width: '100%', height }} aria-hidden="true" />
      {status !== 'ready' && (
        <div className="absolute inset-0 flex items-center px-2 text-[10px]" style={{ color: status === 'error' ? '#f87171' : '#94a3b8' }}>
          {status === 'decoding' ? 'Reading audio…' : 'This audio could not be read here. Remove it or add another file.'}
        </div>
      )}
      {time !== undefined && (
        <div
          className="pointer-events-none absolute bottom-0 top-0 w-px"
          style={{
            left: `${Math.min(100, Math.max(0, (time / Math.max(0.01, duration)) * 100))}%`,
            background: ACCENT,
            boxShadow: '0 0 6px rgba(0,245,255,0.6)',
          }}
        />
      )}
    </div>
  );
}

/* ── Desktop row ────────────────────────────────────────────────────── */

/** The dedicated Audio Track row at the bottom of the desktop Timeline. */
export function AudioTimelineRow({
  track, duration, nameCol, rowHeight,
}: {
  track: AudioTrack;
  duration: number;
  nameCol: number;
  rowHeight: number;
}) {
  return (
    <div className="flex" style={{ height: rowHeight }} data-testid="timeline-audio-row">
      <div
        className="flex shrink-0 flex-col justify-center gap-1 border-b border-r border-white/[0.06] px-2"
        style={{ width: nameCol }}
      >
        <div className="flex min-w-0 items-center gap-1">
          <Music size={11} className="shrink-0" style={{ color: ACCENT }} />
          <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200" title={track.name} data-testid="timeline-audio-name">
            {track.name}
          </span>
          <MuteButton track={track} size={18} testId="timeline-audio-mute" />
          <MiniButton label="Remove audio" danger size={18} onClick={() => audioTrackStore.remove()} testId="timeline-audio-remove">
            <X size={11} />
          </MiniButton>
        </div>
        <div className="flex items-center gap-1.5">
          <VolumeSlider track={track} testId="timeline-audio-volume" />
        </div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden border-b border-white/[0.06]">
        <AudioLane track={track} duration={duration} height={rowHeight - 1} />
        <div className="absolute right-1 top-0.5 z-10 rounded-md border border-white/10 bg-[#0d1117]/85 px-1 py-px">
          <OffsetControl track={track} testId="timeline-audio-offset" />
        </div>
      </div>
    </div>
  );
}

/* ── Mobile section ─────────────────────────────────────────────────── */

/** The audio track inside the mobile Timeline tab of the Animation Studio sheet. */
export function MobileAudioSection({ duration, time }: { duration: number; time: number }) {
  const track = useAudioTrack();
  const offsetMax = track && Number.isFinite(track.duration) ? Math.max(15, Math.min(120, Math.ceil(track.duration))) : 15;

  return (
    <div className="space-y-2" data-testid="mobile-timeline-audio">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-slate-300">Audio</span>
        <AddAudioButton track={track} size="touch" testId="mobile-timeline-add-audio" />
      </div>

      {!track && <div className="text-[11px] text-slate-500">Add music or a voice-over (.mp3, .wav, .m4a, .ogg) to play along with your animation.</div>}

      {track && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-white/[0.03] p-2.5" data-testid="mobile-timeline-audio-card">
          <div className="flex items-center gap-2">
            <Music size={13} className="shrink-0" style={{ color: ACCENT }} />
            <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200" title={track.name}>{track.name}</span>
            <MuteButton track={track} size={28} testId="mobile-timeline-audio-mute" />
            <MiniButton label="Remove audio" danger size={28} onClick={() => audioTrackStore.remove()} testId="mobile-timeline-audio-remove">
              <X size={13} />
            </MiniButton>
          </div>

          <div className="overflow-hidden rounded-md border border-white/[0.06]">
            <AudioLane track={track} duration={duration} height={44} time={time} />
          </div>

          <div className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-[10px] text-slate-400">Volume</span>
            <VolumeSlider track={track} testId="mobile-timeline-audio-volume" />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-slate-400">Start offset</span>
              <OffsetControl track={track} big testId="mobile-timeline-audio-offset" />
            </div>
            <Slider
              min={AUDIO_OFFSET_MIN}
              max={offsetMax}
              step={0.05}
              value={[Math.min(offsetMax, Math.max(AUDIO_OFFSET_MIN, Number.isFinite(track.startOffset) ? track.startOffset : 0))]}
              onValueChange={([value]) => audioTrackStore.setStartOffset(value)}
              aria-label="Audio start offset"
              data-testid="mobile-timeline-audio-offset-slider"
              className={THIN_SLIDER}
            />
          </div>
        </div>
      )}
    </div>
  );
}
