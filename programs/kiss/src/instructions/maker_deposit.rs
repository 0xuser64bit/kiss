use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::{CONFIG_SEED, MAKER_SEED},
    errors::KissError,
    state::{Config, Maker},
};

#[derive(Accounts)]
pub struct MakerDeposit<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + Maker::INIT_SPACE,
        seeds = [MAKER_SEED, authority.key().as_ref()],
        bump,
    )]
    pub maker: Account<'info, Maker>,
    #[account(mut, token::mint = usdc_mint, token::authority = authority)]
    pub authority_usdc: Account<'info, TokenAccount>,
    #[account(mut, address = config.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Allowed while paused.
pub(crate) fn handler(ctx: Context<MakerDeposit>, amount: u64) -> Result<()> {
    require!(amount > 0, KissError::InvalidAmount);

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.authority_usdc.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.usdc_mint.decimals,
    )?;

    let maker = &mut ctx.accounts.maker;
    // A fresh account is zeroed. Its address is bound to the signer by the seeds, so this only
    // ever writes the signer's own key.
    if maker.authority == Pubkey::default() {
        maker.authority = ctx.accounts.authority.key();
        maker.bump = ctx.bumps.maker;
    }
    maker.free = maker
        .free
        .checked_add(amount)
        .ok_or(KissError::MathOverflow)?;
    Ok(())
}
