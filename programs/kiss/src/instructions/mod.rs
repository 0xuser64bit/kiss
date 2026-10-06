pub mod close_cover;
pub mod fill_quote;
pub mod initialize;
pub mod maker_deposit;
pub mod maker_withdraw;
pub mod prove_touch;
pub mod settle_expired;
pub mod update_config;

pub use close_cover::*;
pub use fill_quote::*;
pub use initialize::*;
pub use maker_deposit::*;
pub use maker_withdraw::*;
pub use prove_touch::*;
pub use settle_expired::*;
pub use update_config::*;

use crate::{constants::*, errors::KissError};
use anchor_lang::prelude::*;

/// Checks every config value against the PROTOCOL.md §2 bounds.
pub(crate) fn check_config(
    max_payout: u64,
    max_conf_bps: u16,
    start_delay_secs: u32,
    grace_secs: u32,
) -> Result<()> {
    require!(
        max_payout >= MIN_PAYOUT
            && max_payout <= MAX_PAYOUT_MAX
            && (MAX_CONF_BPS_MIN..=MAX_CONF_BPS_MAX).contains(&max_conf_bps)
            && start_delay_secs <= START_DELAY_SECS_MAX
            && (GRACE_SECS_MIN..=GRACE_SECS_MAX).contains(&grace_secs),
        KissError::InvalidConfig
    );
    Ok(())
}
