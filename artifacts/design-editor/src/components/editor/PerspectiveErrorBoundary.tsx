import { Component, type ErrorInfo, type ReactNode } from 'react';
import { X } from 'lucide-react';
import DockableTray from '@/components/layout/DockableTray';

interface Props {
  children: ReactNode;
  /** Called once when the panel throws: end the session and close the panel. */
  onError: (error: Error) => void;
  /** Dismiss button handler (closes the Perspective panel). */
  onDismiss: () => void;
}

interface State {
  error: Error | null;
}

const floating = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(680px,calc(100vw-24px))] -translate-x-1/2';

/**
 * Keeps a Perspective panel render error from unmounting the whole editor
 * (which shows up as a black screen where nothing responds). The fallback is a
 * small in-flow card - never a fullscreen layer - with a close button.
 */
export default class PerspectiveErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[perspective] panel crashed', error, info.componentStack);
    try { this.props.onError(error); } catch { /* the boundary itself must never throw */ }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <DockableTray floatingClassName={floating} data-testid="perspective-error-boundary">
        <div
          className="flex w-full min-w-0 items-start gap-2 rounded-2xl border px-3.5 py-3 text-[11px] leading-snug text-muted-foreground"
          style={{ background: '#11141A', borderColor: 'rgba(255,155,155,0.35)' }}
          role="alert"
        >
          <span className="min-w-0 flex-1">Perspective hit a problem and was closed. Your design is unchanged.</span>
          <button
            type="button"
            onClick={this.props.onDismiss}
            aria-label="Dismiss"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200"
          >
            <X size={13} />
          </button>
        </div>
      </DockableTray>
    );
  }
}
