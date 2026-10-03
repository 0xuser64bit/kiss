// A cover's social card, drawn from chain when the link is shared: a payout shows the price that
// paid it, an armed cover what is escrowed. Every figure is read from the Cover account.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { KissMark } from '@/components/Brand';
import { CLUSTER, COVER_CLUSTER_LABEL } from '@/lib/config';
import { coverCopy } from '@/lib/cover-copy';
import { readCover } from '@/server/cover';

export const alt = 'A Kiss cover: its terms and outcome, read from chain';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
// An armed cover's card changes when it trips; a minute is fresh enough for a link preview.
export const revalidate = 60;

const font = (file: string) => readFile(join(process.cwd(), 'assets', file));
const STATUS = {
  armed: { label: 'Armed', color: '#ff6a7c', wash: 'rgba(255, 61, 87, 0.16)' },
  tripped: { label: 'Paid', color: '#5fd39a', wash: 'rgba(95, 211, 154, 0.14)' },
  expired: { label: 'Expired', color: '#bcb7b1', wash: 'rgba(188, 183, 177, 0.12)' },
} as const;

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const [cover, display, sans, mono] = await Promise.all([
    readCover(address),
    font('BricolageGrotesque-Bold.ttf'),
    font('Geist-Regular.ttf'),
    font('GeistMono-Medium.ttf'),
  ]);
  const copy = cover ? coverCopy(cover, CLUSTER) : undefined;
  const status = copy ? STATUS[copy.status] : undefined;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        background: '#0a0a0c',
        color: '#f4f1ed',
        fontFamily: 'Geist',
        padding: '64px 72px',
      }}
    >
      <div
        style={{
          position: 'absolute',
          right: -70,
          bottom: -90,
          display: 'flex',
          color: '#ff3d57',
          opacity: copy?.status === 'tripped' ? 0.2 : 0.1,
        }}
      >
        <KissMark size={560} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center' }}>
        <div style={{ display: 'flex', color: '#ff3d57' }}>
          <KissMark size={64} />
        </div>
        <span
          style={{ fontFamily: 'Bricolage Grotesque', fontSize: 48, marginLeft: 14, marginTop: -6 }}
        >
          kiss
        </span>
        {status ? (
          <span
            style={{
              marginLeft: 'auto',
              padding: '8px 20px',
              borderRadius: 999,
              fontSize: 24,
              letterSpacing: 2,
              textTransform: 'uppercase',
              color: status.color,
              background: status.wash,
            }}
          >
            {status.label}
          </span>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
        <span style={{ fontSize: 32, color: '#bcb7b1' }}>
          {copy ? copy.terms : 'Liquidation cover for Solana perps'}
        </span>
        <span
          style={{
            fontFamily: 'Bricolage Grotesque',
            fontSize: 72,
            lineHeight: 1.04,
            letterSpacing: -2,
            marginTop: 10,
            maxWidth: 1056,
          }}
        >
          {copy ? copy.headline : 'Set a kiss at your liquidation price.'}
        </span>
        {copy ? (
          <div style={{ display: 'flex', marginTop: 40 }}>
            {copy.facts.map(([label, value]) => (
              <div
                key={label}
                style={{ display: 'flex', flexDirection: 'column', marginRight: 56 }}
              >
                <span style={{ fontSize: 20, color: '#8d8882' }}>{label}</span>
                <span style={{ fontFamily: 'Geist Mono', fontSize: 28, marginTop: 6 }}>
                  {value}
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <span style={{ fontSize: 20, color: '#8d8882', marginTop: 40 }}>
          {`Fully collateralized, proven by a signed Pyth price · read from ${COVER_CLUSTER_LABEL}`}
        </span>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Bricolage Grotesque', data: display, weight: 700, style: 'normal' },
        { name: 'Geist', data: sans, weight: 400, style: 'normal' },
        { name: 'Geist Mono', data: mono, weight: 500, style: 'normal' },
      ],
    },
  );
}
