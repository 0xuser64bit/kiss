use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{constants::*, errors::KissError, program::Kiss, state::Config};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitializeArgs {
    pub max_payout: u64,
    pub max_conf_bps: u16,
    pub start_delay_secs: u32,
    pub grace_secs: u32,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = admin,
        seeds = [VAULT_SEED],
        bump,
        token::mint = usdc_mint,
        token::authority = config,
    )]
    pub vault: Account<'info, TokenAccount>,
    // Without the upgrade-authority gate anyone could initialize first, with their own mint.
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ KissError::NotUpgradeAuthority
    )]
    pub program: Program<'info, Kiss>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key())
            @ KissError::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub(crate) fn handler(ctx: Context<Initialize>, args: InitializeArgs) -> Result<()> {
    super::check_config(
        args.max_payout,
        args.max_conf_bps,
        args.start_delay_secs,
        args.grace_secs,
    )?;
    ctx.accounts.config.set_inner(Config {
        admin: ctx.accounts.admin.key(),
        usdc_mint: ctx.accounts.usdc_mint.key(),
        vault: ctx.accounts.vault.key(),
        max_payout: args.max_payout,
        max_conf_bps: args.max_conf_bps,
        start_delay_secs: args.start_delay_secs,
        grace_secs: args.grace_secs,
        paused: false,
        bump: ctx.bumps.config,
        vault_bump: ctx.bumps.vault,
    });
    Ok(())
}
