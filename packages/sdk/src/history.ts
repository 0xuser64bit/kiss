// A cover rebuilt from its transactions, for a cover whose buyer closed it (ADR 0017). The fill's
// Ed25519 instruction carries the maker's signed quote, the cover's terms; the program's log lines
// carry the rest: the window's start, the trip, the expiry and the close (PROTOCOL.md §4.5–4.8).
import { Ed25519Program, type PublicKey } from '@solana/web3.js';
import type { CoverAccount } from './accounts.ts';
import { bytesEqual } from './bytes.ts';
import { DISCRIMINATORS, KISS_PROGRAM_ID, QUOTE_LEN } from './constants.ts';
import { coverPda } from './pda.ts';
import { decodeQuote } from './quote.ts';

export interface CoverTransaction {
  /** Only successful transactions may be used as history. */
  signature: string;
  logs: readonly string[];
  /** Top-level instructions in transaction order, with address-table lookups resolved. */
  instructions: readonly {
    programId: PublicKey | undefined;
    accounts: readonly (PublicKey | undefined)[];
    data: Uint8Array;
  }[];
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

/** A quote whose local bytes and maker were verified by a successful Ed25519 instruction. */
function signedQuote(data: Uint8Array): ReturnType<typeof decodeQuote> | undefined {
  if (data.length !== 16 + 32 + 64 + QUOTE_LEN || data[0] !== 1 || data[1] !== 0) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if ([4, 8, 14].some((at) => view.getUint16(at, true) !== 0xffff)) return undefined;
  const signature = view.getUint16(2, true);
  const signer = view.getUint16(6, true);
  const offset = view.getUint16(10, true);
  const size = view.getUint16(12, true);
  if (signature + 64 > data.length || signer + 32 > data.length || offset + size > data.length)
    return undefined;
  try {
    const quote = decodeQuote(data.subarray(offset, offset + size));
    return bytesEqual(data.subarray(signer, signer + 32), quote.maker.toBytes())
      ? quote
      : undefined;
  } catch {
    return undefined;
  }
}

/** Only this program's own log messages, excluding other instructions and CPI callees. */
export function programLogs(logs: readonly string[], programId: PublicKey): string[] {
  const stack: string[] = [];
  const own: string[] = [];
  const program = programId.toBase58();
  for (const line of logs) {
    const invoke = line.match(/^Program (\w+) invoke \[\d+\]$/);
    const exit = line.match(/^Program (\w+) (?:success|failed:.*)$/);
    if (invoke?.[1]) stack.push(invoke[1]);
    else if (exit?.[1]) {
      if (stack.at(-1) === exit[1]) stack.pop();
      else stack.length = 0;
    } else if (stack.at(-1) === program && line.startsWith('Program log: ')) own.push(line);
  }
  return own;
}

const field = (line: string, name: string) => line.match(new RegExp(`\\b${name}=(-?\\d+)`))?.[1];

/** The cover at `address` from its transactions, or null when none of them filled it. */
export function coverFromTransactions(
  address: PublicKey,
  txs: readonly CoverTransaction[],
  programId: PublicKey = KISS_PROGRAM_ID,
): CoverHistory | null {
  const tag = (event: string) => `Program log: ${event} cover=${address.toBase58()}`;
  const find = (event: string) => {
    for (const tx of txs) {
      const line = programLogs(tx.logs, programId).find(
        (l) => l === tag(event) || l.startsWith(`${tag(event)} `),
      );
      if (line) return { tx, line };
    }
    return undefined;
  };
  const fill = find('fill');
  if (!fill) return null;
  const window = fill.line.match(/\bwindow=(-?\d+)\.\.(-?\d+)/);
  const at = fill.tx.instructions.findIndex(
    (ix) =>
      ix.programId?.equals(programId) &&
      bytesEqual(ix.data.subarray(0, 8), DISCRIMINATORS.fillQuote) &&
      ix.accounts[3]?.equals(address),
  );
  const previous = fill.tx.instructions[at - 1];
  const quote = previous?.programId?.equals(Ed25519Program.programId)
    ? signedQuote(previous.data)
    : undefined;
  if (!quote || !window?.[1] || !window[2]) return null;
  if (
    !quote.programId.equals(programId) ||
    !coverPda(programId, quote.maker, quote.nonce).equals(address)
  )
    return null;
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
