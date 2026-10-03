'use client';

import { useEffect, useRef, useState } from 'react';
import { IntroMark } from './Brand';
import styles from './Intro.module.css';

// Measured from the intro's first frame: the kiss ends and the lips leave for the header; without
// JavaScript the curtain fades instead (Intro.module.css).
const HANDOFF_AT = 1340;
const FADE_AT = 2000;
const FLIGHT = { duration: 640, easing: 'cubic-bezier(0.6, 0, 0.2, 1)', fill: 'forwards' } as const;

// A client navigation can remount this layout. The flag lives on the window, so that remount
// does not replay the splash; a refresh gets a new window and plays it again. Set in a frame, not
// during render, so a strict-mode remount still gets to play.
const INTRO_PLAYED = '__kissIntroPlayed';
type IntroWindow = Window & { [INTRO_PLAYED]?: boolean };

function introAlreadyPlayed(): boolean {
  return typeof window !== 'undefined' && (window as IntroWindow)[INTRO_PLAYED] === true;
}

/**
 * Every full page load opens on the wordmark: a liner draws the lips out of the dark, the
 * colour swipes on and the lips kiss, all in CSS from the first paint, so it never waits for
 * JavaScript. Once the page has hydrated, the wordmark docks in the header as the curtain lifts;
 * without JavaScript the curtain simply fades. A click or a key skips to the docking.
 */
export function Intro() {
  const [done, setDone] = useState(introAlreadyPlayed);
  const ref = useRef<HTMLDivElement>(null);
  const flying = useRef(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      (window as IntroWindow)[INTRO_PLAYED] = true;
    });
    const intro = ref.current;
    // The fallback fade on the root started with the first frame: it is the intro's clock.
    const clock = intro?.getAnimations()[0];
    if (!intro || !clock) {
      setDone(true); // reduced motion: the intro is display: none and has nothing to play
      return;
    }
    const elapsed = Number(clock.currentTime ?? 0);
    // Hydrated after the fade began: let it finish on its own.
    if (elapsed >= FADE_AT) return;
    let timer = 0;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', skip);
      window.removeEventListener('keydown', skip);
    };
    const fly = () => {
      stop();
      if (flying.current) return;
      flying.current = true;
      handOff(intro, clock).finally(() => setDone(true));
    };
    // A click or a key: finish the drawing at once and fly.
    const skip = () => {
      for (const a of intro.getAnimations({ subtree: true })) if (a !== clock) a.finish();
      fly();
    };
    timer = window.setTimeout(fly, Math.max(0, HANDOFF_AT - elapsed));
    window.addEventListener('pointerdown', skip);
    window.addEventListener('keydown', skip);
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, []);

  if (done) return null;
  return (
    <div
      ref={ref}
      className={styles.intro}
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setDone(true);
      }}
    >
      <div className={styles.curtain} />
      <div className={styles.stage}>
        <IntroMark size={96} />
        <span className={styles.word}>kiss</span>
      </div>
    </div>
  );
}

/**
 * Docks the intro's wordmark in the header's: the lips and the word each scale and move onto their
 * twin, which stays hidden until they land. The curtain holds for the first third, then lifts.
 */
async function handOff(intro: HTMLElement, clock: Animation): Promise<void> {
  clock.cancel();
  intro.style.pointerEvents = 'none';
  const art = intro.querySelector('svg');
  const word = intro.querySelector<HTMLElement>(`.${styles.word}`);
  const curtain = intro.querySelector<HTMLElement>(`.${styles.curtain}`);
  const target = document.querySelector('header [data-wordmark]');
  const mark = target?.querySelector('svg');
  const label = target?.querySelector<HTMLElement>(':scope > span');
  if (!art || !word || !curtain || !mark || !label) {
    await intro.animate({ opacity: [1, 0] }, { duration: 300, fill: 'forwards' }).finished;
    return;
  }
  // The same point of the lips in both drawings (the tilt's centre), and the scale between them.
  const a = locate(art, 50, 36.6);
  const b = locate(mark, 50, 36.6);
  const box = art.getBoundingClientRect();
  art.style.transformOrigin = `${a.x - box.left}px ${a.y - box.top}px`;
  const w0 = word.getBoundingClientRect();
  const w1 = label.getBoundingClientRect();
  word.style.transformOrigin = '0 0';
  mark.style.visibility = 'hidden';
  label.style.visibility = 'hidden';
  try {
    await Promise.all([
      art.animate(
        {
          transform: ['none', `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${b.k / a.k})`],
        },
        FLIGHT,
      ).finished,
      word.animate(
        {
          transform: [
            'none',
            `translate(${w1.left - w0.left}px, ${w1.top - w0.top}px) scale(${w1.height / w0.height})`,
          ],
        },
        FLIGHT,
      ).finished,
      curtain.animate(
        { opacity: [1, 0] },
        { delay: 200, duration: 440, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
      ).finished,
    ]);
  } finally {
    // One task, one frame: the twins appear as the intro goes.
    intro.style.visibility = 'hidden';
    mark.style.visibility = '';
    label.style.visibility = '';
  }
}

/**
 * Where a point of an <svg>'s drawing is on screen, and its pixels per unit: from the element's box
 * and viewBox, which every engine computes with CSS transforms included (getScreenCTM may not).
 */
function locate(svg: SVGSVGElement, x: number, y: number) {
  const box = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const k = box.width / view.width;
  return { x: box.left + (x - view.x) * k, y: box.top + (y - view.y) * k, k };
}
