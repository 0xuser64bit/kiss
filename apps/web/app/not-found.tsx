import Link from 'next/link';
import { KissMark } from '@/components/Brand';

export default function NotFound() {
  return (
    <div
      className="frame page"
      style={{ placeItems: 'center', textAlign: 'center', minHeight: '56vh' }}
    >
      <div style={{ display: 'grid', justifyItems: 'center', gap: 16, maxWidth: 520 }}>
        <KissMark size={64} className="accent" />
        <h1 className="display" style={{ fontSize: 'var(--text-4xl)' }}>
          Nothing at this address
        </h1>
        <p style={{ color: 'var(--ink-2)' }}>
          The page doesn’t exist. Covers live at <code>/covers/&lt;address&gt;</code>; yours are
          under My covers.
        </p>
        <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Link className="btn btn-primary" href="/cover">
            Get covered
          </Link>
          <Link className="btn" href="/covers">
            My covers
          </Link>
        </p>
      </div>
    </div>
  );
}
