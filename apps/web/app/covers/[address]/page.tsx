import { CoverView } from '@/components/CoverView';

export const metadata = { title: 'Cover' };

export default async function CoverPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return <CoverView address={address} />;
}
