import { Component } from 'react';

// Last line of defence: if a screen ever crashes, show a message and a Reload button, never a blank page.
export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error('[skycast] screen crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="card max-w-md rounded-[24px] p-8 text-center" role="alert">
          <h1 className="font-display text-2xl font-semibold">Something went wrong</h1>
          <p className="text-ink-muted mt-2">SkyCast ran into an unexpected problem. Reloading the page usually fixes it.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)]"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
