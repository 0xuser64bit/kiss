import Link from 'next/link';
import { KissMark } from '@/components/Brand';
import { ArrowIcon } from '@/components/Icons';
import { LiveProof, RiskInstrument, VaultLive } from '@/components/Landing';
import styles from '@/components/Landing.module.css';
import { LatestTouch } from '@/components/LatestTouch';
import { Lifecycle } from '@/components/Lifecycle';
import { Limits } from '@/components/Limits';
import { PricingChart } from '@/components/PricingChart';
import { LiveServiceStatus } from '@/components/ServiceStatus';
import { CLUSTER } from '@/lib/config';

const FAQ = [
  [
    'Is this insurance?',
    'No. A cover is a fully collateralized binary contract: it pays a fixed amount of USDC if a valid signed Pyth price touches your trigger during the window and is posted by the grace deadline. There are no claims and no assessors; the program checks the proof.',
  ],
  [
    'Is this a prediction market?',
    'The mechanism is a two-sided binary contract on a price event, with a fixed payout and verifiable resolution. Kiss points it at a trader’s own liquidation risk, so the terms are your trigger, window and payout — not a list of strikes.',
  ],
  [
    'Does Kiss touch my perp position?',
    'Never. It only reads your position to suggest a trigger. A payout lands in your wallet as USDC, and what you do with it is yours.',
  ],
  [
    'Is it live?',
    `Yes, on ${CLUSTER}: two makers and a keeper serve it, and covers settle in ${CLUSTER === 'mainnet' ? 'USDC' : 'test USDC'}. Prices and positions are real mainnet data.`,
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
              quote, and one transaction locks the whole payout on-chain. If a valid signed Pyth
              proof at or beyond your line is posted by the grace deadline, the program pays the
              buyer in that instruction.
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
            <LiveServiceStatus compact />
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
              escrowed when the cover is bought, so a consistent snapshot holds at least what it
              owes. The ledger below is a sampled read from {CLUSTER} in your browser; the
              protocol’s randomized tests check the same invariant after every step.
            </p>
          </div>
          <VaultLive />
          <p className={`source ${styles.after}`}>
            USDC on {CLUSTER}
            {CLUSTER === 'mainnet' ? '' : ' (test USDC)'}. The vault, makers and covers are sampled
            separately, so a transaction between reads can briefly tear the equation. Anyone can
            send USDC to the vault, so a settled snapshot can only read ≥.{' '}
            <Link href="/makers">See each maker</Link>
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
              The chance of touching your trigger is free to see before you buy, and the price
              follows it honestly. Cover is cheap for a short window at moderate leverage and dear
              for 20x or a week. It is built for the trader covering a night, a weekend or a CPI
              print.
            </p>
          </div>
          <PricingChart />
        </div>
      </section>

      <section id="limits" className={styles.limitsSection} aria-labelledby="limits-title">
        <div className="frame">
          <div className={styles.sectionHead}>
            <h2 id="limits-title" className={styles.title}>
              What Kiss can’t promise
            </h2>
            <p className={styles.body}>
              The contract is exact. The world around it isn’t. These are the three gaps that matter
              most.
            </p>
          </div>
          <Limits />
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
          <p className={styles.closeNote}>
            Fully collateralized. Signed quotes. A Pyth proof anyone can post.
          </p>
          <KissMark size={420} className={styles.closeMark} />
        </div>
      </section>
    </>
  );
}
