import { Ledger } from '@/components/Ledger';

export const metadata = {
  title: 'Ledger',
  description:
    'Every Kiss cover on chain: its terms, its price, how it ended, and the signed Pyth price that paid it.',
};

export default function LedgerPage() {
  return <Ledger />;
}
