import Link from 'next/link';

export default function NotFound() {
  return (
    <div
      style={{ maxWidth: 640, margin: '0 auto', padding: '48px 24px', display: 'grid', gap: 16 }}
    >
      <h1 style={{ fontSize: 'var(--text-2xl)' }}>Nothing at this address</h1>
      <p style={{ color: 'var(--ink-2)' }}>
        The page doesn’t exist. Covers live at <code>/covers/&lt;address&gt;</code>.
      </p>
      <p>
        <Link href="/">Back to the ladder</Link>
      </p>
    </div>
  );
}
