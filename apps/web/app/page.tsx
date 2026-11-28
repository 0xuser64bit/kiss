import { askFor, DEFAULT_POLICY, premiumFor, touchProbability } from '@kiss/pricing';
import Link from 'next/link';
import { KissMark } from '@/components/Brand';
import { ArrowIcon } from '@/components/Icons';
import { LiveProof, RiskInstrument, VaultLive } from '@/components/Landing';
import styles from '@/components/Landing.module.css';
import { LatestTouch } from '@/components/LatestTouch';
import { CLUSTER } from '@/lib/config';
import { percent, usdc } from '@/lib/format';

const HORIZONS = [
  ['1 hour', 3_600],
  ['24 hours', 86_400],
  ['3 days', 259_200],
  ['7 days', 604_800],
] as const;
const POSITIONS = [
  ['5x long', 162],
  ['10x long', 182],
  ['20x long', 191],
] as const;

const STEPS = [
  {
    title: 'Pick a trigger',
    body: 'Kiss reads your Jupiter Perps position from mainnet and sets the trigger 0.5% before its liquidation price. Or choose any price and side.',
  },
  {
    title: 'Makers race',
    body: 'Competing makers answer with signed quotes within a second. Your browser checks every signature and term before it shows you a premium.',
  },
  {
    title: 'One transaction',
    body: 'The program verifies the quote on-chain, takes your premium and locks the maker’s side. The whole payout sits in the vault before the cover exists.',
  },
  {
    title: 'Touched, or not',
    body: 'If Pyth prints at your trigger inside the window, anyone can prove it and you’re paid in that instruction. If not, the escrow goes back to the maker.',
  },
];

const FAQ = [
  [
    'Is this insurance?',
    'No. A cover is a fully collateralized binary contract: it pays a fixed amount of USDC if Pyth’s price touches your trigger during the window. There are no claims and no assessors; a signed price decides.',
  ],
  [
    'What if nobody proves the touch?',
    'Kiss’s keeper proves from every Pyth price, and if it missed a moment (a restart, a dropped connection) it checks every second of the window again in Pyth’s signed history. Anyone else can prove too, from the cover’s page or a terminal. A touch that nobody proves before the grace period ends expires to the maker.',
  ],
  [
    'Does Kiss touch my perp position?',
    'Never. It only reads your position to suggest a trigger. A payout lands in your wallet as USDC, and what you do with it is yours.',
  ],
  [
    'Why might a cover not match my liquidation exactly?',
    'Jupiter liquidates on its own oracle; Kiss triggers on Pyth. The default trigger sits 0.5% before your liquidation price to narrow the gap, and the app says so beside the number.',
  ],
  [
    'Is it live?',
    `Yes, on ${CLUSTER}: two makers and a keeper run around the clock, and covers settle in test USDC. Prices and positions are real mainnet data.`,
  ],
] as const;

