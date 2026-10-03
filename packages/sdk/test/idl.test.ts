import { createHash } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  closeCoverIx,
  DISCRIMINATORS,
  fillQuoteIx,
  initializeIx,
  KISS_ERRORS,
  KISS_PROGRAM_ID,
  MAX_WINDOW_SECS,
  MIN_PAYOUT,
  MIN_WINDOW_SECS,
  makerDepositIx,
  makerWithdrawIx,
  proveTouchIx,
  QUOTE_DOMAIN,
  SEEDS,
  settleExpiredIx,
  toHex,
  updateConfigIx,
} from '../src/index.ts';
import { IDL } from './helpers.ts';

const sighash = (preimage: string) =>
  createHash('sha256').update(preimage).digest().subarray(0, 8).toString('hex');

const key = () => Keypair.generate().publicKey;
const d = { programId: KISS_PROGRAM_ID, usdcMint: key() };

// The SDK encodes instructions and accounts by hand; this pins every byte to the IDL.
describe('SDK conformance with the IDL from anchor build', () => {
  it('targets the program the IDL names', () => {
    expect(IDL.address).toBe(KISS_PROGRAM_ID.toBase58());
  });

  it('uses the IDL discriminators, which are the Anchor sighashes', () => {
    const names: Record<string, keyof typeof DISCRIMINATORS> = {
      initialize: 'initialize',
      update_config: 'updateConfig',
      maker_deposit: 'makerDeposit',
      maker_withdraw: 'makerWithdraw',
      fill_quote: 'fillQuote',
      prove_touch: 'proveTouch',
      settle_expired: 'settleExpired',
      close_cover: 'closeCover',
    };
    expect(IDL.instructions.map((i) => i.name).sort()).toEqual(Object.keys(names).sort());
    for (const ix of IDL.instructions) {
      const ours = toHex(DISCRIMINATORS[names[ix.name] as keyof typeof DISCRIMINATORS]);
      expect(ours).toBe(Buffer.from(ix.discriminator).toString('hex'));
      expect(ours).toBe(sighash(`global:${ix.name}`));
    }
    for (const account of IDL.accounts) {
      const ours = toHex(DISCRIMINATORS[account.name as 'Config' | 'Maker' | 'Cover']);
      expect(ours).toBe(Buffer.from(account.discriminator).toString('hex'));
      expect(ours).toBe(sighash(`account:${account.name}`));
    }
    expect(toHex(DISCRIMINATORS.PriceUpdateV2)).toBe(sighash('account:PriceUpdateV2'));
  });

  it('builds every instruction with the IDL account order, signers and writability', () => {
    const built = {
      initialize: initializeIx(d, key(), {
        maxPayout: 1n,
        maxConfBps: 1,
        startDelaySecs: 1,
        graceSecs: 1,
      }),
      update_config: updateConfigIx(d.programId, key(), {}),
      maker_deposit: makerDepositIx(d, key(), key(), 1n),
      maker_withdraw: makerWithdrawIx(d, key(), key(), 1n),
      fill_quote: fillQuoteIx(d, key(), key(), key(), 1n),
      prove_touch: proveTouchIx(d, key(), key(), key()),
      settle_expired: settleExpiredIx(d.programId, key(), key()),
      close_cover: closeCoverIx(d.programId, key(), key()),
    };
    for (const ix of IDL.instructions) {
      const ours = built[ix.name as keyof typeof built];
      expect(ours.programId.equals(KISS_PROGRAM_ID)).toBe(true);
      expect(ours.keys.length).toBe(ix.accounts.length);
      ix.accounts.forEach((a, i) => {
        const meta = ours.keys[i];
        expect(meta?.isSigner, `${ix.name}.${a.name} signer`).toBe(Boolean(a.signer));
        expect(meta?.isWritable, `${ix.name}.${a.name} writable`).toBe(Boolean(a.writable));
        if (a.address) expect(meta?.pubkey.toBase58(), `${ix.name}.${a.name}`).toBe(a.address);
      });
    }
  });

  it('encodes arguments as Borsh', () => {
    const init = initializeIx(d, key(), {
      maxPayout: 1_000_000_000n,
      maxConfBps: 50,
      startDelaySecs: 3,
      graceSecs: 600,
    });
    expect(toHex(init.data.subarray(8))).toBe(
      '00ca9a3b00000000' + '3200' + '03000000' + '58020000',
    );
    const all = updateConfigIx(d.programId, key(), {
      maxPayout: 2n,
      maxConfBps: 3,
      startDelaySecs: 4,
      graceSecs: 5,
      paused: true,
    });
    expect(toHex(all.data.subarray(8))).toBe(
      '010200000000000000' + '010300' + '0104000000' + '0105000000' + '0101',
    );
    expect(toHex(updateConfigIx(d.programId, key(), { paused: false }).data.subarray(8))).toBe(
      '00000000' + '0100',
    );
    expect(toHex(fillQuoteIx(d, key(), key(), key(), 42n).data.subarray(8))).toBe(
      '2a00000000000000',
    );
    expect(proveTouchIx(d, key(), key(), key()).data).toHaveLength(8);
  });

  it('mirrors every KissError code and message', () => {
    expect(IDL.errors.map((e) => [e.name, e.msg])).toEqual(KISS_ERRORS.map(([n, m]) => [n, m]));
    for (const [i, e] of IDL.errors.entries()) expect(e.code).toBe(6000 + i);
  });

  it('mirrors the program constants', () => {
    const constant = (name: string) => IDL.constants.find((c) => c.name === name)?.value;
    const bytes = (v: Uint8Array) => `[${Array.from(v).join(', ')}]`;
    expect(constant('QUOTE_DOMAIN')).toBe(bytes(QUOTE_DOMAIN));
    expect(constant('CONFIG_SEED')).toBe(bytes(SEEDS.config));
    expect(constant('VAULT_SEED')).toBe(bytes(SEEDS.vault));
    expect(constant('MAKER_SEED')).toBe(bytes(SEEDS.maker));
    expect(constant('COVER_SEED')).toBe(bytes(SEEDS.cover));
    expect(constant('MIN_WINDOW_SECS')).toBe(String(MIN_WINDOW_SECS));
    expect(constant('MAX_WINDOW_SECS')).toBe(String(MAX_WINDOW_SECS));
    expect(constant('MIN_PAYOUT')).toBe(String(MIN_PAYOUT));
  });

  it('derives the program data address the IDL program expects', () => {
    const ix = initializeIx(d, key(), {
      maxPayout: 1n,
      maxConfBps: 1,
      startDelaySecs: 1,
      graceSecs: 1,
    });
    const expected = PublicKey.findProgramAddressSync(
      [KISS_PROGRAM_ID.toBytes()],
      new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111'),
    )[0];
    expect(ix.keys[5]?.pubkey.equals(expected)).toBe(true);
  });
});
