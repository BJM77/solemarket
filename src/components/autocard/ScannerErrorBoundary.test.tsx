import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ScannerErrorBoundary } from './ScannerErrorBoundary';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));

let shouldThrow = true;
function Flaky() {
  if (shouldThrow) throw new Error('boom');
  return <p>camera ok</p>;
}

describe('ScannerErrorBoundary', () => {
  it('shows a recoverable message instead of a blank page, and Restart remounts the scanner', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ScannerErrorBoundary note="Cards you already scanned are still saving."><Flaky /></ScannerErrorBoundary>);
    expect(screen.getByTestId('scanner-error')).toBeTruthy();
    expect(screen.getByText(/still saving/)).toBeTruthy();
    shouldThrow = false;
    fireEvent.click(screen.getByTestId('scanner-restart'));
    expect(screen.getByText('camera ok')).toBeTruthy();
    expect(screen.queryByTestId('scanner-error')).toBeNull();
    spy.mockRestore();
  });
});
