'use client';

import { KissMark } from '@/components/Brand';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      className="frame page"
      style={{ placeItems: 'center', textAlign: 'center', minHeight: '56vh' }}
    >
      <div style={{ display: 'grid', justifyItems: 'center', gap: 16, maxWidth: 560 }}>
        <KissMark size={64} className="accent" />
        <h1 className="display" style={{ fontSize: 'var(--text-4xl)' }}>
          This page failed to load
        </h1>
        <p style={{ color: 'var(--ink-2)' }}>
          {error.message || 'An unexpected error.'} Nothing was signed or sent. Your covers are
          on-chain and unaffected.
        </p>
        <p>
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
        </p>
      </div>
    </div>
  );
}
