import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Canvas } from 'fabric';
import { buildMiniPreview, isTextLayer, isTextPreset, type AnimationSection, type InAnimation, type LoopAnimation, type OutAnimation } from '@/lib/animation';
import { AnimationPlayer, getAnimationLength, isAnimatableLayer } from '@/lib/animationPlayer';
import type { AnimationApi } from '@/components/animation/AnimationContext';
import { WORKSPACE_RESET_EVENT } from '@/lib/workspaceReset';
import { AudioPreview } from '@/lib/audioEngine';
import { audioTrackStore } from '@/lib/audioTrack';

interface UseAnimationPlayerParams {
  getCanvas: () => Canvas | null;
  designSize: { width: number; height: number };
  pageDuration: number;
  setPageDuration: (seconds: number) => void;
  /** Changing page (or a page action in flight) ends playback. */
  activePageIndex: number;
  busy: boolean;
}

/** Edits reported within this window of a keyframe edit are that edit's own history commit. */
const OWN_COMMIT_WINDOW_MS = 1200;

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
  const audioRef = useRef<AudioPreview | null>(null);
  if (!audioRef.current) audioRef.current = new AudioPreview(() => playerRef.current?.getTime() ?? 0);
  const audioPreview = audioRef.current;
  if (!playerRef.current) {
    playerRef.current = new AnimationPlayer({
      getCanvas: () => getCanvasRef.current(),
      getDesignSize: () => sizeRef.current,
      getPageDuration: () => durationRef.current,
      // Optional project audio track (Phase 4A) follows the same transport as the keyframes.
      audio: { hasAudio: audioPreview.hasAudio, start: audioPreview.start, stop: audioPreview.stop },
    });
  }
  const player = playerRef.current;

  useEffect(() => {
    audioPreview.attach();
    return () => audioPreview.dispose();
  }, [audioPreview]);

  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, player.getPlaying);
  const [timelineOpen, setTimelineOpenState] = useState(false);

  // The timeline is on screen when the desktop panel is open or the mobile tab holds a lease.
  const leasesRef = useRef(0);
  const refreshActive = useCallback((panelOpen: boolean) => {
    try {
      player.setTimelineActive(panelOpen || leasesRef.current > 0);
    } catch (error) {
      console.warn('[animation] could not update timeline state', error);
    }
  }, [player]);
  const timelineOpenRef = useRef(false);
  timelineOpenRef.current = timelineOpen;

  useEffect(() => { refreshActive(timelineOpen); }, [refreshActive, timelineOpen]);

  const acquireTimeline = useCallback(() => {
    leasesRef.current += 1;
    refreshActive(timelineOpenRef.current);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      leasesRef.current = Math.max(0, leasesRef.current - 1);
      refreshActive(timelineOpenRef.current);
    };
  }, [refreshActive]);

  // Reset Workspace collapses the timeline back to its default (closed) state.
  useEffect(() => {
    const reset = () => setTimelineOpenState(false);
    window.addEventListener(WORKSPACE_RESET_EVENT, reset);
    return () => window.removeEventListener(WORKSPACE_RESET_EVENT, reset);
  }, []);

  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => { player.reset(); }, [player, activePageIndex, busy]);

  const playPage = useCallback(() => {
    player.play(null, durationRef.current);
  }, [player]);

  const previewSelection = useCallback(() => {
    const selected = getCanvasRef.current()?.getActiveObjects().filter(isAnimatableLayer) ?? [];
    player.play(selected.length > 0 ? selected : null, durationRef.current);
  }, [player]);

  const stop = useCallback(() => player.stop(), [player]);
  const seek = useCallback((seconds: number) => player.seek(seconds), [player]);
  const stopToStart = useCallback(() => {
    player.stop();
    player.seek(0);
  }, [player]);

  const getLength = useCallback(() => {
    const layers = getCanvasRef.current()?.getObjects().filter(isAnimatableLayer) ?? [];
    return getAnimationLength(layers, durationRef.current);
  }, []);

  const isPreviewingTime = useCallback(() => player.isPreviewingTime(), [player]);
  const suspendPreview = useCallback(() => player.suspendPreview(), [player]);

  const ownCommitUntilRef = useRef(0);
  const markOwnCommit = useCallback(() => {
    ownCommitUntilRef.current = performance.now() + OWN_COMMIT_WINDOW_MS;
  }, []);
  const noteDocumentEdit = useCallback(() => {
    if (performance.now() < ownCommitUntilRef.current) return;
    // Changing the audio track (volume, offset, ...) is not a layer edit: keep the shown frame.
    if (performance.now() - audioTrackStore.lastEditAt < 150) return;
    player.suspendPreview();
  }, [player]);

  const previewPreset = useCallback((section: AnimationSection, config: InAnimation | LoopAnimation | OutAnimation) => {
    const mini = buildMiniPreview(section, config);
    if (!mini) {
      player.stopMini();
      return;
    }
    const selected = getCanvasRef.current()?.getActiveObjects().filter(isAnimatableLayer) ?? [];
    // Text presets only ever play on text layers.
    const layers = isTextPreset(config.preset) ? selected.filter(isTextLayer) : selected;
    if (layers.length === 0) {
      player.stopMini();
      return;
    }
    player.playMini(layers, mini.animation, mini.length, mini.pageDuration);
  }, [player]);
  const stopPresetPreview = useCallback(() => player.stopMini(), [player]);

  const setTimelineOpen = useCallback((open: boolean) => setTimelineOpenState(open), []);
  const toggleTimeline = useCallback(() => setTimelineOpenState((open) => !open), []);

  return useMemo(
    () => ({
      playing,
      pageDuration,
      setPageDuration,
      playPage,
      previewSelection,
      stop,
      timelineOpen,
      setTimelineOpen,
      toggleTimeline,
      acquireTimeline,
      getTime: player.getTime,
      subscribeTime: player.subscribeTime,
      seek,
      stopToStart,
      getLength,
      isPreviewingTime,
      suspendPreview,
      noteDocumentEdit,
      markOwnCommit,
      previewPreset,
      stopPresetPreview,
    }),
    [
      playing, pageDuration, setPageDuration, playPage, previewSelection, stop,
      timelineOpen, setTimelineOpen, toggleTimeline, acquireTimeline, player, seek, stopToStart,
      getLength, isPreviewingTime, suspendPreview, noteDocumentEdit, markOwnCommit, previewPreset, stopPresetPreview,
    ],
  );
}
