// A shared risk link unfurls with the wallet's closest position, read from mainnet when the link is
// shared. If the read fails, the card still says what Kiss is — never a made-up number.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchOpenPositions } from '@kiss/jupiter';
import { fixedToNumber } from '@kiss/sdk';
import { Connection, PublicKey } from '@solana/web3.js';
import { ImageResponse } from 'next/og';
import { KissMark } from '@/components/Brand';
import { READOUT_SIGMA } from '@/lib/config';
import { short } from '@/lib/format';
import { riskRows } from '@/lib/risk';
import { MAINNET_RPC_URL } from '@/server/env';
import { latestPrices } from '@/server/price';

export const alt = 'A Kiss risk report: liquidation distance for a wallet’s perps positions';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 60;

const font = (file: string) => readFile(join(process.cwd(), 'assets', file));

export default async function Image({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  const [display, sans, mono] = await Promise.all([
    font('BricolageGrotesque-Bold.ttf'),
    font('Geist-Regular.ttf'),
    font('GeistMono-Medium.ttf'),
  ]);

  let headline = 'How close is your book to liquidation?';
  let figure = '—';
  let detail = 'Read-only from mainnet. The chance is a model, not a forecast.';
  try {
    const [open, prices] = await Promise.all([
      fetchOpenPositions(new Connection(MAINNET_RPC_URL, 'confirmed'), new PublicKey(wallet)),
      latestPrices(),
    ]);
    const spots = {
      SOL: prices.prices['SOL/USD'],
      ETH: prices.prices['ETH/USD'],
      BTC: prices.prices['BTC/USD'],
    };
    const spotNumbers = {
      SOL: spots.SOL ? fixedToNumber(BigInt(spots.SOL.price), spots.SOL.expo) : undefined,
      ETH: spots.ETH ? fixedToNumber(BigInt(spots.ETH.price), spots.ETH.expo) : undefined,
      BTC: spots.BTC ? fixedToNumber(BigInt(spots.BTC.price), spots.BTC.expo) : undefined,
    };
    const rows = riskRows(
      open.map((p) => ({
        address: p.address.toBase58(),
        venue: 'jupiter',
        market: p.market,
        side: p.side,
        liquidation: p.liquidationPrice.toString(),
      })),
      spotNumbers,
      READOUT_SIGMA,
    );
    const closest = rows.find((r) => r.closest);
    if (closest) {
      headline = `${short(wallet, 6)} is ${(closest.distancePct * 100).toFixed(1)}% from liquidation.`;
      figure = `${(closest.chances['24 h'] * 100).toFixed(2)}%`;
      detail = `${closest.market} ${closest.side} · trigger $${closest.trigger.toFixed(2)} · model chance of a touch in 24 h`;
    }
  } catch {
    // The card is a preview, not a promise: keep it useful when a venue read is slow or down.
  }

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
          opacity: 0.1,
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
        <span style={{ marginLeft: 'auto', fontSize: 22, color: '#8d8882' }}>RISK REPORT</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
        <span
          style={{
            fontFamily: 'Bricolage Grotesque',
            fontSize: 64,
            lineHeight: 1.05,
            letterSpacing: -2,
          }}
        >
          {headline}
        </span>
        <span style={{ fontFamily: 'Geist Mono', fontSize: 96, color: '#ff6a7c', marginTop: 24 }}>
          {figure}
        </span>
        <span style={{ fontSize: 24, color: '#bcb7b1', marginTop: 12 }}>{detail}</span>
        <span style={{ fontSize: 20, color: '#8d8882', marginTop: 40 }}>
          Fully collateralized cover, settled on Solana · setakiss.vercel.app
        </span>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Bricolage Grotesque', data: display, weight: 700, style: 'normal' },
        { name: 'Geist', data: sans, weight: 400, style: 'normal' },
        { name: 'Geist Mono', data: mono, weight: 400, style: 'normal' },
      ],
    },
  );
}
