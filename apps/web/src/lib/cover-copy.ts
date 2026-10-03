// A cover in a sentence, for its social card and its page's title: the server renders both, so
// nothing here may be a client module.
import { type CoverAccount, feedSymbol, fixedToNumber } from '@kiss/sdk';
import { duration, price, usdc, utc } from './format';

/** Hours and minutes, UTC: a card or a title doesn't need the seconds. */
const hm = (unix: number) => `${utc(unix).slice(0, 5)} UTC`;

export interface CoverCopy {
  status: CoverAccount['status'];
  /** The terms: "SOL/USD at or below $119.49". */
  terms: string;
  /** What happened, or what is at stake. */
  headline: string;
  /** Short facts, each a label and a value. */
  facts: Array<[label: string, value: string]>;
  /** One line for a page title or a link preview. */
  summary: string;
}

export function coverCopy(c: CoverAccount, cluster: string): CoverCopy {
  const feed = feedSymbol(c.feedId) ?? 'Pyth feed';
  const at = (v: bigint) => `$${price(fixedToNumber(v, c.expo))}`;
  const side = c.direction === 'down' ? 'at or below' : 'at or above';
  const terms = `${feed} ${side} ${at(c.barrier)}`;
  const money = cluster === 'mainnet' ? 'USDC' : 'test USDC';
  const window = duration(c.windowEnd - c.windowStart);
  if (c.status === 'tripped') {
    return {
      status: c.status,
      terms,
      headline: `Touched. Paid ${usdc(c.payout)} ${money}.`,
      facts: [
        ['Pyth printed', `${at(c.tripPrice)} at ${utc(c.tripPublishTime)}`],
        ['Into the window', `${duration(c.tripPublishTime - c.windowStart)} of ${window}`],
        ['Premium paid', `${usdc(c.premium)} ${money}`],
      ],
      summary: `Touched and paid: ${terms}. Pyth printed ${at(c.tripPrice)} and the buyer was paid ${usdc(c.payout)} ${money} in the same instruction.`,
    };
  }
  if (c.status === 'expired') {
    return {
      status: c.status,
      terms,
      headline: 'No touch. The escrow went back to the maker.',
      facts: [
        ['Window', `${hm(c.windowStart)} to ${hm(c.windowEnd)}`],
        ['Payout escrowed', `${usdc(c.payout)} ${money}`],
        ['Premium kept', `${usdc(c.premium)} ${money}`],
      ],
      summary: `Expired: ${terms}. No signed Pyth price touched the trigger in its ${window} window.`,
    };
  }
  return {
    status: c.status,
    terms,
    headline: `${usdc(c.payout)} ${money} escrowed, waiting for a touch.`,
    facts: [
      ['Window', `${hm(c.windowStart)} to ${hm(c.windowEnd)}`],
      ['Premium paid', `${usdc(c.premium)} ${money}`],
      ['Escrowed', 'In full'],
    ],
    summary: `Armed: ${terms}. ${usdc(c.payout)} ${money} sits in the vault until Pyth touches the trigger or the window ends.`,
  };
}
