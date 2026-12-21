import { createContext, useContext } from 'react';
import {
  DEFAULT_PAGE_DURATION,
  type AnimationSection,
  type InAnimation,
  type LoopAnimation,
  type OutAnimation,
} from '@/lib/animation';

/** Live preview transport + the open page's playback length. */
export interface AnimationApi {
  playing: boolean;
  /** Playback length of the open page in seconds. */
  pageDuration: number;
  setPageDuration: (seconds: number) => void;
  /** Play every layer on the open page (from the playhead when the timeline is open). */
  playPage: () => void;
  /** Play the selected layer(s); the whole page when nothing is selected. */
  previewSelection: () => void;
  /** Stop / pause. Without the timeline every layer goes back to rest; with it the paused frame stays. */
  stop: () => void;

  /* ── Keyframe timeline (Animation Phase 3) ── */
  /** The collapsible bottom timeline (desktop) is open. Collapsed by default. */
  timelineOpen: boolean;
  setTimelineOpen: (open: boolean) => void;
  toggleTimeline: () => void;
  /**
   * Tells the player the timeline UI (desktop panel or the mobile Timeline tab)
   * is on screen, so scrubbing works. Returns a function that releases it.
   */
  acquireTimeline: () => () => void;
  /** Playhead position in seconds (a stable snapshot for useSyncExternalStore). */
  getTime: () => number;
  subscribeTime: (listener: () => void) => () => void;
  /** Show the canvas at this moment without touching any layer's resting state. */
  seek: (seconds: number) => void;
  /** Pause and jump the playhead back to 0. */
  stopToStart: () => void;
  /** Effective playback length of the open page in seconds. */
  getLength: () => number;
  /** True while the canvas shows a timeline moment instead of the resting pose. */
  isPreviewingTime: () => boolean;
  /** Show the resting pose (a layer is being edited) until the next scrub or play. */
  suspendPreview: () => void;
  /** An edit that is not a keyframe edit happened: stop previewing so the edit is visible. */
  noteDocumentEdit: () => void;
  /** Call right before committing a keyframe edit so it is not mistaken for another edit. */
  markOwnCommit: () => void;

  /* ── Instant preset mini-preview (Animation Phase 5A) ── */
  /**
   * Plays a quick look at one preset on the selected layer. The settings are
   * only played, never stored: no layer, saved coordinate or undo entry changes.
   */
  previewPreset: (section: AnimationSection, config: InAnimation | LoopAnimation | OutAnimation) => void;
  /** Ends a preset mini-preview right away; the layer is back at rest. */
  stopPresetPreview: () => void;
}

const noopSubscribe = () => () => {};

const IDLE: AnimationApi = {
  playing: false,
  pageDuration: DEFAULT_PAGE_DURATION,
  setPageDuration: () => {},
  playPage: () => {},
  previewSelection: () => {},
  stop: () => {},
  timelineOpen: false,
  setTimelineOpen: () => {},
  toggleTimeline: () => {},
  acquireTimeline: () => () => {},
  getTime: () => 0,
  subscribeTime: noopSubscribe,
  seek: () => {},
  stopToStart: () => {},
  getLength: () => DEFAULT_PAGE_DURATION,
  isPreviewingTime: () => false,
  suspendPreview: () => {},
  noteDocumentEdit: () => {},
  markOwnCommit: () => {},
  previewPreset: () => {},
  stopPresetPreview: () => {},
};

export const AnimationContext = createContext<AnimationApi>(IDLE);

export function useAnimation(): AnimationApi {
  return useContext(AnimationContext);
}
