'use client';

// Saved in this browser only. Watching a wallet never sends anything to Kiss.
import { useEffect, useState } from 'react';
import { short } from '@/lib/format';
import {
  addWatch,
  parseWatchlist,
  removeWatch,
  serializeWatchlist,
  type WatchEntry,
} from '@/lib/watchlist';
import styles from './Watchlist.module.css';

const KEY = 'kiss:watchlist';

export function Watchlist({ current }: { current?: string }) {
  const [entries, setEntries] = useState<WatchEntry[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setEntries(parseWatchlist(window.localStorage.getItem(KEY) ?? undefined));
    setReady(true);
  }, []);

  const save = (next: WatchEntry[]) => {
    setEntries(next);
    window.localStorage.setItem(KEY, serializeWatchlist(next));
  };

  const watching = Boolean(current && entries.some((e) => e.wallet === current));

  return (
    <section className={`card ${styles.card}`} aria-labelledby="watchlist-title">
      <div className={styles.head}>
        <div>
          <h2 id="watchlist-title">Watched wallets</h2>
          <p className="source">Saved in this browser. Nothing is sent to Kiss.</p>
        </div>
        {current && ready ? (
          <button
            type="button"
            className={watching ? 'btn btn-sm' : 'btn btn-sm btn-primary'}
            onClick={() =>
              save(watching ? removeWatch(entries, current) : addWatch(entries, current))
            }
          >
            {watching ? 'Stop watching' : 'Watch this wallet'}
          </button>
        ) : null}
      </div>
      {entries.length === 0 ? (
        <p className={styles.empty}>No wallets saved yet. Open a risk report and watch it.</p>
      ) : (
        <ul className={styles.list}>
          {entries.map((entry) => (
            <li key={entry.wallet}>
              <a href={`/risk/${entry.wallet}`} className="mono">
                {short(entry.wallet, 6)}
              </a>
              <button
                type="button"
                className={styles.remove}
                onClick={() => save(removeWatch(entries, entry.wallet))}
                aria-label={`Stop watching ${short(entry.wallet, 4)}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
