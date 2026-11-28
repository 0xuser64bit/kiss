import Link from 'next/link';
import { ArrowIcon } from './Icons';
import styles from './Limits.module.css';

const LIMITS = [
  {
    title: 'Different oracle',
    body: 'Jupiter liquidates on its own oracle and mark. Kiss triggers on Pyth; a Pyth touch can come without a liquidation, or a liquidation without a touch. The 0.5% buffer narrows the gap. It does not close it.',
  },
  {
    title: 'Published prices only',
    body: 'Only a Pyth price actually published inside the window can prove a touch. An exchange wick between two updates does not count.',
  },
  {
    title: 'A proof deadline',
    body: 'Anyone can prove a touch. If nobody posts a valid proof before the grace period ends, the cover expires to the maker.',
  },
] as const;

/** The three limits a trader should understand before buying, not buried in a footer. */
export function Limits() {
  return (
    <>
      <div className={styles.limits}>
        {LIMITS.map((limit, i) => (
          <article key={limit.title}>
            <span className={`mono ${styles.index}`} aria-hidden="true">
              {String(i + 1).padStart(2, '0')}
            </span>
            <h3>{limit.title}</h3>
            <p>{limit.body}</p>
          </article>
        ))}
      </div>
      <p className={styles.more}>
        <span>The full limits, and how to check a proof yourself, are in How it works.</span>
        <Link href="/how#limits">
          Read the limits <ArrowIcon />
        </Link>
      </p>
    </>
  );
}
