import { Component } from 'react';
import { AlertTriangle } from 'lucide-react';

export class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="grid min-h-screen place-items-center bg-canvas p-5">
        <section role="alert" className="w-full max-w-lg rounded-2xl border border-status-failed/20 bg-white p-6 text-center shadow-sm sm:p-8">
          <AlertTriangle size={28} className="mx-auto text-status-failed" aria-hidden="true" />
          <h1 className="mt-4 text-xl font-bold">This page ran into a problem</h1>
          <p className="mt-2 text-sm text-muted">Try again, or return to sign in if the issue continues.</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="mt-6 min-h-10 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }
}
