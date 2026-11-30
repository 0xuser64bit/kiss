import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead } from '@/components/PageHead';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Stop or cover?' };

export default function StopVsCoverPage() {
  return (
    <div className={`frame page ${styles.page}`}>
      <PageHead
        title="A stop sells you out. A cover pays you."
        lead="Two different tools for the same fear. Most traders want both."
      />
      <div className={`card ${styles.body}`}>
        <section>
          <table className={styles.compare}>
            <caption className="visually-hidden">Stop-loss versus liquidation cover</caption>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Stop-loss</th>
                <th scope="col">Kiss cover</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">What happens at the price?</th>
                <td>Your position is closed at the best price the venue can find.</td>
                <td>A fixed USDC payout lands in your wallet. You still own the position.</td>
              </tr>
              <tr>
                <th scope="row">What about a gap?</th>
                <td>
                  Slippage or a missed fill can leave you worse off. A stop is not a guarantee.
                </td>
                <td>
                  A signed price published inside the window pays the full payout, even if the venue
                  gapped.
                </td>
              </tr>
              <tr>
                <th scope="row">Which oracle?</th>
                <td>The venue’s trigger and matching engine.</td>
                <td>Pyth. That can differ from the venue by more than the 0.5% buffer.</td>
              </tr>
              <tr>
                <th scope="row">What does it cost?</th>
                <td>Exchange fees and the spread you pay on exit.</td>
                <td>
                  A premium, paid once. The maker locks the whole payout before the cover exists.
                </td>
              </tr>
              <tr>
                <th scope="row">When is it useless?</th>
                <td>When you want to stay in the trade, or when liquidity vanishes.</td>
                <td>
                  When the venue liquidates on a price Pyth never publishes, or when nobody proves
                  the touch in time.
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>Use them together</h2>
          <p>
            A stop handles an ordinary pullback and gets you out. Cover handles the night you cannot
            watch — a gap, an illiquid book, a CPI print — by paying you instead of selling you out.
            Neither tool removes the other’s risk; the{' '}
            <Link href="/risk-disclosure">disclosure</Link> explains what cover cannot promise.
          </p>
        </section>
        <section>
          <h2>Check the number first</h2>
          <p>
            The <Link href="/risk">risk report</Link> shows the modelled chance of a touch before
            you decide. If the chance is tiny, a cover is cheap and a stop may be all you need. If
            it is large, a cover costs what that risk is worth.
          </p>
        </section>
      </div>
    </div>
  );
}
