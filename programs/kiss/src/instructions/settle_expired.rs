use anchor_lang::prelude::*;

use crate::{
    constants::MAKER_SEED,
    errors::KissError,
    state::{Cover, CoverStatus, Maker},
};

#[derive(Accounts)]
pub struct SettleExpired<'info> {
    #[account(mut)]
    pub cover: Account<'info, Cover>,
    #[account(mut, seeds = [MAKER_SEED, cover.maker.as_ref()], bump = maker.bump)]
    pub maker: Account<'info, Maker>,
}

/// Permissionless. Credits the whole escrow to the maker's free balance; moves no tokens.
pub(crate) fn handler(ctx: Context<SettleExpired>) -> Result<()> {
    let cover = &mut ctx.accounts.cover;
    require!(cover.status == CoverStatus::Armed, KissError::NotArmed);
    let now = Clock::get()?.unix_timestamp;
    let deadline = cover
        .window_end
        .checked_add(i64::from(cover.grace_secs))
        .ok_or(KissError::MathOverflow)?;
    // The mirror of prove_touch's `now <= deadline`: the two can never both succeed.
    require!(now > deadline, KissError::GraceNotElapsed);

    let maker = &mut ctx.accounts.maker;
    maker.free = maker
        .free
        .checked_add(cover.payout)
        .ok_or(KissError::MathOverflow)?;
    cover.status = CoverStatus::Expired;
    msg!("expired cover={}", cover.key());
    Ok(())
}
