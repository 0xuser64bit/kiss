'use client';

import styles from './Segmented.module.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/** A segmented control made of native radios: arrow keys, focus and form semantics for free. */
export function Segmented<T extends string>(props: {
  name: string;
  legend: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  /** Show the legend above the control instead of keeping it for screen readers only. */
  showLegend?: boolean;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={props.showLegend ? styles.legend : 'visually-hidden'}>
        {props.legend}
      </legend>
      <div className={styles.segments}>
        {props.options.map((o) => (
          <label key={o.value} className={styles.segment}>
            <input
              type="radio"
              name={props.name}
              value={o.value}
              checked={props.value === o.value}
              disabled={o.disabled}
              onChange={() => props.onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
