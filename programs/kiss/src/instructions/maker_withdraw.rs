use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::{CONFIG_SEED, MAKER_SEED},
    errors::KissError,
    state::{Config, Maker},
};

#[derive(Accounts)]
pub struct MakerWithdraw<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    // Seeds from the stored authority, so a foreign signer fails `has_one` with `Unauthorized`.
    #[account(
        mut,
        seeds = [MAKER_SEED, maker.authority.as_ref()],
        bump = maker.bump,
        has_one = authority @ KissError::Unauthorized,
    )]
    pub maker: Account<'info, Maker>,
    #[account(mut, token::mint = usdc_mint, token::authority = authority)]
    pub authority_usdc: Account<'info, TokenAccount>,
    #[account(mut, address = config.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

/// Allowed while paused: funds are never trapped by a pause.
pub(crate) fn handler(ctx: Context<MakerWithdraw>, amount: u64) -> Result<()> {
    require!(amount > 0, KissError::InvalidAmount);
    let maker = &mut ctx.accounts.maker;
    require!(amount <= maker.free, KissError::InsufficientFree);
    maker.free = maker
        .free
        .checked_sub(amount)
        .ok_or(KissError::MathOverflow)?;

    let bump = [ctx.accounts.config.bump];
    let seeds: &[&[&[u8]]] = &[&[CONFIG_SEED, &bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.authority_usdc.to_account_info(),
                authority: ctx.accounts.config.to_account_info(),
            },
            seeds,
        ),
        amount,
        ctx.accounts.usdc_mint.decimals,
    )
}
