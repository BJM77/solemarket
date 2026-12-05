'use client';
import React from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';
import * as Sentry from '@sentry/nextjs';

const CHUNK_RELOAD_KEY = 'benched:chunk-reload-at';

export function isChunkLoadError(error?: Error | null): boolean {
    const text = `${error?.name || ''} ${error?.message || ''}`;
    return /ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(text);
}

interface ErrorBoundaryState {
    hasError: boolean;
    error?: Error;
}

export class ErrorBoundary extends React.Component<
    { children: React.ReactNode },
    ErrorBoundaryState
> {
    constructor(props: any) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error('Error caught by boundary:', error, errorInfo);

        // A deploy replaces the JS chunk files. A page opened before the deploy then fails to load
        // a lazy chunk (404). One automatic reload fetches the new build; never loop.
        if (typeof window !== 'undefined' && isChunkLoadError(error)) {
            try {
                const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
                if (Date.now() - last > 60_000) {
                    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
                    window.location.reload();
                    return;
                }
            } catch {
                // sessionStorage unavailable: fall through to the normal error screen
            }
        }

        Sentry.captureException(error, {
            extra: {
                componentStack: errorInfo.componentStack,
            },
        });

        // Log to error tracking service (in production). The route reads `message` and `context`.
        if (typeof window !== 'undefined') {
            try {
                fetch('/api/log-error', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message: error.message,
                        context: {
                            area: 'client-error-boundary',
                            stack: error.stack?.slice(0, 2000),
                            componentStack: errorInfo.componentStack?.slice(0, 2000),
                            url: window.location.href,
                        },
                        clientTime: new Date().toISOString(),
                    }),
                }).catch(console.error);
            } catch (e) {
                console.error('Failed to log error:', e);
            }
        }
    }

    render() {
        if (this.state.hasError) {
            const isPermissionError = this.state.error?.message?.toLowerCase().includes('permission-denied') || 
                                     this.state.error?.message?.toLowerCase().includes('insufficient permissions');
            const isUnavailableError = this.state.error?.message?.toLowerCase().includes('unavailable');

            return (
                <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
                    <div className="text-center max-w-md">
                        <div className="flex justify-center mb-4">
                            <AlertTriangle className="h-16 w-16 text-red-500" />
                        </div>
                        <h1 className="text-3xl font-bold text-gray-900 mb-2">
                            {isPermissionError ? "Access Denied" : isUnavailableError ? "Service Unavailable" : "Oops! Something went wrong"}
                        </h1>
                        <p className="text-gray-600 mb-6">
                            {isPermissionError 
                                ? "You don't have permission to view this content. Please ensure you are signed in with the correct account."
                                : isUnavailableError
                                ? "Our services are temporarily unavailable. We are working to restore service as quickly as possible."
                                : "We've encountered an unexpected error. Don't worry, our team has been notified and we're working to fix it."}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-3 justify-center">
                            <Button
                                onClick={() => {
                                    this.setState({ hasError: false, error: undefined });
                                    window.location.href = '/';
                                }}
                                variant="default"
                            >
                                Return Home
                            </Button>
                            <Button
                                onClick={() => window.location.reload()}
                                variant="outline"
                            >
                                Reload Page
                            </Button>
                        </div>
                        {process.env.NODE_ENV === 'development' && this.state.error && (
                            <details className="mt-6 text-left">
                                <summary className="cursor-pointer text-sm text-gray-500 hover:text-gray-700">
                                    Error Details (Dev Only)
                                </summary>
                                <pre className="mt-2 p-4 bg-gray-100 rounded text-xs overflow-auto">
                                    {this.state.error.stack}
                                </pre>
                            </details>
                        )}
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
