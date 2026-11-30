import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead } from '@/components/PageHead';
import { CLUSTER } from '@/lib/config';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Terms of use' };

export default function TermsPage() {
  return (
    <div className={`frame page ${styles.page}`}>
      <PageHead
        title="Terms of use"
        lead="What Kiss is, what it does, and what it does not promise. Plain language first."
      />
      <div className={`card ${styles.body}`}>
        <section>
          <h2>What you are buying</h2>
          <p>
            A cover is a fully collateralized binary contract on a Pyth price event. You pay a
            premium; a maker locks the whole payout in the vault before the cover exists. If a valid
            signed price touches your trigger inside your window and is posted before the grace
            deadline, the program pays the payout to your USDC account. Otherwise the escrow returns
            to the maker after settlement. Kiss is not insurance and there is no claims process.
          </p>
        </section>
        <section>
          <h2>The price and the venue are different</h2>
          <p>
            Jupiter and Phoenix liquidate on their own oracles and marks. Kiss triggers on Pyth. A
            Pyth touch can happen without a liquidation, and a liquidation can happen without a Pyth
            touch. The default trigger sits 0.5% before the venue’s liquidation price to narrow that
            gap; it does not close it. See the <Link href="/risk-disclosure">risk disclosure</Link>{' '}
            before buying.
          </p>
        </section>
        <section>
          <h2>Who can use it</h2>
          <p>
            This deployment runs on {CLUSTER}. Access may be restricted by jurisdiction. You are
            responsible for checking your local rules before using a price-event contract. Nothing
            here is investment, insurance, legal or tax advice.
          </p>
        </section>
        <section>
          <h2>What can change</h2>
          <p>
            The program is upgradeable on {CLUSTER}. Until authority is moved to a multisig with a
            timelock, its holder can change the code. Config changes affect new covers, not ones
            already armed. Every cover’s terms come from a maker’s signed quote and stay fixed for
            that cover’s life.
          </p>
        </section>
        <section>
          <h2>Open source, no warranty</h2>
          <p>
            Kiss is MIT licensed and provided as is. The protocol and its services carry no warranty
            of uninterrupted operation. Proofs must be posted before the deadline; anyone can post
            one, but nobody is obliged to. Read the <Link href="/how">mechanism</Link> and verify
            any cover yourself on chain.
          </p>
        </section>
      </div>
    </div>
  );
}
