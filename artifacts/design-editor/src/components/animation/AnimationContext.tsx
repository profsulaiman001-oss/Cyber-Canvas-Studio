import { createContext, useContext } from 'react';
import { DEFAULT_PAGE_DURATION } from '@/lib/animation';

/** Live preview transport + the open page's playback length. */
export interface AnimationApi {
  playing: boolean;
  /** Playback length of the open page in seconds. */
  pageDuration: number;
  setPageDuration: (seconds: number) => void;
  /** Play every layer on the open page. */
  playPage: () => void;
  /** Play the selected layer(s); the whole page when nothing is selected. */
  previewSelection: () => void;
  /** Stop and put every layer back at rest. */
  stop: () => void;
}

const IDLE: AnimationApi = {
  playing: false,
  pageDuration: DEFAULT_PAGE_DURATION,
  setPageDuration: () => {},
  playPage: () => {},
  previewSelection: () => {},
  stop: () => {},
};

export const AnimationContext = createContext<AnimationApi>(IDLE);

export function useAnimation(): AnimationApi {
  return useContext(AnimationContext);
}
