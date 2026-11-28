'use client';

import { makerDelta, touchDelta } from '@kiss/pricing';
import { PublicKey } from '@solana/web3.js';
import { CLUSTER, MAKER_URLS, READOUT_SIGMA } from '@/lib/config';
import { coverPrice } from '@/lib/covers';
import { loadMakerHealth, loadPrices, type Market, marketOf } from '@/lib/data';
import { hostOf, price, short, usdc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import { loadBook } from '@/lib/rpc';
import styles from './Makers.module.css';
import { CoverTable } from './MyCovers';
import { PageHead } from './PageHead';

/** A maker's key from unvalidated health JSON: a malformed one must not take the page down. */
function makerKey(raw: string | undefined): PublicKey | undefined {
  if (!raw) return undefined;
  try {
    return new PublicKey(raw);
  } catch {
    return undefined;
  }
}

export function Makers() {
  const now = useChainNow();
  const health = usePoll(() => loadMakerHealth(MAKER_URLS), 15_000, 'makers');
  const prices = usePoll(loadPrices, 5_000, 'prices');
  const book = usePoll(loadBook, 15_000, 'book');

  const free = book.data?.makers.reduce((s, m) => s + m.free, 0n) ?? 0n;
  const armed = book.data?.covers.filter((c) => c.cover.status === 'armed') ?? [];
  const escrow = armed.reduce((s, c) => s + c.cover.payout, 0n);
  const latest = [...(book.data?.covers ?? [])]
    .sort((a, b) => b.cover.windowStart - a.cover.windowStart)
    .slice(0, 8);

  return (
    <div className="frame page">
      <PageHead
        title="Makers"
        lead="Makers sell cover for a premium and lock the rest of every payout in the vault the moment a cover is bought. None of them can default: the payout exists before the cover does."
      />

      <section aria-labelledby="solvency-title" className={`card ${styles.solvency}`}>
        <h2 id="solvency-title" className={styles.sectionTitle}>
          The vault, from chain
        </h2>
        {book.data ? (
          <p className={styles.equation}>
            <span>
              <b className="mono">{usdc(book.data.vault)}</b>
              <span>in the vault</span>
            </span>
            <span className={styles.op}>
              {book.data.vault === free + escrow
                ? '='
                : book.data.vault > free + escrow
                  ? '>'
                  : '<'}
            </span>
            <span>
              <b className="mono">{usdc(free)}</b>
              <span>makers’ free capital</span>
            </span>
            <span className={styles.op}>+</span>
            <span>
              <b className="mono">{usdc(escrow)}</b>
              <span>
                escrowed for {armed.length} armed cover{armed.length === 1 ? '' : 's'}
              </span>
            </span>
          </p>
        ) : book.error ? (
          <p className="notice" data-tone="warn">
            <strong>Couldn’t read the vault on {CLUSTER}.</strong> {book.error}
          </p>
        ) : (
          <span className="skeleton" style={{ height: 28, width: 480, maxWidth: '100%' }} />
        )}
        {book.data && book.data.vault < free + escrow ? (
          <p className="notice" data-tone="warn">
            <strong>The vault reads short of what it owes.</strong> These reads aren’t atomic, so a
            proof landing between them shows this for one refresh. If it persists, the keeper raises
            an alarm and the admin pauses new fills.
          </p>
        ) : null}
        <p className="source">
          USDC on {CLUSTER}. Invariant I1 of the protocol, checked in this browser from chain reads.
          Anyone can send USDC to the vault, so on a live cluster it can only be ≥.
        </p>
      </section>

      <section aria-labelledby="makers-title" className={`card ${styles.section}`}>
        <h2 id="makers-title" className={styles.sectionTitle}>
          Quoting now
        </h2>
        {MAKER_URLS.length === 0 ? (
          <p className="notice">No makers are configured for this deployment.</p>
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard (WCAG 2.1.1)
          <section className={`${styles.table} ${styles.flush}`} tabIndex={0} aria-label="Makers">
            <table>
              <thead>
                <tr>
                  <th scope="col">Maker</th>
                  <th scope="col">Quoting</th>
                  <th scope="col" className={styles.num}>
                    Free
                  </th>
                  <th scope="col" className={styles.num}>
                    Armed exposure
                  </th>
                  <th scope="col" className={styles.num}>
                    Settled result
                  </th>
                  <th scope="col">Model delta, suggested hedge</th>
                </tr>
              </thead>
              <tbody>
                {(health.data ?? MAKER_URLS.map((url) => ({ url, ok: false }) as const)).map(
                  (h) => {
                    const key = makerKey('maker' in h ? h.maker : undefined);
                    const account = key
                      ? book.data?.makers.find((m) => m.authority.equals(key))
                      : undefined;
                    const mine = key
                      ? (book.data?.covers ?? []).filter((c) => c.cover.maker.equals(key))
                      : [];
                    const live = mine.filter((c) => c.cover.status === 'armed');
                    const exposure = live.reduce((s, c) => s + c.cover.payout, 0n);
                    // A maker keeps the premium when a cover expires and loses payout − premium
                    // when it trips; armed covers aren't settled yet.
                    const kept = mine.filter((c) => c.cover.status === 'expired');
                    const paid = mine.filter((c) => c.cover.status === 'tripped');
                    const settled =
                      kept.reduce((s, c) => s + c.cover.premium, 0n) -
                      paid.reduce((s, c) => s + c.cover.payout - c.cover.premium, 0n);
                    const deltas = new Map<string, number>();
                    for (const { cover } of live) {
                      const market = marketOf(cover.feedId);
                      if (!market) continue;
                      const spot = prices.data?.[market]?.price;
                      const t = cover.windowEnd - Math.max(now, cover.windowStart);
                      if (!spot || t <= 0) continue;
                      const dPdS = touchDelta(
                        spot,
                        coverPrice(cover, cover.barrier),
                        READOUT_SIGMA[market],
                        t,
                        cover.direction,
                      );
                      deltas.set(
                        market,
                        (deltas.get(market) ?? 0) + makerDelta(Number(cover.payout) / 1e6, dPdS),
                      );
                    }
                    // A delta under a ten-thousandth of a coin rounds to nothing to hedge.
                    for (const [m, d] of deltas) if (Math.abs(d) < 1e-4) deltas.delete(m);
                    return (
                      <tr key={h.url}>
                        <th scope="row">
                          <span className={styles.name}>
                            {'name' in h && h.name ? `Maker ${h.name}` : hostOf(h.url)}
                          </span>
                          <span className={`${styles.key} mono`}>
                            {key ? short(key, 6) : h.url}
                          </span>
                        </th>
                        <td>
                          {health.loading && !health.data ? (
                            <span role="status">checking…</span>
                          ) : (
                            <>
                              <span className="status" data-status={h.ok ? 'armed' : 'expired'}>
                                {h.ok ? 'quoting' : 'down'}
                              </span>
                              {'priceAgeMs' in h && typeof h.priceAgeMs === 'number' ? (
                                <span className={styles.sub}>
                                  price {(h.priceAgeMs / 1000).toFixed(1)}s old
                                </span>
                              ) : null}
                            </>
                          )}
                        </td>
                        <td className={`${styles.num} mono`}>
                          {account ? usdc(account.free) : '–'}
                        </td>
                        <td className={`${styles.num} mono`}>
                          {usdc(exposure)}
                          <span className={styles.sub}>{live.length} covers</span>
                        </td>
                        <td className={`${styles.num} mono`}>
                          {settled < 0n ? '−' : settled > 0n ? '+' : ''}
                          {usdc(settled < 0n ? -settled : settled)}
                          <span className={styles.sub}>
                            {kept.length} expired · {paid.length} tripped
                          </span>
                        </td>
                        <td>
                          {deltas.size === 0 ? (
                            <span className={styles.sub}>flat</span>
                          ) : (
                            [...deltas].map(([m, d]) => (
                              <span key={m} className={styles.hedge}>
                                <span className="mono">
                                  {d >= 0 ? 'long' : 'short'} {Math.abs(d).toFixed(4)} {m}
                                </span>
                                <span className={styles.sub}>
                                  hedge: {d >= 0 ? 'short' : 'long'} {Math.abs(d).toFixed(3)} {m}
                                  -PERP (~$
                                  {price(Math.abs(d) * (prices.data?.[m as Market]?.price ?? 0))})
                                </span>
                              </span>
                            ))
                          )}
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </section>
        )}
        <p className="source">
          Free balances and covers: {CLUSTER} reads. Settled result: premiums kept on expired covers
          less payout − premium on tripped ones. Delta and hedge: model (σ 65% SOL, 60% ETH, 45%
          BTC, no drift), for information only; Kiss never trades a hedge. Near the trigger and near
          expiry a digital cover’s delta swings hard, which is why makers price with a markup
          instead.
        </p>
      </section>

      <section aria-labelledby="latest-title" className={`card ${styles.section}`}>
        <h2 id="latest-title" className={styles.sectionTitle}>
          Latest covers
        </h2>
        {latest.length > 0 ? (
          <div className={styles.flush}>
            <CoverTable covers={latest} now={now} />
          </div>
        ) : (
          <p className="hint">{book.data ? `No covers on ${CLUSTER} yet.` : '…'}</p>
        )}
        <p className="source">
          Every buyer’s covers on {CLUSTER}, newest first. Open one for its terms as filled; a
          tripped one shows the signed price that paid it.
        </p>
      </section>
    </div>
  );
}
