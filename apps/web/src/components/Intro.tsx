'use client';

import { useEffect, useState } from 'react';
import { INTRO_COOKIE } from '@/lib/config';
import { LIPS, LIPS_CONTOUR, LIPS_TILT } from './Brand';
import styles from './Intro.module.css';

/**
 * The first page of a visit opens on the mark: its contour draws from 0 to 100%, the lips fill and
 * give a small kiss, and the page shows through. Pure CSS from the first paint, so it never waits
 * for JavaScript and never blocks the page; the layout renders it once per browser session.
 */
export function Intro() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    // A session cookie, so the server can leave the intro out of every later page this visit.
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API isn't in every browser yet
    document.cookie = `${INTRO_COOKIE}=1; path=/; SameSite=Lax`;
  }, []);
  if (done) return null;
  return (
    <div
      className={styles.intro}
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setDone(true);
      }}
    >
      <div className={styles.stage}>
        <svg viewBox="5.8 2.3 86.9 67.1" width="107" height="82.6" aria-hidden="true">
          <g transform={LIPS_TILT}>
            <g className={styles.lips}>
              <path fillRule="evenodd" d={LIPS} />
            </g>
            <path className={styles.contour} d={LIPS_CONTOUR} pathLength={100} />
          </g>
        </svg>
        <span className={styles.word}>kiss</span>
      </div>
    </div>
  );
}
