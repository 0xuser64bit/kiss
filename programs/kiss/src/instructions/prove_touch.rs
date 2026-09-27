use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

use crate::{
    constants::{BPS, CONFIG_SEED},
    errors::KissError,
    state::{Config, Cover, CoverStatus, Direction},
};

#[derive(Accounts)]
pub struct ProveTouch<'info> {
    #[account(mut)]
    pub cover: Account<'info, Cover>,
    /// Anchor's owner check against the ADR 0008 receiver is the first defence.
    pub price_update: Account<'info, PriceUpdateV2>,
    /// The vault's authority.
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, address = config.vault)]
    pub vault: Account<'info, TokenAccount>,
    /// Any USDC account the buyer owns.
    #[account(mut, token::mint = usdc_mint, token::authority = cover.buyer)]
    pub buyer_usdc: Account<'info, TokenAccount>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

/// Permissionless: anyone may prove a touch, and the payout always goes to the buyer. Reads
/// `price_message` directly: `get_price_no_older_than*` measures age from now, which is
/// meaningless for a proof, and `get_price_unchecked` skips the verification level (ADR 0005).
pub(crate) fn handler(ctx: Context<ProveTouch>) -> Result<()> {
    let cover = &ctx.accounts.cover;
    require!(cover.status == CoverStatus::Armed, KissError::NotArmed);
    let now = Clock::get()?.unix_timestamp;
    let deadline = cover
        .window_end
        .checked_add(i64::from(cover.grace_secs))
        .ok_or(KissError::MathOverflow)?;
    require!(now <= deadline, KissError::ProofTooLate);

    let update = &ctx.accounts.price_update;
    require!(
        update.verification_level == VerificationLevel::Full,
        KissError::NotFullyVerified
    );
    let m = &update.price_message;
    require!(m.feed_id == cover.feed_id, KissError::FeedMismatch);
    require!(m.exponent == cover.expo, KissError::ExponentMismatch);
    require!(
        cover.window_start <= m.publish_time && m.publish_time <= cover.window_end,
        KissError::OutsideWindow
    );
    require!(m.price > 0, KissError::InvalidPrice);
    let price = u128::try_from(m.price).map_err(|_| KissError::InvalidPrice)?;
    let spread = u128::from(m.conf)
        .checked_mul(u128::from(BPS))
        .ok_or(KissError::MathOverflow)?;
    let limit = u128::from(cover.max_conf_bps)
        .checked_mul(price)
        .ok_or(KissError::MathOverflow)?;
    require!(spread <= limit, KissError::ConfidenceTooWide);
    let crossed = match cover.direction {
        Direction::Down => m.price <= cover.barrier,
        Direction::Up => m.price >= cover.barrier,
    };
    require!(crossed, KissError::NotCrossed);

    let (price, conf, expo, publish_time) = (m.price, m.conf, m.exponent, m.publish_time);
    let cover = &mut ctx.accounts.cover;
    cover.status = CoverStatus::Tripped;
    cover.trip_price = price;
    cover.trip_conf = conf;
    cover.trip_publish_time = publish_time;

    let bump = [ctx.accounts.config.bump];
    let seeds: &[&[&[u8]]] = &[&[CONFIG_SEED, &bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.buyer_usdc.to_account_info(),
                authority: ctx.accounts.config.to_account_info(),
            },
            seeds,
        ),
        cover.payout,
        ctx.accounts.usdc_mint.decimals,
    )?;
    msg!(
        "tripped cover={} price={} conf={} expo={} publish_time={}",
        cover.key(),
        price,
        conf,
        expo,
        publish_time
    );
    Ok(())
}
