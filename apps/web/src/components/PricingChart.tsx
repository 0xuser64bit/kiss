'use client';

import { useEffect, useMemo, useState } from 'react';
import { percent, usdc } from '@/lib/format';
import { pricingPoint } from '@/lib/landing';
import { WINDOWS, type WindowKey } from '@/lib/terms';
import styles from './PricingChart.module.css';

const SPOT = 200;
const SIGMA = 0.6;
const HORIZONS = ['1 h', '24 h', '3 d', '7 d'] as const satisfies readonly WindowKey[];
const LEVERAGES = Array.from({ length: 18 }, (_, i) => i + 3);
const X_TICKS = [3, 5, 10, 15, 20] as const;
const Y_TICKS = [0.2, 1, 5, 20, 100] as const;
const COMPACT_X_TICKS = [3, 10, 20] as const;
const COMPACT_Y_TICKS = [0.2, 1, 20, 100] as const;
const Y_MIN = 0.2;
const Y_MAX = 100;

interface Geometry {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const DESKTOP: Geometry = { width: 680, height: 330, left: 48, right: 18, top: 18, bottom: 42 };
const COMPACT: Geometry = { width: 360, height: 280, left: 42, right: 12, top: 16, bottom: 38 };

interface CurvePoint {
  leverage: number;
  chance: number;
  premium: bigint;
  x: number;
  y: number;
}

const xFor = (chart: Geometry, leverage: number) =>
  chart.left + ((leverage - 3) / 17) * (chart.width - chart.left - chart.right);
const yFor = (chart: Geometry, premium: number) => {
  const value = Math.max(Y_MIN, Math.min(Y_MAX, premium));
  const low = Math.log10(Y_MIN);
  const high = Math.log10(Y_MAX);
  return (
    chart.top +
    ((high - Math.log10(value)) / (high - low)) * (chart.height - chart.top - chart.bottom)
  );
};

function pathFor(curve: CurvePoint[]): string {
  return curve
    .map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
}

function areaFor(curve: CurvePoint[], bottom: number): string {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (!first || !last) return '';
  return `M${first.x.toFixed(2)},${bottom} ${curve
    .map((point) => `L${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ')} L${last.x.toFixed(2)},${bottom} Z`;
}

const axisPremium = (value: number) =>
  value < 1 ? `$${value.toFixed(2)}` : `$${value.toFixed(0)}`;

/** The premium surface: one leverage, four windows, and the curve shape that connects them. */
export function PricingChart() {
  const [leverage, setLeverage] = useState(10);
  const [windowKey, setWindowKey] = useState<(typeof HORIZONS)[number]>('24 h');
  const [compact, setCompact] = useState(false);
  const selectedWindow = HORIZONS.indexOf(windowKey);
  const selectedIndex = leverage - 3;

  // The chart gets its own compact geometry on a phone instead of shrinking its labels into
  // unreadability. It is below the fold, so the post-hydration switch is normally unseen.
  useEffect(() => {
    const media = window.matchMedia('(max-width: 640px)');
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const chart = useMemo(() => (compact ? COMPACT : DESKTOP), [compact]);
  const xTicks = compact ? COMPACT_X_TICKS : X_TICKS;
  const yTicks = compact ? COMPACT_Y_TICKS : Y_TICKS;
  const curves = useMemo(
    () =>
      HORIZONS.map((window) =>
        LEVERAGES.map((level) => {
          const point = pricingPoint(SPOT, level, WINDOWS[window], SIGMA);
          return {
            leverage: level,
            ...point,
            x: xFor(chart, level),
            y: yFor(chart, Number(point.premium) / 1e6),
          };
        }),
      ),
    [chart],
  );
  const selectedCurve = curves[selectedWindow];
  const selectedPoint = selectedCurve?.[selectedIndex] ?? selectedCurve?.[0];
  if (!selectedCurve || !selectedPoint) return null;

  const bottom = chart.height - chart.bottom;
  const labelX = Math.max(
    chart.left + 34,
    Math.min(chart.width - chart.right - 34, selectedPoint.x),
  );
  const labelY = selectedPoint.y < chart.top + 26 ? selectedPoint.y + 26 : selectedPoint.y - 18;
  const chartLabel = `Premium for 100 USDC of SOL long cover by leverage and window, logarithmic scale. Selected: ${leverage}x, ${windowKey}, ${percent(selectedPoint.chance)} chance, $${usdc(selectedPoint.premium)} premium.`;

  return (
    <div className={styles.pricingChart}>
      <div className={styles.chartHead}>
        <div className={styles.chartTerms}>
          <p>SOL long opened at $200</p>
          <p>
            <span className="mono">{leverage}x</span> · <span>{windowKey}</span>
          </p>
        </div>
        <label className={styles.leverageControl}>
          <span className={styles.leverageLabel}>
            <span id="pricing-leverage-label">Leverage</span>
            <output className="mono" htmlFor="pricing-leverage">
              {leverage}x
            </output>
          </span>
          <input
            id="pricing-leverage"
            className={styles.range}
            type="range"
            min={3}
            max={20}
            step={1}
            value={leverage}
            aria-labelledby="pricing-leverage-label"
            onChange={(event) => setLeverage(Number(event.currentTarget.value))}
            style={{
              ['--range-progress' as string]: `${((leverage - 3) / 17) * 100}%`,
            }}
          />
        </label>
      </div>

      <div className={styles.plot}>
        <p className={styles.axisNote}>
          Premium for 100 USDC <span>· log scale</span>
        </p>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          role="img"
          aria-label={chartLabel}
        >
          <g className={styles.grid}>
            {yTicks.map((tick) => (
              <line
                key={tick}
                x1={chart.left}
                x2={chart.width - chart.right}
                y1={yFor(chart, tick)}
                y2={yFor(chart, tick)}
              />
            ))}
            {xTicks.map((tick) => (
              <line
                key={tick}
                x1={xFor(chart, tick)}
                x2={xFor(chart, tick)}
                y1={chart.top}
                y2={bottom}
              />
            ))}
          </g>
          <g className={styles.axis}>
            {yTicks.map((tick) => (
              <text key={tick} x={chart.left - 8} y={yFor(chart, tick) + 3} textAnchor="end">
                {axisPremium(tick)}
              </text>
            ))}
            {xTicks.map((tick) => (
              <text key={tick} x={xFor(chart, tick)} y={bottom + 18} textAnchor="middle">
                {tick}x
              </text>
            ))}
            <text
              x={chart.left + (chart.width - chart.left - chart.right) / 2}
              y={chart.height - 2}
              textAnchor="middle"
            >
              Leverage
            </text>
          </g>
          <path className={styles.area} d={areaFor(selectedCurve, bottom)} />
          {curves.map((curve, i) => (
            <path
              key={HORIZONS[i] ?? i}
              className={styles.curve}
              data-selected={i === selectedWindow || undefined}
              d={pathFor(curve)}
            />
          ))}
          <line
            className={styles.cursor}
            x1={selectedPoint.x}
            x2={selectedPoint.x}
            y1={chart.top}
            y2={bottom}
          />
          <circle className={styles.pointRing} cx={selectedPoint.x} cy={selectedPoint.y} r={5} />
          <circle className={styles.pointCore} cx={selectedPoint.x} cy={selectedPoint.y} r={2} />
          <g className={styles.tooltip} transform={`translate(${labelX},${labelY})`}>
            <rect x={-31} y={-11} width={62} height={22} rx={4} />
            <text className={styles.tooltipText} x={0} y={3} textAnchor="middle">
              ${usdc(selectedPoint.premium)}
            </text>
          </g>
        </svg>
      </div>

      <fieldset className={styles.windows}>
        <legend className="visually-hidden">Window and model readout</legend>
        {HORIZONS.map((window) => {
          const point = pricingPoint(SPOT, leverage, WINDOWS[window], SIGMA);
          return (
            <button
              key={window}
              type="button"
              className={styles.window}
              aria-pressed={window === windowKey}
              onClick={() => setWindowKey(window)}
            >
              <span className={styles.windowTop}>
                <b>{window}</b>
                <span>{percent(point.chance)} chance</span>
              </span>
              <span className={styles.windowPrice}>
                ${usdc(point.premium)} <small>premium</small>
              </span>
            </button>
          );
        })}
      </fieldset>

      <p className="source">
        Model: exact first-passage probability, σ 60%, no drift, a SOL long opened at $200, trigger
        0.5% before liquidation, the makers’ default markup and 0.2% floor. Not a forecast; signed
        quotes are the real prices.
      </p>
    </div>
  );
}
