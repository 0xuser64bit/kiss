// The Kiss mark: a pair of lips, tilted 32° so the right corner rises. One silhouette with crisp
// tips and the parted line cut out of it; the upper lip sits a shade deeper, as if lit from above.
// Its outer contour is one path, so the loader can trace it as a progress stroke, starting at the
// cupid's bow and running clockwise. Every path is drawn in an untilted box 100 units wide.
import styles from './Brand.module.css';

/** The tilt, about the lips' centre: the right corner up, the left corner down. */
const LIPS_TILT = 'rotate(-32 50 36.6)';

/** The outer contour, from the cupid's bow clockwise, through both tips. */
const LIPS_CONTOUR =
  'M50 18.2C53.1 13.6 57.4 10 63 10C73.72 10 87.3 29.58 97.24 34.64C97.78 34.91 97.59 35.41 97.17 35.84C86.39 46.85 74.38 63.2 50 63.2C25.63 63.2 13.61 46.85 2.83 35.84C2.41 35.41 2.22 34.91 2.76 34.64C12.7 29.58 26.28 10 37 10C42.6 10 46.9 13.6 50 18.2Z';

// The parted line, a lens that closes before the tips; the small cut opens it wider and longer so
// it still reads at 14 px.
const SLIT =
  'M8 34.4C22 30.8 41 31.1 50 34.9C59 31.1 78 30.8 92 34.4C78 36.6 63 39.2 50 39.2C37 39.2 22 36.6 8 34.4Z';
const SLIT_SMALL =
  'M6.2 34.3C20 29.6 41 30.2 50 34C59 30.2 80 29.6 93.8 34.3C80 37.8 63 41 50 41C37 41 20 37.8 6.2 34.3Z';

// The upper lip's outline from tip to tip; the shade closes it along the slit's top edge.
const UPPER =
  'M2.43 35.18C2.4 34.97 2.49 34.78 2.76 34.64C12.7 29.58 26.28 10 37 10C42.6 10 46.9 13.6 50 18.2C53.1 13.6 57.4 10 63 10C73.72 10 87.3 29.58 97.24 34.64C97.51 34.78 97.6 34.97 97.57 35.18';

/** The lips with the parted line cut out: draw with `fill-rule="evenodd"`. */
const LIPS = LIPS_CONTOUR + SLIT;
/** The upper lip alone, laid over LIPS a shade deeper. */
const LIPS_SHADE = `${UPPER}L92 34.4C78 30.8 59 31.1 50 34.9C41 31.1 22 30.8 8 34.4Z`;
const LIPS_SMALL = LIPS_CONTOUR + SLIT_SMALL;
const LIPS_SMALL_SHADE = `${UPPER}L93.8 34.3C80 29.6 59 30.2 50 34C41 30.2 20 29.6 6.2 34.3Z`;

/**
 * The upper lip, a shade deeper than the lower: black over whatever colour the mark takes. An
 * attribute, not a class, so the mark draws the same where no stylesheet applies (social cards).
 */
const SHADE = { fill: '#000', fillOpacity: 0.12 } as const;

/** Below this size the mark draws its small cut. */
const SMALL = 40;

/**
 * `size` is the width of the untilted lips' 100-unit box, so a size draws the same lips at any
 * tilt. The viewBox is the tilted lips' bounds plus a unit of margin.
 */
export function KissMark({ size = 24, className }: { size?: number; className?: string }) {
  const small = size < SMALL;
  return (
    <svg
      viewBox="7.8 4.3 82.9 63.1"
      width={(size * 82.9) / 100}
      height={(size * 63.1) / 100}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g transform={LIPS_TILT} fill="currentColor">
        <path fillRule="evenodd" d={small ? LIPS_SMALL : LIPS} />
        <path {...SHADE} d={small ? LIPS_SMALL_SHADE : LIPS_SHADE} />
      </g>
    </svg>
  );
}

/** The lockup: the mark, then "kiss" in the display face. The intro lands on the header's. */
export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className={styles.wordmark} data-size={size} data-wordmark="">
      <KissMark size={size === 'lg' ? 45 : 30} className={styles.mark} />
      <span>kiss</span>
    </span>
  );
}

/**
 * The loader's drawing: the lips unlit, the lipstick over them, the liner on the contour, and the
 * liner's nib (a dot at its head).
 */
function LoaderArt({ size }: { size: number }) {
  return (
    <svg
      viewBox="5.8 2.3 86.9 67.1"
      width={(size * 86.9) / 100}
      height={(size * 67.1) / 100}
      aria-hidden="true"
      focusable="false"
    >
      <g transform={LIPS_TILT}>
        <g className={styles.lips}>
          <path className={styles.unlit} fillRule="evenodd" d={LIPS} />
          <g className={styles.lipstick}>
            <path fillRule="evenodd" d={LIPS} />
            <path {...SHADE} d={LIPS_SHADE} />
          </g>
          <path className={styles.liner} d={LIPS_CONTOUR} pathLength={100} />
          <path className={styles.nib} d={LIPS_CONTOUR} pathLength={100} />
        </g>
      </g>
    </svg>
  );
}

/**
 * The lips loader, drawn the way lipstick goes on. With `progress` (0 to 1) a liner traces that
 * share of the contour from the cupid's bow, so it reads real progress (makers answered, steps
 * done); without it, the liner draws the lips and lets go, again and again. At 1 the colour swipes
 * on from the left tip and the lips give a small kiss. `size` is the lips' 100-unit box, as for
 * KissMark.
 */
export function KissLoader({
  progress,
  size = 64,
  label,
}: {
  progress?: number | undefined;
  size?: number;
  label: string;
}) {
  if (progress === undefined) {
    return (
      <span className={styles.loader} data-mode="travel" role="status">
        <span className="visually-hidden">{label}</span>
        <LoaderArt size={size} />
      </span>
    );
  }
  const p = Math.min(1, Math.max(0, progress));
  return (
    <span
      className={styles.loader}
      data-mode="progress"
      data-done={p >= 1 || undefined}
      style={{ ['--progress' as string]: p }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
    >
      <LoaderArt size={size} />
    </span>
  );
}

/** The intro's mark (Intro.tsx): the loader's drawing played once, from the first frame. */
export function IntroMark({ size }: { size: number }) {
  return (
    <span className={styles.loader} data-mode="intro">
      <LoaderArt size={size} />
    </span>
  );
}
