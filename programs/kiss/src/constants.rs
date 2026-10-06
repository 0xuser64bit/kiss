use anchor_lang::prelude::*;

/// Domain separation and version of the signed quote (PROTOCOL.md §6.1). A format change bumps the
/// trailing counter.
#[constant]
pub const QUOTE_DOMAIN: [u8; 16] = *b"KISS_QUOTE_00001";
/// Length of the signed quote message (PROTOCOL.md §6.1).
pub const QUOTE_LEN: usize = 229;

#[constant]
pub const MIN_WINDOW_SECS: i64 = 60;
#[constant]
pub const MAX_WINDOW_SECS: i64 = 2_592_000;
#[constant]
pub const MIN_PAYOUT: u64 = 1_000_000;
/// Upper bound on `max_payout`: premiums are computed in float64, exact only below 2^53
/// (PRICING.md). 10M USDC is far below that and far above any sane cover.
pub const MAX_PAYOUT_MAX: u64 = 10_000_000_000_000;
pub const BPS: u64 = 10_000;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const MAKER_SEED: &[u8] = b"maker";
#[constant]
pub const COVER_SEED: &[u8] = b"cover";

/// Config bounds, enforced by `initialize` and `update_config` (PROTOCOL.md §2).
pub const MAX_CONF_BPS_MIN: u16 = 1;
pub const MAX_CONF_BPS_MAX: u16 = 1_000;
pub const START_DELAY_SECS_MAX: u32 = 60;
pub const GRACE_SECS_MIN: u32 = 60;
pub const GRACE_SECS_MAX: u32 = 86_400;
