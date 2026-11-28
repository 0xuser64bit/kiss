// Golden decodes against live Hawkeye returns captured from mainnet on 28 Nov 2026
// (test/fixtures/mainnet.json; RESEARCH.md §4 records how). The fixture trader, BJsbrDPd…, held
// a cross-margin account short 0.03 SOL and 0.0001 BTC with no ETH position, and Phoenix's own
// venue numbers at capture time.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  decodeAsset,
  decodeBbo,
  decodeLiquidation,
  decodeMargin,
  HAWKEYE_PROGRAM_ID,
  hawkeyeViewInstruction,
  MARKETS,
  PHOENIX_PROGRAM_ID,
  phoenixPosition,
  quoteLotsPerBaseLotToUsd,
  splineCollectionPda,
  ticksToUsd,
  traderAccountPda,
} from '../src/index.ts';

interface Fixture {
  capturedAt: string;
  traderPda: string;
  bbo: { SOL: string; ETH: string; BTC: string };
  liquidation: { SOL: string; ETH: string; BTC: string };
  asset: { SOL: string; ETH: string; BTC: string };
  marginHex: string;
}

const fixture = JSON.parse(
  readFileSync(new URL('fixtures/mainnet.json', import.meta.url), 'utf8'),
) as Fixture;
const bytes = (hex: string) => new Uint8Array(Buffer.from(hex, 'hex'));
const marketOf = (symbol: string) => {
  const market = MARKETS.find((m) => m.symbol === symbol);
  if (!market) throw new Error(`unknown market ${symbol}`);
  return market;
};

describe('Phoenix PDAs (verified against live accounts, 28 Nov 2026)', () => {
  it('derives the trader account of the fixture authority exactly', () => {
    // The authority of the fill 3ZAHEqPY…'s trader account; recorded in the fixture.
    expect(
      traderAccountPda(new PublicKey('BJsbrDPdpxvzP35TYJ7gmrcumqxVSqwDeEb4Gg3aV4Ax')).toBase58(),
    ).toBe(fixture.traderPda);
  });

  it('derives every market spline from its market account', () => {
    for (const market of MARKETS) {
      expect(splineCollectionPda(market.market).toBase58()).toBe(market.spline.toBase58());
    }
  });
});

