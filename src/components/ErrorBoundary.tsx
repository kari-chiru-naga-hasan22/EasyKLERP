import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  /** When this changes (for example, another page is opened) the error is cleared. */
  resetKey?: string;
  /** Fills the whole window. Used around the app itself. */
  fullScreen?: boolean;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Keeps one broken page from turning the whole app into a blank screen. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("EasyKLERP page error", error, info.componentStack);
  }

  componentDidUpdate(prev: ErrorBoundaryProps): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render(): React.ReactNode {
    if (!this.state.error) return this.props.children;

    const card = (
      <div
        role="alert"
        className="w-full rounded-xl border border-status-danger/35 bg-surface-1 p-8 text-center space-y-4"
      >
        <AlertCircle className="mx-auto h-8 w-8 text-status-danger" />
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-ink-primary">
            This page could not be shown
          </h2>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-secondary">
            {this.props.fullScreen
              ? "Reload to start again. You stay signed in."
              : "The other pages still work. Try again, or reload if it keeps happening."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!this.props.fullScreen && (
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald px-4 py-2 text-xs font-semibold text-canvas hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Try again</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-hairline-strong bg-surface-1 px-4 py-2 text-xs font-semibold text-ink-primary hover:bg-surface-2 transition-colors"
          >
            Reload
          </button>
        </div>
      </div>
    );

    if (!this.props.fullScreen) return card;
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-canvas p-4">
        <div className="w-full max-w-md">{card}</div>
      </div>
    );
  }
}
