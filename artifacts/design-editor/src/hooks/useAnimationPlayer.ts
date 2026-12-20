import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Canvas } from 'fabric';
import { AnimationPlayer, isAnimatableLayer } from '@/lib/animationPlayer';
import type { AnimationApi } from '@/components/animation/AnimationContext';

interface UseAnimationPlayerParams {
  getCanvas: () => Canvas | null;
  designSize: { width: number; height: number };
  pageDuration: number;
  setPageDuration: (seconds: number) => void;
  /** Changing page (or a page action in flight) ends playback. */
  activePageIndex: number;
  busy: boolean;
}

/**
 * Owns the single AnimationPlayer of the editor and exposes it as plain React
 * state. The player never writes to the document: see lib/animationPlayer.ts.
 */
export function useAnimationPlayer({
  getCanvas,
  designSize,
  pageDuration,
  setPageDuration,
  activePageIndex,
  busy,
}: UseAnimationPlayerParams): AnimationApi {
  const getCanvasRef = useRef(getCanvas);
  getCanvasRef.current = getCanvas;
  const sizeRef = useRef(designSize);
  sizeRef.current = designSize;
  const durationRef = useRef(pageDuration);
  durationRef.current = pageDuration;

  const playerRef = useRef<AnimationPlayer | null>(null);
  if (!playerRef.current) {
    playerRef.current = new AnimationPlayer({
      getCanvas: () => getCanvasRef.current(),
      getDesignSize: () => sizeRef.current,
    });
  }
  const player = playerRef.current;

  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, player.getPlaying);

  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => { player.stop(); }, [player, activePageIndex, busy]);

  const playPage = useCallback(() => {
    player.play(null, durationRef.current);
  }, [player]);

  const previewSelection = useCallback(() => {
    const selected = getCanvasRef.current()?.getActiveObjects().filter(isAnimatableLayer) ?? [];
    player.play(selected.length > 0 ? selected : null, durationRef.current);
  }, [player]);

  const stop = useCallback(() => player.stop(), [player]);

  return useMemo(
    () => ({ playing, pageDuration, setPageDuration, playPage, previewSelection, stop }),
    [playing, pageDuration, setPageDuration, playPage, previewSelection, stop],
  );
}
