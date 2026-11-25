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

/**
 * Attributed logs, or null when successful history is demonstrably incomplete. A target lifecycle
 * instruction cannot be discarded as an unrelated mention merely because its event was omitted.
 * This checks supplied evidence, not RPC/provider completeness or cryptographic authenticity.
 */
export function coverTransactionLogs(
  address: PublicKey,
  tx: CoverTransaction,
  programId: PublicKey = KISS_PROGRAM_ID,
): string[] | null {
  if (!tx.logs.length || tx.logs.includes('Log truncated')) return null;
  const stack: string[] = [];
  for (const line of tx.logs) {
    const invoke = line.match(/^Program (\w+) invoke \[(\d+)\]$/);
    const exit = line.match(/^Program (\w+) (?:success|failed:.*)$/);
    if (invoke?.[1]) {
      if (Number(invoke[2]) !== stack.length + 1) return null;
      stack.push(invoke[1]);
    } else if (exit?.[1]) {
      if (stack.pop() !== exit[1]) return null;
    }
  }
  if (stack.length) return null;
  const own = programLogs(tx.logs, programId);
  const lifecycle = [
    ['fill', DISCRIMINATORS.fillQuote, 3],
    ['tripped', DISCRIMINATORS.proveTouch, 0],
    ['expired', DISCRIMINATORS.settleExpired, 0],
    ['closed', DISCRIMINATORS.closeCover, 1],
  ] as const;
  let cursor = 0;
  for (const ix of tx.instructions) {
    if (!ix.programId) return null;
    if (!ix.programId.equals(programId)) continue;
    const required = lifecycle.find(([, discriminator]) =>
      bytesEqual(ix.data.subarray(0, 8), discriminator),
    );
    if (!required) continue;
    const [event, , coverIndex] = required;
    const target = ix.accounts[coverIndex];
    if (!target) return null;
    if (!target.equals(address)) continue;
    const tag = `Program log: ${event} cover=${address.toBase58()}`;
    const at = own.findIndex(
      (line, i) => i >= cursor && (line === tag || line.startsWith(`${tag} `)),
    );
    if (at < 0) return null;
    cursor = at + 1;
  }
  return own;
}

const field = (line: string, name: string) => line.match(new RegExp(`\\b${name}=(-?\\d+)`))?.[1];

/**
 * The latest lifetime at `address`. Successful transactions must be newest-first in total execution
 * order, including history through its fill. Incomplete/ambiguous reconstruction returns null.
 */
export function coverFromTransactions(
  address: PublicKey,
  txs: readonly CoverTransaction[],
  programId: PublicKey = KISS_PROGRAM_ID,
): CoverHistory | null {
  const tag = (event: string) => `Program log: ${event} cover=${address.toBase58()}`;
  if (new Set(txs.map((tx) => tx.signature)).size !== txs.length) return null;
  const attributed = txs.map((tx) => ({ tx, logs: coverTransactionLogs(address, tx, programId) }));
  if (attributed.some(({ logs }) => logs === null)) return null;
  // Oldest-first events, but retain execution order inside each transaction (close then refill).
  const events = attributed.reverse().flatMap(({ tx, logs }) =>
    (logs ?? []).flatMap((line) => {
      const event = ['fill', 'tripped', 'expired', 'closed'].find(
        (e) => line === tag(e) || line.startsWith(`${tag(e)} `),
      );
      return event ? [{ tx, line, event }] : [];
    }),
  );
  const fill = events.findLast((e) => e.event === 'fill');
  if (!fill) return null;
  const window = fill.line.match(/\bwindow=(-?\d+)\.\.(-?\d+)/);
  const fills = fill.tx.instructions.flatMap((ix, i) =>
    ix.programId?.equals(programId) &&
    bytesEqual(ix.data.subarray(0, 8), DISCRIMINATORS.fillQuote) &&
    ix.accounts[3]?.equals(address)
      ? [i]
      : [],
  );
  if (fills.length !== 1) return null;
  const at = fills[0] ?? -1;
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

  const lifetime = events.slice(events.indexOf(fill) + 1);
  const terminal = lifetime.filter((e) => e.event === 'tripped' || e.event === 'expired');
  const closures = lifetime.filter((e) => e.event === 'closed');
  const resolution = terminal[0];
  const closed = closures[0];
  if (terminal.length > 1 || closures.length > 1) return null;
  if (closed && (!resolution || lifetime.indexOf(closed) < lifetime.indexOf(resolution)))
    return null;
  const tripped = resolution?.event === 'tripped' ? resolution : undefined;
  const expired = resolution?.event === 'expired' ? resolution : undefined;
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
