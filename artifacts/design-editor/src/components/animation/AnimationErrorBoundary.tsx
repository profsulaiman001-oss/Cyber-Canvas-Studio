import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import DockableTray from '@/components/layout/DockableTray';

interface Props {
  children: ReactNode;
  /** Short name used in the log line and the recovery card ("Timeline", "Animation Studio"). */
  scope: string;
  /** `inline` sits inside the Animation Studio sheet; `tray` replaces the whole floating sheet. */
  variant?: 'inline' | 'tray';
  /** Runs when "Back to Presets" is tapped, before the boundary clears its error (e.g. switch the sheet to Presets). */
  onBack?: () => void;
  /** When false the boundary renders nothing in its error state (panel is closed). Default true. */
  visible?: boolean;
}

interface State {
  error: Error | null;
}

const trayClass = 'absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2';

/**
 * Keeps an Animation Studio / Timeline render error from unmounting the whole
 * editor (a black WebView). The fallback is a compact dark-glass card that stays
 * in the layout - never a fullscreen layer - with a `Back to Presets` button.
 */
export default class AnimationErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    try {
      console.error(`[animation] ${this.props.scope} crashed`, error, info?.componentStack);
    } catch { /* logging must never throw out of the boundary */ }
  }

  private back = () => {
    try { this.props.onBack?.(); } catch { /* the recovery button must always work */ }
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.visible === false) return null;

    const card = (
      <div
        role="alert"
        data-testid="animation-error-boundary"
        className="flex w-full min-w-0 items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-[11px] leading-snug text-slate-300"
        style={{
          background: 'rgba(17,20,26,0.82)',
          borderColor: 'rgba(255,155,155,0.35)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
        }}
      >
        <span className="min-w-0 flex-1">
          {this.props.scope} hit a problem and was closed. Your design is unchanged.
        </span>
        <button
          type="button"
          onClick={this.back}
          data-testid="animation-error-back"
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium text-[#00F5FF] transition-colors hover:bg-[#00F5FF]/10"
          style={{ borderColor: 'rgba(0,245,255,0.4)', background: 'rgba(0,245,255,0.05)' }}
        >
          <ArrowLeft size={12} />
          Back to Presets
        </button>
      </div>
    );

    if (this.props.variant === 'tray') {
      return (
        <DockableTray floatingClassName={trayClass} data-testid="animation-panel">
          {card}
        </DockableTray>
      );
    }
    return card;
  }
}
