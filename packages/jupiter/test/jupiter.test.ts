import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  CUSTODIES,
  custodySymbol,
  decodeCustody,
  decodePosition,
  leverage,
  liquidationPrice,
  walletPositionPdas,
} from '../src/index.ts';

// Real mainnet accounts captured at one slot (fixtures/mainnet.json), and liquidation prices from an
// independent Python implementation of the community reference (fixtures/liquidation-reference.py).
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/mainnet.json', import.meta.url), 'utf8'),
) as {
  positions: string[];
  accounts: Record<string, { owner: string; data: string }>;
};
const bytes = (address: string) => Buffer.from(fixture.accounts[address]?.data ?? '', 'base64');
const REFERENCE: Record<string, { side: 'long' | 'short'; entry: bigint; liquidation: bigint }> = {
  BExifsXtsXJoqQPUPqU4cY6kbmrWFntEsJTcS5SZ7PNc: {
    side: 'short',
    entry: 119_661_041n,
    liquidation: 176_283_576n,
  },
  AEP7KcGqtoYfM3YVVtNDckxcqy11sQbRsyn3aXEmzaHH: {
    side: 'long',
    entry: 98_925_303n,
    liquidation: 97_110_005n,
  },
};

describe('Jupiter Perps reader (RESEARCH.md §3)', () => {
  it('uses the Anchor discriminators', () => {
    const disc = (name: string) =>
      createHash('sha256').update(`account:${name}`).digest().subarray(0, 8);
    expect(bytes(fixture.positions[0] ?? '').subarray(0, 8)).toEqual(disc('Position'));
    expect(bytes(CUSTODIES.SOL.toBase58()).subarray(0, 8)).toEqual(disc('Custody'));
  });

  it('decodes live custodies', () => {
    const decimals = { SOL: 9, ETH: 8, BTC: 8, USDC: 6, USDT: 6 } as const;
    for (const [symbol, address] of Object.entries(CUSTODIES)) {
      const c = decodeCustody(bytes(address.toBase58()));
      expect(c.decimals).toBe(decimals[symbol as keyof typeof decimals]);
      expect(c.isStable).toBe(symbol === 'USDC' || symbol === 'USDT');
      expect(c.decreasePositionBps).toBe(6n); // Jupiter's 0.06% close fee
      expect(c.maxLeverage).toBeGreaterThan(0n);
    }
  });

  it('matches the reference liquidation price exactly on live positions', () => {
    for (const address of fixture.positions) {
      const position = decodePosition(bytes(address));
      const expected = REFERENCE[address];
      expect(position.side).toBe(expected?.side);
      expect(position.price).toBe(expected?.entry);
      const custody = decodeCustody(bytes(position.custody.toBase58()));
      const collateral = decodeCustody(bytes(position.collateralCustody.toBase58()));
      expect(liquidationPrice(position, custody, collateral)).toBe(expected?.liquidation);
    }
  });

  it('puts a long’s liquidation below entry and a short’s above', () => {
    for (const address of fixture.positions) {
      const position = decodePosition(bytes(address));
      const liq = liquidationPrice(
        position,
        decodeCustody(bytes(position.custody.toBase58())),
        decodeCustody(bytes(position.collateralCustody.toBase58())),
      );
      if (position.side === 'long') expect(liq).toBeLessThan(position.price);
      else expect(liq).toBeGreaterThan(position.price);
      expect(leverage(position)).toBeGreaterThan(1);
    }
  });

  it('derives the nine position addresses a wallet can hold, including the real ones', () => {
    for (const address of fixture.positions) {
      const position = decodePosition(bytes(address));
      const pdas = walletPositionPdas(position.owner);
      expect(pdas).toHaveLength(9);
      const match = pdas.find((p) => p.address.toBase58() === address);
      expect(match?.side).toBe(position.side);
      expect(custodySymbol(position.custody)).toBe(match?.market);
    }
  });

  it('refuses other accounts and closed positions', () => {
    expect(() => decodePosition(bytes(CUSTODIES.SOL.toBase58()))).toThrow(RangeError);
    expect(() => decodeCustody(new Uint8Array(400))).toThrow(RangeError);
    const position = decodePosition(bytes(fixture.positions[0] ?? ''));
    const custody = decodeCustody(bytes(CUSTODIES.SOL.toBase58()));
    expect(() => liquidationPrice({ ...position, sizeUsd: 0n }, custody, custody)).toThrow(
      RangeError,
    );
    expect(custodySymbol(new PublicKey(new Uint8Array(32)))).toBeUndefined();
  });

  it('refuses a zero maxLeverage and a stale borrow-rate snapshot', () => {
    const position = decodePosition(bytes(fixture.positions[0] ?? ''));
    const custody = decodeCustody(bytes(position.custody.toBase58()));
    const collateral = decodeCustody(bytes(position.collateralCustody.toBase58()));
    expect(() => liquidationPrice(position, { ...custody, maxLeverage: 0n }, collateral)).toThrow(
      RangeError,
    );
    expect(() =>
      liquidationPrice(
        position,
        custody,
        {
          ...collateral,
          cumulativeInterestRate: position.cumulativeInterestSnapshot - 1n,
        },
      ),
    ).toThrow(RangeError);
  });
});
