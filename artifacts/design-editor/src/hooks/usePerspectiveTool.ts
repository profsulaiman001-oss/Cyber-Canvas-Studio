import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import {
  PerspectiveSession,
  isPerspectiveEligible,
  type PerspectiveUiState,
} from '@/lib/perspectiveSession';
import type { PerspectiveAdjust, PerspectiveMode } from '@/lib/perspectiveMath';

/** Tools that take over the canvas pointer; Pan / Zoom / Select may coexist with the cage. */
const INTERRUPTING_TOOLS = ['pen', 'brush', '3d'];

export type PerspectiveAvailability = 'ready' | 'no-selection' | 'unsupported';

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
}

/**
 * Owns the Perspective session lifecycle at editor level, so the same session
 * (and panel state) works whether the panel is drawn in the desktop dock or in
 * the mobile tray. The cage exists only while the Perspective panel is open,
 * one eligible object is selected, no blocking dialog is open and no
 * pointer-owning tool (pen / brush / 3D) is active.
 */
export function usePerspectiveTool(controller: CanvasController, suspended: boolean): PerspectiveTool {
  const { state, dispatch } = useEditor();
  const [ui, setUi] = useState<PerspectiveUiState | null>(null);
  const sessionRef = useRef<PerspectiveSession | null>(null);
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const panelOpen = state.activePanel === 'perspective';
  const interrupted = INTERRUPTING_TOOLS.includes(state.activeTool);
  const selected = controller.selectedObject;
  const eligible = isPerspectiveEligible(selected);
  const wantActive = panelOpen && !suspended && !interrupted && eligible;

  // A pen / brush / 3D tool starting closes the panel (tool switch = exit).
  useEffect(() => {
    if (panelOpen && interrupted) dispatch({ type: 'CLOSE_PANEL' });
  }, [panelOpen, interrupted, dispatch]);

  useEffect(() => {
    const existing = sessionRef.current;
    if (!wantActive || !selected) {
      if (existing) {
        sessionRef.current = null;
        existing.destroy();
        setUi(null);
      }
      return;
    }
    if (existing && existing.target === selected) return;
    if (existing) {
      sessionRef.current = null;
      existing.destroy();
    }
    const canvas = controllerRef.current.getCanvas();
    if (!canvas) return;
    const session = PerspectiveSession.start(canvas, selected, {
      onChange: (next) => { if (sessionRef.current === session) setUi(next); },
      onEnd: (reason) => {
        if (sessionRef.current === session) {
          sessionRef.current = null;
          setUi(null);
        }
        if (reason === 'applied') {
          // Done: close the panel so the fresh image is not re-caged at once.
          dispatch({ type: 'CLOSE_PANEL' });
        }
      },
      commit: () => {
        controllerRef.current.pushUndoNow();
        controllerRef.current.syncObjects();
      },
    });
    sessionRef.current = session;
    if (session) setUi(session.getState());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantActive, selected]);

  // Component unmount (editor closed / tab switch): never leave a cage behind.
  useEffect(() => () => {
    const s = sessionRef.current;
    sessionRef.current = null;
    s?.destroy();
  }, []);

  const withSession = useCallback(<T,>(fn: (s: PerspectiveSession) => T): T | undefined => {
    const s = sessionRef.current;
    return s ? fn(s) : undefined;
  }, []);

  const availability: PerspectiveAvailability = !selected
    ? 'no-selection'
    : eligible ? 'ready' : 'unsupported';

  return {
    availability,
    ui: wantActive ? ui : null,
    setMode: (m) => withSession((s) => s.setMode(m)),
    setAdjust: (p) => withSession((s) => s.setAdjust(p)),
    settle: () => withSession((s) => s.settle()),
    setGrid: (on) => withSession((s) => s.setGrid(on)),
    setGridDivisions: (n) => withSession((s) => s.setGridDivisions(n)),
    reset: () => withSession((s) => s.reset()),
    apply: async () => { await sessionRef.current?.apply(); },
    cancel: () => {
      withSession((s) => s.cancel());
      dispatch({ type: 'CLOSE_PANEL' });
    },
  };
}
