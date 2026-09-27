'use client';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      style={{ maxWidth: 640, margin: '0 auto', padding: '48px 24px', display: 'grid', gap: 16 }}
    >
      <h1 style={{ fontSize: 'var(--text-2xl)' }}>This page failed to load</h1>
      <p style={{ color: 'var(--ink-2)' }}>
        {error.message || 'An unexpected error.'} Nothing was signed or sent. Your covers are
        on-chain and unaffected.
      </p>
      <p>
        <button type="button" className="btn" onClick={reset}>
          Try again
        </button>
      </p>
    </div>
  );
}
