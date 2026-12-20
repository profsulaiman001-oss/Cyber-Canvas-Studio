import { useEffect } from 'react';
import { Pause, Play, Plus, SkipBack, Trash2 } from 'lucide-react';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { Slider } from '@/components/ui/slider';
import { EASINGS } from '@/lib/animation';
import { formatTime, useTimelineEditing } from '@/components/animation/useTimelineEditing';
import { LayerTypeIcon } from '@/components/animation/LayerTypeIcon';
import { MobileAudioSection, useAudioTrack } from '@/components/animation/AudioTrackControls';

const ACCENT = '#00F5FF';

function MiniDiamond({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="block h-[9px] w-[9px] rotate-45"
      style={{
        background: selected ? ACCENT : '#11141A',
        border: `1px solid ${selected ? ACCENT : 'rgba(0,245,255,0.6)'}`,
        boxShadow: selected ? '0 0 8px rgba(0,245,255,0.75)' : 'none',
      }}
    />
  );
}

/**
 * Simplified Timeline for touch screens, shown as a tab of the Animation Studio
 * sheet: transport, a playhead scrubber, `Add keyframe` and the layer track list.
 * Keyframes are retimed with a slider here instead of dragged.
 */
export default function MobileTimelineTab({ controller }: { controller: CanvasController }) {
  const edit = useTimelineEditing(controller);
  const { animation, time, duration, layers, selectedLayer, selectedKeyframe } = edit;
  const playing = animation.playing;
  const audioTrack = useAudioTrack();

  // The player allows scrubbing only while a timeline is on screen.
  useEffect(() => animation.acquireTimeline(), [animation.acquireTimeline]);

  const retime = (seconds: number) => {
    if (!selectedLayer || !selectedKeyframe) return;
    const next = edit.moveKeyframe(selectedLayer, selectedKeyframe.id, seconds);
    animation.seek(next);
  };

  const shown = selectedLayer ?? edit.activeLayer;

  return (
    <div className="space-y-3" data-testid="mobile-timeline">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={playing ? animation.stop : animation.playPage}
          disabled={!edit.hasMotion && !playing && !audioTrack?.buffer}
          aria-label={playing ? 'Pause' : 'Play'}
          data-testid="mobile-timeline-play"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-primary transition-colors hover:bg-primary/10 disabled:opacity-40"
        >
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
        <button
          type="button"
          onClick={animation.stopToStart}
          aria-label="Stop and jump to start"
          data-testid="mobile-timeline-stop"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.1]"
        >
          <SkipBack size={14} fill="currentColor" />
        </button>
        <span className="min-w-0 flex-1 font-mono text-[11px] text-slate-400">
          <span style={{ color: ACCENT }}>{time.toFixed(2)}s</span> / {duration.toFixed(2)}s
        </span>
        <button
          type="button"
          onClick={() => edit.addKeyframe()}
          disabled={!edit.canAdd}
          data-testid="mobile-timeline-add-keyframe"
          className="flex h-9 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition-colors hover:bg-[#00F5FF]/10 disabled:opacity-40"
          style={{ color: ACCENT, borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.05)' }}
        >
          <Plus size={12} />
          Add keyframe
        </button>
      </div>

      <div className="space-y-1.5">
        <Slider
          min={0}
          max={duration}
          step={0.01}
          value={[Math.min(duration, time)]}
          onValueChange={([value]) => animation.seek(value)}
          aria-label="Timeline playhead"
          data-testid="mobile-timeline-scrubber"
        />
        {/* Keyframe markers of the layer being edited, aligned under the scrubber. */}
        <div className="relative mx-2 h-3.5">
          {shown && shown.keyframes.map((frame) => {
            const selected = selectedKeyframe?.id === frame.id;
            return (
              <button
                key={frame.id}
                type="button"
                onClick={() => edit.selectKeyframe(shown, frame.id, frame.time)}
                aria-label={`Keyframe at ${formatTime(frame.time)}`}
                aria-pressed={selected}
                className="absolute top-0 flex h-3.5 w-6 -translate-x-1/2 items-center justify-center"
                style={{ left: `${Math.min(100, (frame.time / duration) * 100)}%` }}
              >
                <MiniDiamond selected={selected} />
              </button>
            );
          })}
        </div>
      </div>

      {selectedKeyframe && selectedLayer && (
        <div className="space-y-2 rounded-lg border border-white/10 bg-white/[0.03] p-2.5" data-testid="mobile-timeline-keyframe-editor">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-primary">Keyframe at {formatTime(selectedKeyframe.time)}</span>
            <button
              type="button"
              onClick={edit.deleteKeyframe}
              aria-label="Delete keyframe"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-[#ff6b6b] hover:bg-white/[0.08]"
            >
              <Trash2 size={13} />
            </button>
          </div>
          <Slider
            min={0}
            max={duration}
            step={0.01}
            value={[selectedKeyframe.time]}
            onValueChange={([value]) => retime(value)}
            onValueCommit={() => edit.commit()}
            aria-label="Keyframe time"
          />
          <div className="grid grid-cols-4 gap-1.5">
            {EASINGS.map((easing) => {
              const on = (selectedKeyframe.easing ?? 'easeInOut') === easing.id;
              return (
                <button
                  key={easing.id}
                  type="button"
                  onClick={() => edit.setEasing(easing.id)}
                  aria-pressed={on}
                  className={`h-7 min-w-0 truncate rounded-full border px-1 text-[10px] transition-colors ${
                    on
                      ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]'
                      : 'border-white/10 bg-white/[0.03] text-slate-300'
                  }`}
                >
                  {easing.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-1" role="list" aria-label="Layer tracks">
        {layers.length === 0 && <div className="py-2 text-[11px] text-slate-500">Add a layer to start keyframing.</div>}
        {layers.map((layer) => {
          const isActive = edit.activeLayer?.uid === layer.uid;
          return (
            <button
              key={layer.uid}
              type="button"
              role="listitem"
              onClick={() => edit.selectLayer(layer)}
              className="flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-left"
              style={{
                color: isActive ? ACCENT : '#cbd5e1',
                borderColor: isActive ? 'rgba(0,245,255,0.45)' : 'rgba(255,255,255,0.08)',
                background: isActive ? 'rgba(0,245,255,0.06)' : 'rgba(255,255,255,0.02)',
              }}
              data-testid="mobile-timeline-track"
            >
              <LayerTypeIcon type={layer.type} size={13} />
              <span className="min-w-0 flex-1 truncate text-[11px]">{layer.name}</span>
              {layer.keyframes.length > 0 && (
                <span className="flex items-center gap-1 font-mono text-[10px] text-slate-400">
                  <MiniDiamond selected={false} />
                  {layer.keyframes.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <MobileAudioSection duration={duration} time={time} />
    </div>
  );
}
