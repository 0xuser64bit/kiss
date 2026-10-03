import type { Metadata } from 'next';
import { CoverView } from '@/components/CoverView';
import { CLUSTER } from '@/lib/config';
import { coverCopy } from '@/lib/cover-copy';
import { readCover } from '@/server/cover';

type Props = { params: Promise<{ address: string }> };

// A shared cover link unfurls with its terms and outcome; the card is ./opengraph-image.tsx.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const cover = await readCover((await params).address);
  if (!cover) return { title: 'Cover' };
  const copy = coverCopy(cover, CLUSTER);
  const title = `${copy.status === 'tripped' ? 'Paid' : copy.status === 'expired' ? 'Expired' : 'Armed'}: ${copy.terms}`;
  return {
    title,
    description: copy.summary,
    // Nested metadata replaces the root's objects whole, so these restate the card type and site.
    openGraph: { type: 'website', siteName: 'Kiss', title, description: copy.summary },
    twitter: { card: 'summary_large_image', title, description: copy.summary },
  };
}

export default async function CoverPage({ params }: Props) {
  const { address } = await params;
  return <CoverView address={address} />;
}
