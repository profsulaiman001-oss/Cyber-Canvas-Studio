import { useCallback, useEffect, useRef, useState } from 'react';
import type { FabricObject } from 'fabric';
import { useEditor } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  PerspectiveSession,
  isPerspectiveEligible,
  type PerspectiveUiState,
} from '@/lib/perspectiveSession';
import type { PerspectiveAdjust, PerspectiveMode } from '@/lib/perspectiveMath';

/** Tools that take over the canvas pointer; Pan / Zoom / Select may coexist with the cage. */
const INTERRUPTING_TOOLS = ['pen', 'brush', '3d'];

export type PerspectiveAvailability = 'ready' | 'no-selection' | 'unsupported' | 'failed';

export interface PerspectiveTool {
  availability: PerspectiveAvailability;
  ui: PerspectiveUiState | null;
  setMode: (mode: PerspectiveMode) => void;
  setAdjust: (patch: Partial<PerspectiveAdjust>) => void;
  settle: () => void;
  setGrid: (on: boolean) => void;
  setGridDivisions: (n: number) => void;
  reset: () => void;
  apply: () => Promise<void>;
  cancel: () => void;
  /**
   * Emergency exit used by the error boundary and every guard: tears the
   * session down, restores the original object, closes the panel.
   */
  fail: (message?: string) => void;
}

/**
 * Owns the Perspective session lifecycle at editor level, so the same session
 * (and panel state) works whether the panel is drawn in the desktop dock or in
 * the mobile tray. The cage exists only while the Perspective panel is open,
 * one eligible object is selected, no blocking dialog is open and no
 * pointer-owning tool (pen / brush / 3D) is active.
 *
 * Safety rules (these are what keep the editor from ever going black):
 *  - the heavy snapshot is taken AFTER the panel has painted (or on the first
 *    control interaction, if that comes sooner), never inside React's commit
 *    phase, so the panel itself opens with no loading state;
 *  - every session call is wrapped: an exception ends the session, restores the
 *    original object and closes the panel instead of unmounting the editor;
 *  - a failed start is remembered per object so it can never retry in a loop.
 */
