import { Component, Suspense, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { BootLoader } from '../common/BootLoader';

class RouteErrorBoundary extends Component<{ pathname: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: Readonly<{ pathname: string }>) {
    if (this.state.failed && previous.pathname !== this.props.pathname) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="shop-container space-y-3 py-8">
        <p role="alert">This page couldn’t load.</p>
        <button className="min-h-10 rounded-lg border border-border px-4 focus-visible:ring-2 focus-visible:ring-focus"
          type="button" onClick={() => window.location.reload()}>Reload page</button>
      </section>
    );
  }
}

export function RouteContent({ children, loading = 'Loading page…' }: { children: ReactNode; loading?: string }) {
  const { pathname } = useLocation();
  return (
    <RouteErrorBoundary pathname={pathname}>
      <Suspense fallback={<BootLoader label={loading} />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}
