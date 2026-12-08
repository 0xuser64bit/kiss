/** `KissError` (PROTOCOL.md §10): Anchor numbers custom errors from 6000, in this order. */
export const KISS_ERRORS = [
  ['Paused', 'Fills are paused'],
  ['NotUpgradeAuthority', "Signer is not the program's upgrade authority"],
  ['Unauthorized', "Signer is not the admin, the maker's authority or the cover's buyer"],
  ['InvalidConfig', 'A config value is out of bounds'],
  ['InvalidAmount', 'Amount must be greater than zero'],
  ['InsufficientFree', "The maker's free balance is too low"],
  ['MissingEd25519Instruction', 'No Ed25519 instruction directly before fill_quote'],
  [
    'InvalidEd25519Instruction',
    'Ed25519 instruction header, count, indices or offsets are invalid',
  ],
  ['QuoteMalformed', "Quote is not 229 bytes or doesn't decode"],
  ['QuoteDomain', 'Quote has the wrong domain or version'],
  ['QuoteProgram', 'Quote is for another program'],
  ['QuoteMint', 'Quote is for another USDC mint'],
  ['QuoteMaker', 'Quote signer, quote maker and maker account disagree'],
  ['QuoteNonce', 'Nonce argument differs from the signed nonce'],
  ['QuoteBuyer', "Transaction signer is not the quote's buyer"],
  ['QuoteExpired', 'Quote has expired'],
  ['WindowTooShort', 'Window is shorter than the minimum after the start delay'],
  ['WindowTooLong', 'Window ends too far in the future'],
  ['InvalidBarrier', 'Barrier must be positive'],
  ['PayoutOutOfRange', 'Payout is out of range'],
  ['InvalidPremium', 'Premium must be positive and below the payout'],
  ['NotArmed', 'Cover is not armed'],
  ['ProofTooLate', 'Proof submitted after the grace period'],
  ['NotFullyVerified', 'Price update is not fully verified'],
  ['FeedMismatch', 'Price update is for another feed'],
  ['ExponentMismatch', 'Price update has another exponent'],
  ['OutsideWindow', 'Price update was published outside the window'],
  ['InvalidPrice', 'Price must be positive'],
  ['ConfidenceTooWide', 'Price confidence is wider than the cover allows'],
  ['NotCrossed', 'Price does not reach the barrier'],
  ['GraceNotElapsed', 'Too early to settle'],
  ['MathOverflow', 'Arithmetic overflow'],
  ['CoverArmed', 'The cover is still armed'],
  ['FillNotTopLevel', 'fill_quote must be a top-level instruction'],
] as const;

export type KissErrorName = (typeof KISS_ERRORS)[number][0];

export function kissError(
  code: number,
): { code: number; name: KissErrorName; message: string } | undefined {
  const entry = KISS_ERRORS[code - 6000];
  return entry ? { code, name: entry[0], message: entry[1] } : undefined;
}

/**
 * The Kiss error in a failed transaction's error or logs, if any: `{"InstructionError":[i,{"Custom":n}]}`
 * or a log line `custom program error: 0x17a4`.
 */
export function findKissError(
  error: unknown,
  logs: readonly string[] = [],
): ReturnType<typeof kissError> {
  const custom = JSON.stringify(error ?? null).match(/"Custom":(\d+)/);
  if (custom?.[1]) return kissError(Number(custom[1]));
  for (const line of logs) {
    const hex = line.match(/custom program error: 0x([0-9a-f]+)/i);
    if (hex?.[1]) return kissError(Number.parseInt(hex[1], 16));
  }
  return undefined;
}
