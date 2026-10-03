// A cover rebuilt from its transactions, for a cover whose buyer closed it (ADR 0017). The fill's
// Ed25519 instruction carries the maker's signed quote, the cover's terms; the program's log lines
// carry the rest: the window's start, the trip, the expiry and the close (PROTOCOL.md §4.5–4.8).
import type { PublicKey } from '@solana/web3.js';
import type { CoverAccount } from './accounts.ts';
import { decodeQuote } from './quote.ts';

export interface CoverTransaction {
  signature: string;
  logs: readonly string[];
  /** Data of each Ed25519-program instruction in the transaction. */
  ed25519: readonly Uint8Array[];
}

export interface CoverHistory {
  /**
   * The cover as it last stood. `graceSecs` and `maxConfBps` came from the Config at the fill and
   * appear in no transaction: they are 0 here, and a reader must not show them.
   */
  cover: CoverAccount;
  fill: string;
  proof?: string;
  settle?: string;
  close?: string;
}

/** The signed message of an Ed25519 instruction holding one signature, or undefined. */
function signedMessage(data: Uint8Array): Uint8Array | undefined {
  if (data.length < 16 || data[0] !== 1) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const offset = view.getUint16(10, true);
  const size = view.getUint16(12, true);
  return offset + size <= data.length ? data.subarray(offset, offset + size) : undefined;
}

const field = (line: string, name: string) => line.match(new RegExp(`\\b${name}=(-?\\d+)`))?.[1];

/** The cover at `address` from its transactions, or null when none of them filled it. */
export function coverFromTransactions(
  address: PublicKey,
  txs: readonly CoverTransaction[],
): CoverHistory | null {
  const tag = (event: string) => `Program log: ${event} cover=${address.toBase58()}`;
  const find = (event: string) => {
    for (const tx of txs) {
      const line = tx.logs.find((l) => l === tag(event) || l.startsWith(`${tag(event)} `));
      if (line) return { tx, line };
    }
    return undefined;
  };
  const fill = find('fill');
  if (!fill) return null;
  const window = fill.line.match(/\bwindow=(-?\d+)\.\.(-?\d+)/);
  let quote: ReturnType<typeof decodeQuote> | undefined;
  for (const data of fill.tx.ed25519) {
    const message = signedMessage(data);
    if (!message) continue;
    try {
      quote = decodeQuote(message);
      break;
    } catch {
      // Not a Kiss quote: another signature check in the same transaction.
    }
  }
  if (!quote || !window?.[1] || !window[2]) return null;
  if (Number(window[2]) !== quote.windowEnd) return null;

  const tripped = find('tripped');
  const expired = find('expired');
  const closed = find('closed');
  const cover: CoverAccount = {
    maker: quote.maker,
    buyer: quote.buyer,
    feedId: quote.feedId,
    direction: quote.direction,
    barrier: quote.barrier,
    expo: quote.expo,
    windowStart: Number(window[1]),
    windowEnd: quote.windowEnd,
    graceSecs: 0,
    maxConfBps: 0,
    payout: quote.payout,
    premium: quote.premium,
    nonce: quote.nonce,
    status: tripped ? 'tripped' : expired ? 'expired' : 'armed',
    tripPrice: BigInt(tripped ? (field(tripped.line, 'price') ?? 0) : 0),
    tripConf: BigInt(tripped ? (field(tripped.line, 'conf') ?? 0) : 0),
    tripPublishTime: Number(tripped ? (field(tripped.line, 'publish_time') ?? 0) : 0),
    bump: 0,
  };
  return {
    cover,
    fill: fill.tx.signature,
    proof: tripped?.tx.signature,
    settle: expired?.tx.signature,
    close: closed?.tx.signature,
  };
}