export function usePerspectiveTool(controller: CanvasController, suspended: boolean): PerspectiveTool {
  const { state, dispatch } = useEditor();
  const { toast } = useToast();
  const [ui, setUi] = useState<PerspectiveUiState | null>(null);
  const [failedTarget, setFailedTarget] = useState<FabricObject | null>(null);
  const sessionRef = useRef<PerspectiveSession | null>(null);
  /** Starts the pending session right away; set while a start is scheduled. */
  const startNowRef = useRef<(() => void) | null>(null);
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const panelOpen = state.activePanel === 'perspective';
  const interrupted = INTERRUPTING_TOOLS.includes(state.activeTool);
  const selected = controller.selectedObject;
  const eligible = isPerspectiveEligible(selected);
  const failed = !!selected && failedTarget === selected;
  const wantActive = panelOpen && !suspended && !interrupted && eligible && !failed;

  const notify = useCallback((description: string) => {
    try {
      toastRef.current({ title: 'Perspective', description, variant: 'destructive' });
    } catch { /* a toast must never be able to throw */ }
  }, []);

  const destroySession = useCallback(() => {
    const s = sessionRef.current;
    sessionRef.current = null;
    if (s) {
      try { s.destroy(); } catch (error) { console.error('[perspective] destroy failed', error); }
    }
    setUi(null);
  }, []);

  const fail = useCallback((message?: string) => {
    destroySession();
    dispatch({ type: 'CLOSE_PANEL' });
    if (message) notify(message);
  }, [destroySession, dispatch, notify]);

  // A pen / brush / 3D tool starting closes the panel (tool switch = exit).
  useEffect(() => {
    if (panelOpen && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [panelOpen, interrupted, dispatch]);

  // Re-opening the tool always gets a fresh attempt.
  useEffect(() => {
    if (!panelOpen) setFailedTarget(null);
  }, [panelOpen]);

  useEffect(() => {
    const existing = sessionRef.current;
    if (!wantActive || !selected) {
      if (existing) destroySession();
      return;
    }
    if (existing && existing.target === selected) return;
    if (existing) destroySession();

    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const target = selected;
    const start = () => {
      if (started) return;
      started = true;
      startNowRef.current = null;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      const canvas = controllerRef.current.getCanvas();
      if (!canvas || !canvas.getObjects().includes(target)) return;

      let session: PerspectiveSession | null = null;
      try {
        session = PerspectiveSession.start(canvas, target, {
          onChange: (next) => {
            if (session && sessionRef.current === session) setUi(next);
          },
          onEnd: (reason) => {
            if (session && sessionRef.current === session) {
              sessionRef.current = null;
              setUi(null);
              if (reason === 'applied') {
                // Done: close the panel so the fresh image is not re-caged at once.
                dispatch({ type: 'CLOSE_PANEL' });
              } else if (reason === 'error') {
                dispatch({ type: 'CLOSE_PANEL' });
                notify('Something went wrong while previewing the warp. Your object was left unchanged.');
              }
            }
          },
          commit: () => {
            controllerRef.current.pushUndoNow();
            controllerRef.current.syncObjects();
          },
        });
      } catch (error) {
        console.error('[perspective] could not start', error);
        session = null;
      }

      if (!session) {
        setFailedTarget(target);
        notify('This object could not be captured for Perspective. Try a different layer.');
        return;
      }
      sessionRef.current = session;
      setUi(session.getState());
    };
    startNowRef.current = start;
    // rAF runs before the paint; the timeout queued from it runs after.
    frame = requestAnimationFrame(() => { timer = setTimeout(start, 0); });

    return () => {
      started = true;
      startNowRef.current = null;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [wantActive, selected, destroySession, dispatch, notify]);

  // Component unmount (editor closed / tab switch): never leave a cage behind.
  useEffect(() => () => {
    const s = sessionRef.current;
    sessionRef.current = null;
    try { s?.destroy(); } catch { /* already torn down */ }
  }, []);

  /** Runs a session call; any exception becomes a clean exit, never a crash. */
  const guarded = useCallback(<T,>(fn: (s: PerspectiveSession) => T): T | undefined => {
    // A control used before the deferred start: build the session now.
    if (!sessionRef.current) startNowRef.current?.();
    const s = sessionRef.current;
    if (!s) return undefined;
    try {
      return fn(s);
    } catch (error) {
      console.error('[perspective] session call failed', error);
      fail('Perspective hit a problem and was closed. Your object was left unchanged.');
      return undefined;
    }
  }, [fail]);

  const availability: PerspectiveAvailability = !selected
    ? 'no-selection'
    : !eligible ? 'unsupported' : failed ? 'failed' : 'ready';

  return {
    availability,
    ui: wantActive ? ui : null,
    setMode: (m) => { guarded((s) => s.setMode(m)); },
    setAdjust: (p) => { guarded((s) => s.setAdjust(p)); },
    settle: () => { guarded((s) => s.settle()); },
    setGrid: (on) => { guarded((s) => s.setGrid(on)); },
    setGridDivisions: (n) => { guarded((s) => s.setGridDivisions(n)); },
    reset: () => { guarded((s) => s.reset()); },
    apply: async () => {
      const s = sessionRef.current;
      if (!s) return;
      try {
        await s.apply();
      } catch (error) {
        console.error('[perspective] apply threw', error);
        fail('Apply failed. Your object was left unchanged.');
      }
    },
    cancel: () => {
      // Nothing to undo if the session has not started yet: don't build it just to drop it.
      if (sessionRef.current) guarded((s) => s.cancel());
      dispatch({ type: 'CLOSE_PANEL' });
    },
    fail,
  };
}
