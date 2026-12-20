import { Clock, Pause, Play } from 'lucide-react';
import { useAnimation } from '@/components/animation/AnimationContext';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const ACCENT = '#00F5FF';

/**
 * Compact Play / Pause + page duration readout + Timeline toggle for the desktop pages bar.
 * Pressing it plays every layer animation on the open page; pausing (or
 * touching the canvas) puts every layer straight back at rest.
 */
export default function PagePlayback() {
  const { playing, pageDuration, playPage, stop, timelineOpen, toggleTimeline } = useAnimation();
  const label = playing ? 'Pause animation' : 'Play animation';
  return (
    <div className="flex items-center gap-1.5" data-testid="page-playback">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={playing ? stop : playPage}
            aria-label={label}
            aria-pressed={playing}
            data-testid="page-play-toggle"
            className="flex h-6 w-6 items-center justify-center rounded-md border transition-colors hover:bg-white/[0.08]"
            style={{
              color: playing ? ACCENT : '#cbd5e1',
              borderColor: playing ? 'rgba(0,245,255,0.55)' : 'rgba(255,255,255,0.12)',
              background: playing ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.04)',
            }}
          >
            {playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      <span className="font-mono text-[10px] text-slate-400" data-testid="page-duration-readout">
        {pageDuration.toFixed(1)}s
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={toggleTimeline}
            aria-label={timelineOpen ? 'Hide timeline' : 'Show timeline'}
            aria-pressed={timelineOpen}
            data-testid="page-timeline-toggle"
            className="flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] transition-colors hover:bg-white/[0.08]"
            style={{
              color: timelineOpen ? ACCENT : '#cbd5e1',
              borderColor: timelineOpen ? 'rgba(0,245,255,0.55)' : 'rgba(255,255,255,0.12)',
              background: timelineOpen ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.04)',
            }}
          >
            <Clock size={11} />
            Timeline
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">{timelineOpen ? 'Hide timeline' : 'Show timeline'}</TooltipContent>
      </Tooltip>
    </div>
  );
}
