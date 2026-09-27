use anchor_lang::prelude::*;

use crate::{constants::CONFIG_SEED, errors::KissError, state::Config};

/// One `Option` per knob; `None` leaves it unchanged. There is no admin rotation in the MVP.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct UpdateConfigArgs {
    pub max_payout: Option<u64>,
    pub max_conf_bps: Option<u16>,
    pub start_delay_secs: Option<u32>,
    pub grace_secs: Option<u32>,
    pub paused: Option<bool>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ KissError::Unauthorized,
    )]
    pub config: Account<'info, Config>,
}

/// Tunes new covers only: existing covers keep the grace and confidence limit they were filled
/// with (ADR 0012).
pub(crate) fn handler(ctx: Context<UpdateConfig>, args: UpdateConfigArgs) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let max_payout = args.max_payout.unwrap_or(config.max_payout);
    let max_conf_bps = args.max_conf_bps.unwrap_or(config.max_conf_bps);
    let start_delay_secs = args.start_delay_secs.unwrap_or(config.start_delay_secs);
    let grace_secs = args.grace_secs.unwrap_or(config.grace_secs);
    super::check_config(max_payout, max_conf_bps, start_delay_secs, grace_secs)?;

    config.max_payout = max_payout;
    config.max_conf_bps = max_conf_bps;
    config.start_delay_secs = start_delay_secs;
    config.grace_secs = grace_secs;
    config.paused = args.paused.unwrap_or(config.paused);
    msg!(
        "config max_payout={} max_conf_bps={} start_delay_secs={} grace_secs={} paused={}",
        config.max_payout,
        config.max_conf_bps,
        config.start_delay_secs,
        config.grace_secs,
        config.paused
    );
    Ok(())
}
