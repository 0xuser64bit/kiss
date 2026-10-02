// The Kiss mark: a pair of geometric lips, tilted 32° so the right corner rises. Its outer contour
// is drawn as one path so the loader can trace it as a progress stroke, starting at the cupid's
// bow and running clockwise.
import styles from './Brand.module.css';

/** The tilt, about the lips' centre: the right corner up, the left corner down. */
export const LIPS_TILT = 'rotate(-32 50 32.5)';

export const LIPS_UPPER =
  'M2 31C10 21 17 7 30 7C40 7 45 13 50 17C55 13 60 7 70 7C83 7 90 21 98 31C85 31 67 26 50 30C33 26 15 31 2 31Z';
export const LIPS_LOWER =
  'M5 34.5C20 35 35 37.5 50 37.5C65 37.5 80 35 95 34.5C87 49 71 58 50 58C29 58 13 49 5 34.5Z';
export const LIPS_CONTOUR =
  'M50 17C55 13 60 7 70 7C83 7 90 21 98 31L95 34.5C87 49 71 58 50 58C29 58 13 49 5 34.5L2 31C10 21 17 7 30 7C40 7 45 13 50 17Z';

/** `size` is the width of the untilted lips' 100-unit box, so a size draws the same lips at any tilt. */
export function KissMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="7.5 -3.4 83.4 67.8"
      width={(size * 83.4) / 100}
      height={(size * 67.8) / 100}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g transform={LIPS_TILT} fill="currentColor">
        <path d={LIPS_UPPER} />
        <path d={LIPS_LOWER} />
      </g>
    </svg>
  );
}

/** The lockup: the mark, then "kiss" in the display face. */
export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className={styles.wordmark} data-size={size}>
      <KissMark size={size === 'lg' ? 40 : 28} className={styles.mark} />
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
      viewBox="5.5 -5.4 87.4 71.8"
      width={(size * 87.4) / 108}
      height={(size * 71.8) / 108}
      aria-hidden="true"
    >
      <g transform={LIPS_TILT}>
        <g className={styles.lips}>
          <path d={LIPS_UPPER} />
          <path d={LIPS_LOWER} />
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
