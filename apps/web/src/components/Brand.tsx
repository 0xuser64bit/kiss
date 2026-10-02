// The Kiss mark: a pair of lips, tilted 32° so the right corner rises. One silhouette with crisp
// tips and the parted line cut out of it; the upper lip sits a shade deeper, as if lit from above.
// Its outer contour is one path, so the loader can trace it as a progress stroke, starting at the
// cupid's bow and running clockwise. Every path is drawn in an untilted box 100 units wide.
import styles from './Brand.module.css';

/** The tilt, about the lips' centre: the right corner up, the left corner down. */
export const LIPS_TILT = 'rotate(-32 50 36.6)';

/** The outer contour, from the cupid's bow clockwise, through both tips. */
export const LIPS_CONTOUR =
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
export const LIPS = LIPS_CONTOUR + SLIT;
/** The upper lip alone, laid over LIPS a shade deeper. */
export const LIPS_SHADE = `${UPPER}L92 34.4C78 30.8 59 31.1 50 34.9C41 31.1 22 30.8 8 34.4Z`;
const LIPS_SMALL = LIPS_CONTOUR + SLIT_SMALL;
const LIPS_SMALL_SHADE = `${UPPER}L93.8 34.3C80 29.6 59 30.2 50 34C41 30.2 20 29.6 6.2 34.3Z`;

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
        <path className={styles.shade} d={small ? LIPS_SMALL_SHADE : LIPS_SHADE} />
      </g>
    </svg>
  );
}

/** The lockup: the mark, then "kiss" in the display face. */
export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className={styles.wordmark} data-size={size}>
      <KissMark size={size === 'lg' ? 45 : 30} className={styles.mark} />
      <span>kiss</span>
    </span>
  );
}

/**
 * The lips loader. With `progress` (0 to 1) the contour fills to that share, so it reads real
 * progress (makers answered, steps done); without it, a stroke travels around the lips. At 1 the
 * lips fill in and give a small kiss.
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
  const determinate = progress !== undefined;
  const p = determinate ? Math.min(1, Math.max(0, progress)) : 0;
  const done = determinate && p >= 1;
  const art = (
    <svg
      viewBox="5.8 2.3 86.9 67.1"
      width={(size * 86.9) / 108}
      height={(size * 67.1) / 108}
      aria-hidden="true"
    >
      <g transform={LIPS_TILT}>
        <g className={styles.lips}>
          <path fillRule="evenodd" d={LIPS} />
        </g>
        <path
          className={styles.contour}
          d={LIPS_CONTOUR}
          pathLength={100}
          style={determinate ? { strokeDashoffset: 100 - p * 100 } : undefined}
        />
      </g>
    </svg>
  );
  return determinate ? (
    <span
      className={styles.loader}
      data-mode="progress"
      data-done={done || undefined}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
    >
      {art}
    </span>
  ) : (
    <span className={styles.loader} data-mode="travel" role="status">
      <span className="visually-hidden">{label}</span>
      {art}
    </span>
  );
}
