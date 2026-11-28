import Link from 'next/link';
import { KissMark } from '@/components/Brand';
import { ArrowIcon } from '@/components/Icons';
import { LiveProof, RiskInstrument, VaultLive } from '@/components/Landing';
import styles from '@/components/Landing.module.css';
import { LatestTouch } from '@/components/LatestTouch';
import { Lifecycle } from '@/components/Lifecycle';
import { PricingChart } from '@/components/PricingChart';
import { CLUSTER } from '@/lib/config';

const FAQ = [
  [
    'Is this insurance?',
    'No. A cover is a fully collateralized binary contract: it pays a fixed amount of USDC if Pyth’s price touches your trigger during the window. There are no claims and no assessors; a signed price decides.',
  ],
  [
    'Is this a prediction market?',
    'The mechanism is a two-sided binary contract on a price event, with a fixed payout and verifiable resolution. Kiss points it at a trader’s own liquidation risk, so the terms are your trigger, window and payout — not a list of strikes.',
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
              Liquidation cover for Solana perps. Set the price and the window; competing makers
              quote, and one transaction locks the whole payout on-chain. If Pyth touches your line,
              the signed price pays you in that instruction.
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
              <LatestTouch variant="line" />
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
              A touch is a signed Pyth price, not a committee’s vote or an exchange’s candle. Anyone
              can post it; the program checks it against the cover’s own feed, window, confidence
              limit and trigger, then pays the buyer in the same instruction. This is the latest
              one, read from chain as you load the page.
            </p>
          </div>
          <LiveProof />
        </div>
      </section>

      <section id="how" className={styles.section} aria-labelledby="how-title">
        <div className="frame">
          <div className={styles.sectionHead}>
            <h2 id="how-title" className={styles.title}>
              The life of a cover
            </h2>
            <p className={styles.body}>
              From a line on a chart to USDC in a wallet: your trigger, your window, your payout.
              Nothing is pooled.
            </p>
          </div>
          <Lifecycle />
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
            USDC on {CLUSTER}
            {CLUSTER === 'mainnet' ? '' : ' (test USDC)'}. Anyone can send USDC to the vault, so on
            a live cluster it can only ever read ≥. <Link href="/makers">See each maker</Link>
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
          <PricingChart />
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
