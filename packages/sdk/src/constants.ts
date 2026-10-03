import { PublicKey } from '@solana/web3.js';
import { fromHex } from './bytes.ts';

/** The Kiss program (vanity id; the same on every cluster it is deployed to). */
export const KISS_PROGRAM_ID = new PublicKey('KissVNBhvRaKfTsdiSBuGGRF9TVq9bhaip4P64pMdzJ');

/** PROTOCOL.md §2. */
export const QUOTE_DOMAIN = new TextEncoder().encode('KISS_QUOTE_00001');
export const QUOTE_LEN = 229;
export const MIN_WINDOW_SECS = 60;
export const MAX_WINDOW_SECS = 2_592_000;
export const MIN_PAYOUT = 1_000_000n;
export const USDC_DECIMALS = 6;

export const SEEDS = {
  config: new TextEncoder().encode('config'),
  vault: new TextEncoder().encode('vault'),
  maker: new TextEncoder().encode('maker'),
  cover: new TextEncoder().encode('cover'),
} as const;

/** Anchor discriminators: sha256("global:<name>")[..8] and sha256("account:<Name>")[..8]. */
export const DISCRIMINATORS = {
  initialize: fromHex('afaf6d1f0d989bed'),
  updateConfig: fromHex('1d9efcbf0a53db63'),
  makerDeposit: fromHex('2e81fa5efd8b84b4'),
  makerWithdraw: fromHex('f2fa5403aebdc22b'),
  fillQuote: fromHex('0c74e1848e4aa7fd'),
  proveTouch: fromHex('b93fa46efb9b5b09'),
  settleExpired: fromHex('bb443928794849a1'),
  closeCover: fromHex('735c2b379a1476b7'),
  Config: fromHex('9b0caae01efacc82'),
  Maker: fromHex('1fffe83d261cbd93'),
  Cover: fromHex('689da0c16885e44a'),
  PriceUpdateV2: fromHex('22f123639d7ef4cd'),
} as const;

/** Account sizes including the discriminator (PROTOCOL.md §3). */
export const ACCOUNT_SIZE = { Config: 125, Maker: 49, Cover: 189, PriceUpdateV2: 134 } as const;

export const SYSVAR_INSTRUCTIONS_ID = new PublicKey('Sysvar1nstructions1111111111111111111111111');
export const BPF_LOADER_UPGRADEABLE_ID = new PublicKey(
  'BPFLoaderUpgradeab1e11111111111111111111111',
);