describe('Hawkeye wire (the Rise SDK layouts, RESEARCH.md §4)', () => {
  const sha = (text: string) => createHash('sha256').update(Buffer.from(text)).digest();

  it('uses sha256-prefixed discriminants and return magics', () => {
    const disc = (name: string) => sha(`global:view_${name}`).subarray(0, 8).toString('hex');
    expect(disc('margin')).toBe('b20a7cadecd27506');
    expect(disc('margin_for_asset')).toBe('2012affea1ed4d9b');
    expect(disc('liquidation_price')).toBe('f9c9bc602c684414');
    expect(disc('bbo')).toBe('375f232d53af1252');
    const magic = (name: string) =>
      sha(`return:phoenix_hawkeye_${name}`).subarray(0, 8).toString('hex');
    expect(magic('liquidation_price')).toBe('4168ef60b1343dd2');
    expect(magic('asset')).toBe('b91d5e28f8ff58db');
  });

  it('builds the liquidation view: the discriminator, the asset id, the account order', () => {
    const market = marketOf('SOL');
    const trader = new PublicKey(fixture.traderPda);
    const ix = hawkeyeViewInstruction({ kind: 'liquidation_price', traderAccount: trader, market });
    expect(ix.programId).toEqual(HAWKEYE_PROGRAM_ID);
    expect([...ix.data]).toEqual([
      ...sha('global:view_liquidation_price').subarray(0, 8),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(ix.keys.map((k) => k.pubkey.toBase58())).toEqual([
      PHOENIX_PROGRAM_ID.toBase58(),
      '2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ',
      'HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK',
      '2U32rSzzrQS3eVmGHsnbw5kcqKF3wQXpHGd3hMq5YJok',
      '2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC',
      fixture.traderPda,
    ]);
    expect(ix.keys.every((k) => !k.isSigner && !k.isWritable)).toBe(true);
  });

  it('builds the bbo view with the market and spline, and no asset id', () => {
    const market = marketOf('ETH');
    const ix = hawkeyeViewInstruction({ kind: 'bbo', market });
    expect(ix.data).toHaveLength(8);
    expect(ix.keys.map((k) => k.pubkey.toBase58()).slice(-2)).toEqual([
      market.market.toBase58(),
      market.spline.toBase58(),
    ]);
  });
});

describe('Hawkeye golden decodes (live mainnet returns, 28 Nov 2026)', () => {
  it('decodes the three markets’ bbo', () => {
    const sol = decodeBbo(bytes(fixture.bbo.SOL));
    expect(sol.version).toBe(1);
    expect(sol.bestBidTicks).not.toBeNull();
    expect(sol.bestAskTicks).not.toBeNull();
    // $70.68 mark at capture, one hundredth a tick for SOL (RESEARCH.md §4).
    expect(sol.markPriceTicks).toBe(7068n);
    expect(ticksToUsd(sol.markPriceTicks, marketOf('SOL'))).toBeCloseTo(70.68, 6);
    const eth = decodeBbo(bytes(fixture.bbo.ETH));
    expect(ticksToUsd(eth.markPriceTicks, marketOf('ETH'))).toBeCloseTo(1654.3, 6);
    const btc = decodeBbo(bytes(fixture.bbo.BTC));
    expect(ticksToUsd(btc.markPriceTicks, marketOf('BTC'))).toBeCloseTo(59_563, 6);
  });

  it('decodes a live account’s margin', () => {
    const margin = decodeMargin(bytes(fixture.marginHex));
    expect(margin.positionCount).toBe(94);
    expect(margin.isLiquidatable).toBe(false);
    // 85.889020 USDC of cross-margin collateral at capture.
    expect(margin.effectiveCollateralQuoteLots).toBe(85_889_020n);
  });

  it('decodes the SOL short and its liquidation price', () => {
    const liquidation = decodeLiquidation(bytes(fixture.liquidation.SOL));
    expect(liquidation.status).toBe('found');
    expect(liquidation.side).toBe('short');
    expect(liquidation.markPriceTicks).toBe(7067n);
    expect(ticksToUsd(liquidation.liquidationPriceTicks, marketOf('SOL'))).toBeCloseTo(2561.31, 6);
    expect(liquidation.effectiveCollateralQuoteLots).toBe(85_890_300n);

    const asset = decodeAsset(bytes(fixture.asset.SOL));
    expect(asset.hasPositionOrOrders).toBe(true);
    expect(asset.baseLots).toBe(-3n);
    expect(asset.markPriceTicks).toBe(7067n);
    expect(
      quoteLotsPerBaseLotToUsd(asset.entryPriceQuoteLotsPerBaseLot, marketOf('SOL')),
    ).toBeCloseTo(70.75, 6);
  });

  it('decodes the BTC short, and the ETH market with no position', () => {
    const asset = decodeAsset(bytes(fixture.asset.BTC));
    expect(asset.baseLots).toBe(-1n);
    const liquidation = decodeLiquidation(bytes(fixture.liquidation.BTC));
    expect(liquidation.status).toBe('found');
    expect(ticksToUsd(liquidation.liquidationPriceTicks, marketOf('BTC'))).toBeCloseTo(812_277, 6);
    expect(decodeLiquidation(bytes(fixture.liquidation.ETH)).status).toBe('no_position');
    expect(decodeAsset(bytes(fixture.asset.ETH)).baseLots).toBe(0n);
  });

  it('fails closed on foreign or malformed returns', () => {
    expect(() => decodeBbo(bytes(fixture.marginHex))).toThrow(RangeError);
    expect(() => decodeLiquidation(bytes(fixture.bbo.SOL))).toThrow(RangeError);
    expect(() => decodeAsset(bytes(fixture.bbo.SOL))).toThrow(RangeError);
    expect(() => decodeBbo(bytes(fixture.bbo.SOL).subarray(0, 32))).toThrow(RangeError);
  });
});

describe('combining a market’s two views into a position', () => {
  const trader = new PublicKey(fixture.traderPda);

  it('keeps the sign of the lots for the side, and the venue’s liquidation price', () => {
    const market = marketOf('SOL');
    const position = phoenixPosition(
      market,
      trader,
      decodeAsset(bytes(fixture.asset.SOL)),
      decodeLiquidation(bytes(fixture.liquidation.SOL)),
    );
    expect(position).toMatchObject({
      symbol: 'SOL',
      side: 'short',
      baseLots: -3n,
      sizeUnits: -0.03,
      entryUsd: 70.75,
      markUsd: 70.67,
      liquidationUsd: 2561.31,
      liquidationStatus: 'found',
      positionValueUsd: -2.1201,
    });
  });

  it('drops a market whose asset view reports no lots', () => {
    expect(
      phoenixPosition(
        marketOf('ETH'),
        trader,
        decodeAsset(bytes(fixture.asset.ETH)),
        decodeLiquidation(bytes(fixture.liquidation.ETH)),
      ),
    ).toBeUndefined();
  });

  it('reports no liquidation price when the venue reports none in bounds', () => {
    const market = marketOf('SOL');
    const position = phoenixPosition(market, trader, decodeAsset(bytes(fixture.asset.SOL)), {
      ...decodeLiquidation(bytes(fixture.liquidation.SOL)),
      status: 'no_price_in_bounds',
    });
    expect(position?.liquidationUsd).toBeNull();
    expect(position?.liquidationStatus).toBe('no_price_in_bounds');
  });
});
