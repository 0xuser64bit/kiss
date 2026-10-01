import type { ReactNode } from 'react';
import styles from './PageHead.module.css';

/** Every app page opens the same way: a title, a line on what it shows, and its actions. */
export function PageHead(props: { title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <header className={styles.head}>
      <div className={styles.text}>
        <h1 className={styles.title}>{props.title}</h1>
        {props.lead ? <p className={styles.lead}>{props.lead}</p> : null}
      </div>
      {props.children ? <div className={styles.actions}>{props.children}</div> : null}
    </header>
  );
}
