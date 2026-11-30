import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead } from '@/components/PageHead';
import { CLUSTER } from '@/lib/config';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Risk disclosure' };

export default function RiskDisclosurePage() {
  return (
    <div className={`frame page ${styles.page}`}>
      <PageHead
        title="What Kiss can’t promise"
        lead="The contract is exact. The world around it isn’t. These are the gaps that matter."
      />
      <div className={`card ${styles.body}`}>
        <section>
          <h2>The oracle is not the venue</h2>
          <p>
            Jupiter’s primary oracle is Edge by Chaos Labs, not Pyth. A Pyth price at or beyond your
            trigger can pay a cover while the venue does not liquidate; the venue can liquidate
            while Pyth never touches your trigger. The 0.5% buffer narrows the gap, not the outcome.
            Liquidation prices are computed from public positions and move with borrow fees.
          </p>
        </section>
        <section>
          <h2>Only published prices count</h2>
          <p>
            A touch means a signed Pyth aggregate published inside your window. A wick on an
            exchange between two updates does not count. One published tick is enough; confidence is
            filtered, but a wide or wrong signed price is still the oracle’s attestation.
          </p>
        </section>
        <section>
          <h2>Someone has to post the proof</h2>
          <p>
            The keeper usually proves a touch in seconds. If nobody posts a valid proof before{' '}
            <code>window_end + grace</code>, the cover expires to the maker even though the price
            touched. Anyone can prove it with the CLI or the cover page, but liveness is not a
            guarantee. On {CLUSTER === 'mainnet' ? 'mainnet' : 'this test cluster'} the proof path
            depends on the price source described in the operations docs.
          </p>
        </section>
        <section>
          <h2>Your payout account</h2>
          <p>
            Payouts go only to a USDC account owned by the buyer. A frozen or closed account can
            prevent payment; the keeper can recreate a missing account but cannot unfreeze one. You
            also need a little SOL for transaction fees and rent.
          </p>
        </section>
        <section>
          <h2>Trust and upgradeability</h2>
          <p>
            Kiss trusts the Solana runtime, the Ed25519 precompile and Pyth’s signer quorum. The
            program is upgradeable, and a frozen USDC account is possible at Circle’s discretion.
            Before mainnet the upgrade authority should move to a multisig with a timelock and the
            program should be independently audited. If those steps have not happened for a
            deployment you are using, treat that as risk.
          </p>
        </section>
        <section>
          <h2>Not insurance, not advice</h2>
          <p>
            There is no insurer, no claim and no assessor. A cover pays only on the proof rule in
            its own terms. Nothing here is investment, insurance, legal or tax advice. See the{' '}
            <Link href="/stop-vs-cover">stop-versus-cover comparison</Link> for the trade-off in
            plain language.
          </p>
        </section>
      </div>
    </div>
  );
}
