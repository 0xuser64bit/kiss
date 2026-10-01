import { CoverTicket } from '@/components/CoverTicket';
import { parseTerms } from '@/lib/terms';

export const metadata = { title: 'Get covered' };

export default async function CoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <CoverTicket initial={parseTerms(await searchParams)} />;
}
