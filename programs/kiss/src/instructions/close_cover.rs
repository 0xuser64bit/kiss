use anchor_lang::prelude::*;

use crate::{
    errors::KissError,
    state::{Cover, CoverStatus},
};

#[derive(Accounts)]
pub struct CloseCover<'info> {
    /// Paid the rent at the fill, and gets it back.
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(mut, has_one = buyer @ KissError::Unauthorized, close = buyer)]
    pub cover: Account<'info, Cover>,
}

/// The buyer closes a settled cover once nothing can change it, and takes the rent back (ADR 0017).
/// After `window_end`, `fill_quote` refuses any quote with that window, so the freed address can't
/// be armed again by the old signed quote; a settled cover holds no escrow, so I1 is unchanged.
pub(crate) fn handler(ctx: Context<CloseCover>) -> Result<()> {
    let cover = &ctx.accounts.cover;
    require!(cover.status != CoverStatus::Armed, KissError::CoverArmed);
    let now = Clock::get()?.unix_timestamp;
    let deadline = cover
        .window_end
        .checked_add(i64::from(cover.grace_secs))
        .ok_or(KissError::MathOverflow)?;
    require!(now > deadline, KissError::GraceNotElapsed);
    msg!("closed cover={}", cover.key());
    Ok(())
}
