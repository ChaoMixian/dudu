import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import { useThemeMode } from './theme';
import type { OpenUIAction } from './OpenUIRenderer';

const OpenUIRenderer = lazy(() => import('./OpenUIRenderer'));

/** A program or a chunk that fails to load must never take the chat down: the text is still there. */
class RenderBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.warn('openui render failed', error.message, info.componentStack); }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function GeneratedUI({ program, onAction }: { program: string; onAction?: (event: OpenUIAction) => void }) {
  const { resolved } = useThemeMode();
  return (
    <RenderBoundary>
      <Suspense fallback={null}>
        <OpenUIRenderer program={program} mode={resolved} {...(onAction ? { onAction } : {})} />
      </Suspense>
    </RenderBoundary>
  );
}
