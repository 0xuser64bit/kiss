import { touchProbability } from '@kiss/pricing';
import Link from 'next/link';
import { ArrowIcon, CheckIcon } from '@/components/Icons';
import { PageHead } from '@/components/PageHead';
import { COVER_CLUSTER_LABEL, DEPLOYMENT, explorerUrl } from '@/lib/config';
import { percent } from '@/lib/format';
import styles from './how.module.css';

export const metadata = { title: 'How it works' };

const HORIZONS = [
  ['1 h', 3_600],
  ['24 h', 86_400],
  ['3 d', 259_200],
  ['7 d', 604_800],
] as const;
const POSITIONS = [
  ['5x long', 162],
  ['10x long', 182],
  ['20x long', 191],
] as const;

const SECTIONS = [
  ['steps', 'From trigger to payout'],
  ['collateral', 'Why no maker can default'],
  ['proof', 'How a touch is proven'],
  ['numbers', 'Honest numbers'],
  ['after', 'After it ends'],
  ['limits', 'What Kiss can’t promise'],
  ['check', 'Check it yourself'],
] as const;

export default function HowPage() {
  const program = DEPLOYMENT.programId.toBase58();
  return (
    <div className="frame page">
      <PageHead
        title="How it works"
        lead="Kiss sells cover to perps traders: a contract that pays a fixed amount of USDC if the Pyth price touches your trigger during a window you choose. It is fully collateralized, quoted by competing makers, and resolved by a signed price anyone can post."
      />

      <div className={styles.layout}>
        <nav className={styles.toc} aria-label="On this page">
          <p className="label">On this page</p>
          <ol>
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`}>{title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <article className={styles.article}>
          <section id="steps">
            <h2>From trigger to payout</h2>
            <ol className={styles.steps}>
              <li>
                <b>Pick a trigger.</b> Kiss reads your Jupiter Perps position (SOL, ETH or BTC) from
                mainnet and puts the trigger 0.5% before its liquidation price, or you choose one.
                The ladder shows the chance of touching every level.
              </li>
              <li>
                <b>Get signed quotes.</b> Each maker answers with a 229-byte quote signed with its
                key. Your browser checks the signature and every term before it shows a premium.
              </li>
              <li>
                <b>Buy in one transaction.</b> The program verifies the maker’s signature on-chain,
                takes your premium, and locks the rest of the payout from the maker’s balance. The
                payout is escrowed before the cover exists.
              </li>
              <li>
                <b>Touched, or not.</b> If a Pyth price inside the window reaches the trigger,
                anyone can post it and the program pays you in the same instruction. If none does by
                the end of a short grace period, the escrow returns to the maker.
              </li>
            </ol>
          </section>

          <figure className={styles.flow} aria-labelledby="flow-caption">
            <div className={styles.fill}>
              <div className={styles.party}>
                <b>Buyer</b>
                <span>pays the premium</span>
              </div>
              <span className={styles.flowArrow}>
                <span>premium</span>
                <ArrowIcon />
              </span>
              <div className={`${styles.party} ${styles.vault}`}>
                <b>Vault</b>
                <span>holds the whole payout</span>
              </div>
              <span className={`${styles.flowArrow} ${styles.flowArrowBack}`}>
                <span>payout − premium</span>
                <ArrowIcon />
              </span>
              <div className={styles.party}>
                <b>Maker</b>
                <span>from its free balance</span>
              </div>
            </div>
            <p className={styles.armed}>
              <span className="status" data-status="armed">
                Armed
              </span>
              One transaction: the cover exists only once its payout is in the vault.
            </p>
            <div className={styles.outcomes}>
              <div>
                <span className="status" data-status="tripped">
                  Tripped
                </span>
                <p>
                  A signed Pyth price inside the window reaches the trigger. Anyone posts it; the
                  vault pays the buyer the payout in that instruction.
                </p>
              </div>
              <div>
                <span className="status" data-status="expired">
                  Expired
                </span>
                <p>
                  No proof by the window’s end plus the grace period. Anyone settles it; the escrow
                  returns to the maker’s free balance.
                </p>
              </div>
            </div>
            <figcaption id="flow-caption" className="source">
              Where the money is at each step. One transition per cover, never both.
            </figcaption>
          </figure>

          <section id="collateral">
            <h2>Why no maker can default</h2>
            <p>
              There is no pool, no leverage on covers and no liquidation engine. At the moment you
              buy, the vault holds your whole payout: your premium plus the maker’s collateral. The
              protocol checks, after every step of 12,800-step randomized tests, that the vault
              always equals the makers’ free balances plus every armed payout, to the unit. The{' '}
              <Link href="/makers">Makers page</Link> runs the same check against the live chain.
            </p>
          </section>

          <section id="proof">
            <h2>How a touch is proven</h2>
            <p>
              A Pyth price update counts only if all of these hold, checked by the program itself:
            </p>
            <ul className={styles.rules}>
              {[
                'It is fully verified by Pyth’s signer quorum.',
                'It is for the cover’s feed and exponent.',
                'It was published inside the window, which opens three seconds after your purchase, so a price you saw before buying never counts.',
                'Its confidence interval is within the cover’s limit.',
                'Its price is at or beyond the trigger.',
                'It is submitted before the grace period ends.',
              ].map((rule) => (
                <li key={rule}>
                  <CheckIcon />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
            <p>
              Kiss’s keeper proves a touch the moment one prints. Every second of a window gets
              checked: any stretch it didn’t watch live (a restart, a dropped connection, a proof
              that failed to land) it goes back over in Pyth’s signed history, a minute at a time,
              and proves from there. You don’t have to trust it either: the same proof can be posted
              by you or anyone, from any signed update in the window, and every open cover’s page
              has a button for it.
            </p>
          </section>

          <section id="numbers">
            <h2>Honest numbers</h2>
            <p>
              Chance of touching the liquidation price for a SOL long opened at $200, with
              volatility at 60% (model: exact first-passage probability, no drift):
            </p>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard (WCAG 2.1.1) */}
            <section className={styles.tableWrap} tabIndex={0} aria-label="Chance table">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Position (trigger)</th>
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
                        {label} (${trigger})
                      </th>
                      {HORIZONS.map(([h, secs]) => (
                        <td key={h} className="mono">
                          {percent(touchProbability(200, trigger, 0.6, secs, 'down'))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <p className="source">
              Model, not a prediction. Crypto gaps and jumps; makers price above the model for that.
            </p>
          </section>

          <section id="after">
            <h2>After it ends</h2>
            <p>
              You paid the cover account’s rent when you bought it, about 0.0016 SOL. Once the cover
              has settled and its grace period is over, nothing can change it, and{' '}
              <Link href="/covers">My covers</Link> closes it and sends the rent back to you, many
              covers in one transaction. Only you can close yours. Its page still opens afterwards:
              the terms are read from the maker’s signed quote in the purchase, the outcome from the
              program’s logs. The <Link href="/ledger">ledger</Link> shows every cover not yet
              closed on chain, what it cost and how it ended.
            </p>
          </section>

          <section id="limits">
            <h2>What Kiss can’t promise</h2>
            <dl className={styles.limits}>
              <dt>Basis</dt>
              <dd>
                Jupiter liquidates on its own oracle and mark; Kiss triggers on Pyth. A Pyth touch
                can come without a liquidation, or a liquidation without a touch. The 0.5% buffer
                narrows the gap; it doesn’t close it.
              </dd>
              <dt>Liveness</dt>
              <dd>
                A touch nobody proves before the grace period ends expires to the maker. Kiss’s
                keeper reads every Pyth price and re-checks from Pyth’s signed history any second it
                missed, so only a keeper down for the whole grace period, or Pyth’s history being
                unavailable, could let a touch pass; anyone can prove one too, from the cover’s page
                or a terminal. Without a Pyth API key a prover sees only Pyth’s sponsored feed on{' '}
                {COVER_CLUSTER_LABEL}, which moves every few seconds on mainnet but about every five
                minutes on devnet.
              </dd>
              <dt>Ticks</dt>
              <dd>
                Only published Pyth prices count. An exchange wick between two published prices does
                not.
              </dd>
              <dt>Your USDC account</dt>
              <dd>A frozen USDC account can’t be paid, and the cover then expires to the maker.</dd>
              <dt>Upgrades</dt>
              <dd>
                Until the program’s upgrade key moves to a multisig or is burned, its owner can
                change the program.
              </dd>
              <dt>What this is</dt>
              <dd>A fully collateralized binary contract. Cover, not insurance.</dd>
            </dl>
          </section>

          <section id="check">
            <h2>Check it yourself</h2>
            <p>
              Covers on this site run on {COVER_CLUSTER_LABEL}; positions and prices are read from
              mainnet. The program is{' '}
              <a href={explorerUrl('address', program)} target="_blank" rel="noreferrer">
                <code>{program}</code>
              </a>
              . Every cover page shows its signed proof, and this prints any cover from chain:
            </p>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling code block must be reachable by keyboard (WCAG 2.1.1) */}
            <pre className={styles.code} tabIndex={0}>
              <code>
                node apps/keeper/src/cli.ts show --cover &lt;address&gt;
                {'\n'}node apps/keeper/src/cli.ts prove --cover &lt;address&gt; --scan
              </code>
            </pre>
            <p>
              The second, with a Pyth API key, searches the cover’s window in Pyth’s signed history
              and proves the first price that touches it. Any cover’s terms can also be shared as a
              link that is a Solana Action: a Blink-aware wallet shows it as a button that buys the
              cover.
            </p>
            <p>
              <Link className="btn btn-primary" href="/cover">
                Get covered
              </Link>
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
