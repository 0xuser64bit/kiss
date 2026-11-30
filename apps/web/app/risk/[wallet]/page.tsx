import type { Metadata } from 'next';
import { RiskReport } from '@/components/RiskReport';
import { short } from '@/lib/format';

type Props = { params: Promise<{ wallet: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { wallet } = await params;
  const title = `Risk report · ${short(wallet, 6)}`;
  const description =
    'Liquidation distance and modelled touch chance for any wallet’s Jupiter and Phoenix Perps positions. Read-only.';
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Kiss', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function RiskPage({ params }: Props) {
  const { wallet } = await params;
  return <RiskReport wallet={wallet} />;
}
