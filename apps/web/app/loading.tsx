import { KissLoader } from '@/components/Brand';

export default function Loading() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      <KissLoader label="Loading" size={72} />
    </div>
  );
}
