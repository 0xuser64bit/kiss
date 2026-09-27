'use client';

import { touchProbability } from '@kiss/pricing';
import { Fragment, type ReactNode, useMemo } from 'react';
import { distance, percent, price } from '@/lib/format';
import styles from './Ladder.module.css';

export interface LadderProps {
  symbol: string;
  spot: number | undefined;
  trigger: number | undefined;
  /** `down` covers a fall to the trigger, `up` a rise. */
  direction: 'down' | 'up';
  /** When true, only the rungs on `direction`'s side of spot can be picked. */
  directionLocked: boolean;
  liquidation?: number | undefined;
  entry?: number | undefined;
  sigma: number;
  windowSecs: number;
  windowLabel: string;
  onPick: (price: number, direction: 'down' | 'up') => void;
  /** Rendered under the trigger rung: the makers' offers. */
  offers?: ReactNode;
  rungCount?: number;
}

/** A step of 1, 2, 2.5 or 5 × 10^k. */
function niceStep(raw: number): number {
  const exp = 10 ** Math.floor(Math.log10(raw));
  const f = raw / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

export function ladderRungs(points: number[], count: number): { rungs: number[]; step: number } {
  const finite = points.filter((p) => Number.isFinite(p) && p > 0);
  if (finite.length === 0) return { rungs: [], step: 1 };
  let lo = Math.min(...finite);
  let hi = Math.max(...finite);
  if (hi - lo < hi * 0.01) {
    hi *= 1.02;
    lo *= 0.98;
  }
  const pad = (hi - lo) * 0.16;
  const step = niceStep((hi - lo + 2 * pad) / (count - 1));
  const top = Math.ceil((hi + pad) / step) * step;
  const rungs = Array.from({ length: count }, (_, i) =>
    Number((top - i * step).toPrecision(12)),
  ).filter((p) => p > 0);
  return { rungs, step };
}

/** The rung whose half-step band holds `value`. */
function rungOf(value: number | undefined, rungs: number[], step: number): number {
  if (value === undefined || !Number.isFinite(value)) return -1;
  return rungs.findIndex((r) => value >= r - step / 2 && value < r + step / 2);
}

export function Ladder(props: LadderProps) {
  const { spot, trigger, direction, sigma, windowSecs } = props;
  const count = props.rungCount ?? 21;
  const { rungs, step } = useMemo(
    () =>
      ladderRungs(
        [
          spot ?? Number.NaN,
          trigger ?? Number.NaN,
          props.liquidation ?? Number.NaN,
          props.entry ?? Number.NaN,
        ],
        count,
      ),
    [spot, trigger, props.liquidation, props.entry, count],
  );
  if (spot === undefined || rungs.length === 0) {
    return (
      <div className={styles.ladder} aria-busy="true">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className={styles.rung}>
            <span className="skeleton" style={{ width: 64, height: 12 }} />
          </div>
        ))}
      </div>
    );
  }

  const spotRow = rungOf(spot, rungs, step);
  const triggerRow = rungOf(trigger, rungs, step);
  const liqRow = rungOf(props.liquidation, rungs, step);
  const entryRow = rungOf(props.entry, rungs, step);

  const sideOf = (p: number): 'down' | 'up' | null => (p < spot ? 'down' : p > spot ? 'up' : null);
  const pickable = (p: number, i: number) => {
    const side = sideOf(p);
    return i !== spotRow && side !== null && (!props.directionLocked || side === direction);
  };

  return (
    <div className={styles.frame}>
      <div className={styles.header} aria-hidden="true">
        <span>{props.symbol}</span>
        <span />
        <span>Chance of touching in {props.windowLabel}</span>
      </div>
      {/* Native radios: the browser supplies arrow keys and skips the rungs that can't be picked.
          The offers sit beside the trigger rung, not inside it, so their buttons never pick a rung. */}
      <fieldset className={styles.ladder}>
        <legend className="visually-hidden">
          Trigger price for {props.symbol}. Arrow keys move the trigger one rung.
        </legend>
        {rungs.map((p, i) => {
          const side = sideOf(p);
          const isSpot = i === spotRow;
          const isTrigger = i === triggerRow;
          // The trigger rung shows the chance at the exact trigger, as the headline does.
          const at = isTrigger && trigger !== undefined ? trigger : p;
          const chance =
            isSpot || side === null ? 1 : touchProbability(spot, at, sigma, windowSecs, side);
          const canPick = pickable(p, i);
          const dimmed = props.directionLocked && side !== null && side !== direction && !isSpot;
          return (
            <Fragment key={p}>
              <label
                className={styles.rung}
                data-trigger={isTrigger || undefined}
                data-spot={isSpot || undefined}
                data-dim={dimmed || undefined}
              >
                <input
                  type="radio"
                  name="trigger-rung"
                  className="visually-hidden"
                  checked={isTrigger}
                  disabled={!canPick}
                  onChange={() => props.onPick(p, side ?? direction)}
                />
                <span className={styles.price}>{price(p)}</span>
                <span className={styles.marks}>
                  {isSpot ? (
                    <span className={styles.spot}>
                      <svg viewBox="0 0 8 10" width="8" height="10" aria-hidden="true">
                        <path d="M0 0l8 5-8 5z" fill="currentColor" />
                      </svg>
                      Spot {price(spot)}
                    </span>
                  ) : null}
                  {isTrigger && trigger !== undefined ? (
                    <span className={styles.triggerMark}>
                      Trigger {price(trigger)} <em>{distance(spot, trigger)}</em>
                    </span>
                  ) : null}
                  {i === liqRow && props.liquidation !== undefined ? (
                    <span className={styles.mark}>
                      Liquidation {price(props.liquidation)}{' '}
                      <em>{distance(spot, props.liquidation)}</em>
                    </span>
                  ) : null}
                  {i === entryRow && props.entry !== undefined ? (
                    <span className={styles.mark}>Entry {price(props.entry)}</span>
                  ) : null}
                </span>
                <span className={styles.touch}>
                  {isSpot ? (
                    <span className={styles.spotNote}>now</span>
                  ) : (
                    <>
                      <span
                        className={styles.bar}
                        style={{ ['--p' as string]: String(Math.min(1, chance)) }}
                      />
                      <span className={styles.chance}>{percent(chance)}</span>
                    </>
                  )}
                </span>
              </label>
              {isTrigger && props.offers ? (
                <div className={styles.offers}>{props.offers}</div>
              ) : null}
            </Fragment>
          );
        })}
      </fieldset>
      <p className="source">
        Chances: model, σ {Math.round(sigma * 100)}%, no drift, from the live Pyth price. Pick a
        rung, or use the arrow keys, to move the trigger.
      </p>
    </div>
  );
}
