// The Blink's image: the cover's live chance of a touch, the way the landing page reads it out.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { KissMark } from '@/components/Brand';
import { percent, price } from '@/lib/format';
import { blinkCover } from '@/server/blink';
import { latestPrices } from '@/server/price';

const font = (file: string) => readFile(join(process.cwd(), 'assets', file));

export async function GET(request: Request) {
  const [prices, display, sans, mono] = await Promise.all([
    latestPrices().catch(() => undefined),
    font('BricolageGrotesque-Bold.ttf'),
    font('Geist-Regular.ttf'),
    font('GeistMono-Medium.ttf'),
  ]);
  const cover = prices ? blinkCover(new URL(request.url).searchParams, prices) : undefined;
  const ok = cover && !('error' in cover) ? cover : undefined;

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
        padding: 56,
      }}
    >
      <div
        style={{
          position: 'absolute',
          right: -110,
          bottom: -80,
          display: 'flex',
          color: '#ff3d57',
          opacity: 0.12,
        }}
      >
        <KissMark size={520} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <div style={{ display: 'flex', color: '#ff3d57' }}>
          <KissMark size={56} />
        </div>
        <span
          style={{ fontFamily: 'Bricolage Grotesque', fontSize: 42, marginLeft: 12, marginTop: -6 }}
        >
          kiss
        </span>
      </div>
      {ok ? (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
          <span
            style={{
              fontFamily: 'Bricolage Grotesque',
              fontSize: 150,
              lineHeight: 1,
              letterSpacing: -4,
              color: '#ff3d57',
            }}
          >
            {percent(ok.chance)}
          </span>
          <span style={{ fontSize: 40, lineHeight: 1.2, marginTop: 18, maxWidth: 520 }}>
            {`chance ${ok.market} touches $${price(Number(ok.trigger))} in the next ${ok.windowKey}`}
          </span>
          <span style={{ fontFamily: 'Geist Mono', fontSize: 22, color: '#8d8882', marginTop: 28 }}>
            {`Pyth spot $${price(ok.spot)} · σ ${Math.round(ok.sigma * 100)}%, no drift`}
          </span>
        </div>
      ) : (
        <span
          style={{
            fontFamily: 'Bricolage Grotesque',
            fontSize: 72,
            lineHeight: 1.04,
            marginTop: 'auto',
          }}
        >
          Set a kiss at your liquidation price.
        </span>
      )}
    </div>,
    {
      width: 640,
      height: 640,
      headers: { 'cache-control': 'public, max-age=30' },
      fonts: [
        { name: 'Bricolage Grotesque', data: display, weight: 700, style: 'normal' },
        { name: 'Geist', data: sans, weight: 400, style: 'normal' },
        { name: 'Geist Mono', data: mono, weight: 500, style: 'normal' },
      ],
    },
  );
}
