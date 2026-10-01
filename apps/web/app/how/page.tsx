import { touchProbability } from '@kiss/pricing';
import Link from 'next/link';
import { COVER_CLUSTER_LABEL, DEPLOYMENT } from '@/lib/config';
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

export default function HowPage() {
  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <h1>Set a kiss at your liquidation price.</h1>
        <p className={styles.lead}>
          Kiss sells cover to perps traders: a contract that pays a fixed amount of USDC if the Pyth
          price touches your trigger during a window you choose. It is fully collateralized, quoted
          by competing makers, and resolved by a signed price anyone can post.
        </p>
      </header>

      <section>
        <h2>From trigger to payout</h2>
        <ol className={styles.steps}>
          <li>
            <b>Pick a trigger.</b> Kiss reads your Jupiter Perps position from mainnet and puts the
            trigger 0.5% before its liquidation price, or you choose one. The ladder shows the
            chance of touching every level.
          </li>
          <li>
            <b>Get two signed offers.</b> Each maker answers with a 229-byte quote signed with its
            key. Your browser checks the signature and every term before showing a premium.
          </li>
          <li>
            <b>Buy in one transaction.</b> The program verifies the maker’s signature on-chain,
            takes your premium, and locks the rest of the payout from the maker’s balance. The
            payout is escrowed before the cover exists.
          </li>
          <li>
            <b>Touched, or not.</b> If a Pyth price inside the window reaches the trigger, anyone
            can post it and the program pays you in the same instruction. If none does by the end of
            a short grace period, the escrow returns to the maker.
          </li>
        </ol>
      </section>

      <section>
        <h2>Why no maker can default</h2>
        <p>
          There is no pool, no leverage on covers and no liquidation engine. At the moment you buy,
          the vault holds your whole payout: your premium plus the maker’s collateral. The protocol
          checks, after every step of 12,800-step randomized tests, that the vault always equals the
          makers’ free balances plus every armed payout, to the unit.
        </p>
      </section>

      <section>
        <h2>How a touch is proven</h2>
        <p>A Pyth price update counts only if all of these hold, checked by the program itself:</p>
        <ul className={styles.rules}>
          <li>it is fully verified by Pyth’s signer quorum;</li>
          <li>it is for the cover’s feed and exponent;</li>
          <li>
            it was published inside the window, which opens three seconds after your purchase, so a
            price you saw before buying never counts;
          </li>
          <li>its confidence interval is within the cover’s limit;</li>
          <li>its price is at or beyond the trigger;</li>
          <li>it is submitted before the grace period ends.</li>
        </ul>
        <p>
          Kiss’s keeper proves a touch the moment one prints. You don’t have to trust it: the same
          proof can be posted by you or anyone, from any signed update in the window, and a cover’s
          page has a button for it.
        </p>
      </section>

      <section>
        <h2>Honest numbers</h2>
        <p>
          Chance of touching the liquidation price for a SOL long opened at $200, with volatility at
          60% (model: exact first-passage probability, no drift):
        </p>
        <div className={styles.tableWrap}>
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
        </div>
        <p className="source">
          Model, not a prediction. Crypto gaps and jumps; makers price above the model for that.
        </p>
      </section>

      <section>
        <h2>What Kiss can’t promise</h2>
        <dl className={styles.limits}>
          <dt>Basis</dt>
          <dd>
            Jupiter liquidates on its own oracle and mark; Kiss triggers on Pyth. A Pyth touch can
            come without a liquidation, or a liquidation without a touch. The 0.5% buffer narrows
            the gap; it doesn’t close it.
          </dd>
          <dt>Liveness</dt>
          <dd>
            A touch nobody proves before the grace period ends expires to the maker. The keeper
            proves from every Pyth price posted on {COVER_CLUSTER_LABEL}, and anyone can from the
            cover’s page. Without a Pyth API key that is Pyth’s sponsored feed, which moves every
            few seconds on mainnet but about every five minutes on devnet, so a briefer touch can
            pass unproven there; with a key, every Pyth price counts and anyone can prove from
            history.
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
            Until the program’s upgrade key moves to a multisig or is burned, its owner can change
            the program.
          </dd>
          <dt>What this is</dt>
          <dd>A fully collateralized binary contract. Cover, not insurance.</dd>
        </dl>
      </section>

      <section>
        <h2>Check it yourself</h2>
        <p>
          Covers on this site run on {COVER_CLUSTER_LABEL}; positions and prices are read from
          mainnet. The program is <code>{DEPLOYMENT.programId.toBase58()}</code>. Every cover page
          shows its signed proof, and{' '}
          <code>node apps/keeper/src/cli.ts show --cover &lt;address&gt;</code> prints any cover
          from chain.
        </p>
        <p>
          <Link href="/cover">Get covered</Link>
        </p>
      </section>
    </article>
  );
}
