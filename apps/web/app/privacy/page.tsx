import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead } from '@/components/PageHead';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
  return (
    <div className={`frame page ${styles.page}`}>
      <PageHead
        title="Privacy"
        lead="What the app reads, what it keeps, and what goes to other services."
      />
      <div className={`card ${styles.body}`}>
        <section>
          <h2>No account, no profile</h2>
          <p>
            Kiss has no user accounts and no user database. Your wallet stays in your browser; we
            never see a seed phrase. Covers, makers and proofs live on chain and are public. A{' '}
            <Link href="/risk">risk report</Link> reads public perp positions for any wallet you
            enter without storing them.
          </p>
        </section>
        <section>
          <h2>What the server reads</h2>
          <p>
            Route handlers fetch prices from Pyth and positions from mainnet. API keys and provider
            RPC URLs stay server-side. Like any website, the host sees ordinary request metadata
            such as IP addresses. Requests to maker services expose the quote request, which names
            the buyer’s public address and the terms they asked for.
          </p>
        </section>
        <section>
          <h2>Logs and links</h2>
          <p>
            Services write JSON-line operational logs that can include public keys and cover
            addresses; they do not include secrets. A shared cover or risk link publishes only what
            is already on chain plus the wallet in the URL. Social cards are generated from that
            public data when a link is unfurled.
          </p>
        </section>
        <section>
          <h2>Third parties</h2>
          <p>
            The site is hosted by Vercel; maker and keeper services run on a separate host. Price
            data comes from Pyth and position data from Solana RPC providers. Those providers have
            their own practices. Kiss does not run advertising or cross-site tracking, and there is
            no analytics provider configured in this build.
          </p>
        </section>
      </div>
    </div>
  );
}
