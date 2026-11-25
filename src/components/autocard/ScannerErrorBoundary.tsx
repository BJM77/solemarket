'use client';

import React from 'react';
import * as Sentry from '@sentry/nextjs';
import { Button } from '@/components/ui/button';

interface Props {
  children: React.ReactNode;
  /** What crashed, for the message ("scanner", "review"). */
  label?: string;
  /** Extra reassurance under the title, e.g. that saved cards are safe. */
  note?: string;
}
interface State { error: Error | null; attempt: number }

/**
 * Local error boundary for the card scanner: a crash inside the camera view shows a
 * recoverable message with "Restart scanner" (remounts just this part, so the Autofast
 * queue and saved drafts around it are kept) instead of blanking the page.
 */
export class ScannerErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[autocard] ${this.props.label ?? 'scanner'} crashed`, error);
    try { Sentry.captureException(error, { extra: { componentStack: info.componentStack, area: this.props.label ?? 'scanner' } }); } catch { /* ignore */ }
  }

  private restart = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));

  render() {
    if (this.state.error) {
      const label = this.props.label ?? 'scanner';
      return (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-3" data-testid="scanner-error">
          <p className="font-semibold text-rose-900">The {label} hit a problem.</p>
          <p className="text-sm text-rose-800">{this.props.note ?? 'Tap Restart to carry on.'}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={this.restart} data-testid="scanner-restart">Restart {label}</Button>
            <Button variant="outline" onClick={() => window.location.reload()}>Reload page</Button>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}

export default ScannerErrorBoundary;
