'use client';

import { useEffect, useRef, useState } from 'react';
import { price, utc } from '@/lib/format';
import styles from './PriceTrace.module.css';

interface Point {
  t: number;
  p: number;
}

/**
 * The live Pyth price since the page opened, against the trigger, with the cover's window shaded.
 * Drawn as SVG: a line, a level and a band.
 */
export function PriceTrace(props: {
  spot: { price: number; publishTime: number } | undefined;
  trigger: number;
  windowStart: number;
  windowEnd: number;
  trip?: { price: number; time: number } | undefined;
}) {
  const [points, setPoints] = useState<Point[]>([]);
  const last = useRef(0);
  useEffect(() => {
    const s = props.spot;
    if (!s || s.publishTime <= last.current) return;
    last.current = s.publishTime;
    setPoints((pts) => [...pts.slice(-719), { t: s.publishTime, p: s.price }]);
  }, [props.spot]);

  const W = 640;
  const H = 220;
  const pad = { l: 8, r: 72, t: 12, b: 24 };
  const series = props.trip ? [...points, { t: props.trip.time, p: props.trip.price }] : points;
  if (series.length === 0) {
    return <p className={styles.waiting}>Waiting for the first live price…</p>;
  }
  // A short window is drawn whole, so the line advances across it toward the close; a long one
  // is drawn from when this page opened, the only stretch it has prices for.
  const whole = props.windowEnd - props.windowStart <= 7_200;
  const t0 = whole
    ? Math.min(props.windowStart, ...series.map((x) => x.t))
    : Math.min(...series.map((x) => x.t));
  const t1 = whole
    ? Math.max(props.windowEnd, ...series.map((x) => x.t))
    : Math.max(...series.map((x) => x.t), t0 + 60);
  const values = [...series.map((x) => x.p), props.trigger];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const span = Math.max(hi - lo, hi * 0.002);
  lo -= span * 0.15;
  hi += span * 0.15;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (p: number) => pad.t + ((hi - p) / (hi - lo)) * (H - pad.t - pad.b);
  const path = points
    .map((pt, i) => `${i ? 'L' : 'M'}${x(pt.t).toFixed(1)},${y(pt.p).toFixed(1)}`)
    .join(' ');
  const band = [Math.max(t0, props.windowStart), Math.min(t1, props.windowEnd)];

  return (
    <figure className={styles.figure}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.svg}
        role="img"
        aria-label={`Live price against the trigger at ${price(props.trigger)}`}
      >
        {band[0] !== undefined && band[1] !== undefined && band[1] > band[0] ? (
          <rect
            x={x(band[0])}
            y={pad.t}
            width={x(band[1]) - x(band[0])}
            height={H - pad.t - pad.b}
            className={styles.window}
          />
        ) : null}
        <line
          x1={pad.l}
          x2={W - pad.r}
          y1={y(props.trigger)}
          y2={y(props.trigger)}
          className={styles.trigger}
        />
        <text x={W - pad.r + 6} y={y(props.trigger) + 4} className={styles.triggerLabel}>
          {price(props.trigger)}
        </text>
        {path ? <path d={path} className={styles.line} /> : null}
        {points.length > 0 ? (
          <>
            <circle
              cx={x(points.at(-1)?.t ?? t0)}
              cy={y(points.at(-1)?.p ?? lo)}
              r={3}
              className={styles.last}
            />
            <text x={W - pad.r + 6} y={y(points.at(-1)?.p ?? lo) + 4} className={styles.lastLabel}>
              {price(points.at(-1)?.p ?? 0)}
            </text>
          </>
        ) : null}
        {props.trip ? (
          <circle cx={x(props.trip.time)} cy={y(props.trip.price)} r={5} className={styles.trip} />
        ) : null}
        <text x={pad.l} y={H - 6} className={styles.axis}>
          {utc(t0)}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className={styles.axis}>
          {utc(t1)}
        </text>
      </svg>
      <figcaption className="source">
        Live Pyth price since you opened this page, against the trigger; the shaded band is the
        cover’s window{whole ? ', drawn whole' : ''}.
      </figcaption>
    </figure>
  );
}