export default function Home() {
  return (
    <>
      <section className={styles.hero}>
        <div className={`frame ${styles.heroGrid}`}>
          <div className={styles.heroCopy}>
            <h1 className={styles.headline}>
              Set a <span className={styles.kiss}>kiss</span> at your liquidation price.
            </h1>
            <p className={styles.lead}>
              Liquidation cover for Solana perps. Pick a trigger and a window, take the best of
              competing signed quotes, and the whole payout is locked on-chain in one transaction.
              If Pyth’s price touches your trigger, you’re paid in the same instruction.
            </p>
            <div className={styles.ctas}>
              <Link className="btn btn-primary btn-lg" href="/cover">
                Get covered
                <ArrowIcon />
              </Link>
              <a className="btn btn-lg" href="#proof">
                See a real payout
              </a>
            </div>
            {CLUSTER !== 'mainnet' ? (
              <p className={styles.tryNote}>
                Try it in a minute on {CLUSTER}: a burner wallet and test USDC are one click away,
                no extension needed.
              </p>
            ) : null}
            <div className={styles.heroLatest}>
              <LatestTouch />
            </div>
          </div>
          <RiskInstrument />
        </div>
      </section>

      <section id="proof" className={styles.section} aria-labelledby="proof-title">
        <div className={`frame ${styles.split}`}>
          <div className={styles.sectionHead}>
            <h2 id="proof-title" className={styles.title}>
              A touch is a proof, and the proof pays.
            </h2>
            <p className={styles.body}>
              No committee and no single exchange’s candle. A cover pays when someone posts a signed
              Pyth price from inside its window that reaches the trigger. The program checks the
              signatures, the feed, the time and the price itself, then pays the buyer in the same
              instruction. This is the latest one, read from chain as you load the page.
            </p>
          </div>
          <LiveProof />
        </div>
      </section>

      <section id="how" className={styles.section} aria-labelledby="how-title">
        <div className="frame">
          <div className={styles.sectionHead}>
            <h2 id="how-title" className={styles.title}>
              From trigger to payout
            </h2>
            <p className={styles.body}>
              One cover per trade: your trigger, your window, your payout. Nothing is pooled.
            </p>
          </div>
          <ol className={styles.steps}>
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className={styles.stepIndex} aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="market" className={styles.section} aria-labelledby="market-title">
        <div className={`frame ${styles.split}`}>
          <div className={styles.sectionHead}>
            <h2 id="market-title" className={styles.title}>
              A cover is a market with two sides and no middle.
            </h2>
            <p className={styles.body}>
              One price, one window: the buyer pays a premium for a fixed payout if Pyth touches
              their trigger; a maker sells it, with the whole payout locked at the fill. Not a list
              of strikes — any price at two decimals, any window from ten minutes to seven days,
              each priced by competing makers. And settlement is not one exchange’s candle or a
              committee: a signed Pyth update from inside the window, posted by anyone, settles it
              in the same instruction.
            </p>
          </div>
          <div className={styles.faq}>
            <details>
              <summary>Read as a prediction market</summary>
              <p>
                A cover is a binary contract on a price event, so the mechanism is a prediction
                market’s: two sides, a fixed payout, a verifiable resolution. Kiss points it at
                traders covering liquidation risk, so the terms follow the trade — your trigger,
                your window — instead of a strike list.
              </p>
            </details>
            <details>
              <summary>What resolution doesn’t depend on</summary>
              <p>
                Not one venue’s candles, which can be pushed on in the last seconds; not a committee
                that votes. A 3-of-5 Pyth signer quorum publishes the price, the program checks it
                against the cover’s own window, feed and confidence limit, and anyone can re-run the
                same check.
              </p>
            </details>
            <details>
              <summary>Why every payout is escrowed first</summary>
              <p>
                Pooled prediction books can owe more than they hold; a book with zero leverage never
                can. Kiss escrows the full payout before the cover exists, so there is no pool to
                drain and no bad debt to socialize.
              </p>
            </details>
          </div>
        </div>
      </section>

      <section id="vault" className={styles.section} aria-labelledby="vault-title">
        <div className="frame">
          <div className={styles.sectionHead}>
            <h2 id="vault-title" className={styles.title}>
              No maker can default. Here is the vault, live.
            </h2>
            <p className={styles.body}>
              There is no pool, no leverage on covers and no liquidation engine. Every payout is
              escrowed when the cover is bought, so the vault holds exactly what it owes: read from{' '}
              {CLUSTER} in your browser right now, and checked after every step of the protocol’s
              randomized tests.
            </p>
          </div>
          <VaultLive />
          <p className={`source ${styles.after}`}>
            USDC on {CLUSTER} (test USDC). Anyone can send USDC to the vault, so on a live cluster
            it can only ever read ≥. <Link href="/makers">See each maker</Link>
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="pricing-title">
        <div className={`frame ${styles.split}`}>
          <div className={styles.sectionHead}>
            <h2 id="pricing-title" className={styles.title}>
              Cheap for a night. Expensive for a week.
            </h2>
            <p className={styles.body}>
              The chance of liquidation is free to see before you buy, and the price follows it
              honestly. Cover is cheap for a short window at moderate leverage and dear for 20x or a
              week. It is built for the trader covering a night, a weekend or a CPI print.
            </p>
          </div>
          <div className={styles.tableWrap}>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard (WCAG 2.1.1) */}
            <section className={styles.scroller} tabIndex={0} aria-label="Pricing table">
              <table className={styles.table}>
                <caption className="visually-hidden">
                  Chance of touching the liquidation price, and the premium for 100 USDC of cover
                </caption>
                <thead>
                  <tr>
                    <th scope="col">SOL long at $200</th>
                    {HORIZONS.map(([label]) => (
                      <th key={label} scope="col">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {POSITIONS.map(([label, trigger]) => (
                    <tr key={label}>
                      <th scope="row">
                        {label}
                        <span>trigger ${trigger}</span>
                      </th>
                      {HORIZONS.map(([h, secs]) => {
                        const p = touchProbability(200, trigger, 0.6, secs, 'down');
                        return (
                          <td key={h}>
                            <span className="mono">{percent(p)}</span>
                            <span className="mono">
                              {usdc(premiumFor(100_000_000n, askFor(p, DEFAULT_POLICY)))}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <p className="source">
              Each cell: the chance of a touch, then the premium for 100 USDC of cover. Model: exact
              first-passage probability, σ 60%, no drift, the makers’ default markup. Not a
              forecast; the makers’ signed quotes are the real prices.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="solana-title">
        <div className="frame">
          <div className={styles.sectionHead}>
            <h2 id="solana-title" className={styles.title}>
              Why Solana fits this cover
            </h2>
          </div>
          <div className={styles.reasons}>
            <div>
              <h3>Pyth’s pull oracle</h3>
              <p>
                Any signed price from inside the window can be posted and verified on-chain, so a
                touch is a proof that anyone can submit and anyone can re-run.
              </p>
            </div>
            <div>
              <h3>Quotes verified in the fill</h3>
              <p>
                The Ed25519 precompile and instruction introspection let the program verify a
                maker’s off-chain quote in the very transaction that fills it. RFQ, fully on-chain.
              </p>
            </div>
            <div>
              <h3>A contract for your trade</h3>
              <p>
                Every trader gets a contract with their own trigger and window, instead of a shared
                market with a handful of strikes.
              </p>
            </div>
            <div>
              <h3>Positions in the open</h3>
              <p>
                Kiss reads public Jupiter Perps positions from mainnet and computes an estimated
                liquidation price. Borrow fees move it over time. Read-only, always.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="faq-title">
        <div className={`frame ${styles.split}`}>
          <div className={styles.sectionHead}>
            <h2 id="faq-title" className={styles.title}>
              Questions, answered plainly
            </h2>
            <p className={styles.body}>
              The rest, including what Kiss can’t promise, is in{' '}
              <Link href="/how">How it works</Link>.
            </p>
          </div>
          <div className={styles.faq}>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.close} aria-labelledby="close-title">
        <div className={`frame ${styles.closeInner}`}>
          <h2 id="close-title">Cover the overnight. The weekend. The CPI print.</h2>
          <Link className={`btn btn-lg ${styles.closeCta}`} href="/cover">
            Get covered
            <ArrowIcon />
          </Link>
          <KissMark size={420} className={styles.closeMark} />
        </div>
      </section>
    </>
  );
}
