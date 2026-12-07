import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw, TriangleExclamationPoint } from "lucide-react";

// One boundary wraps the whole app and one wraps every page, so a page that throws while rendering
// shows this card inside the shell instead of blanking the app. `resetKey` (the route) clears it.

interface Props {
  children: ReactNode;
  /** Shown in the fallback, e.g. the page label. */
  name?: string;
  /** When this value changes the boundary resets (pass the pathname). */
  resetKey?: unknown;
  /** Full-screen fallback for the top-level boundary. */
  fullScreen?: boolean;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[ErrorBoundary${this.props.name ? `:${this.props.name}` : ""}]`, error, info.componentStack);
  }

  override componentDidUpdate(prev: Props): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  private reset = () => this.setState({ error: null });

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="error-boundary"
        className={
          this.props.fullScreen
            ? "grid min-h-screen place-items-center bg-background p-6 text-foreground"
            : "rounded-xl border border-destructive/40 bg-destructive/8 p-6"
        }
      >
        <div className="flex max-w-xl items-start gap-3">
          <TriangleExclamationPoint size={22} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0">
            <div className="text-ui-lg font-bold">
              {this.props.name ? `The ${this.props.name} page hit an error` : "Something went wrong"}
            </div>
            <p className="mt-1 text-ui-sm text-muted-foreground">
              The rest of the app still works — use the sidebar, or try this page again.
            </p>
            <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-ui-xs text-muted-foreground">
              {error.message}
            </pre>
            <button
              type="button"
              onClick={this.reset}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-ui-sm font-semibold hover:bg-muted"
            >
              <RefreshCw size={14} aria-hidden /> Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
