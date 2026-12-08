//! Kiss: fully collateralized one-touch cover on Solana, quoted by makers over signed RFQ and
//! resolved by anyone with a signed Pyth price. The normative spec is docs/PROTOCOL.md.
#![allow(clippy::result_large_err)]

use anchor_lang::prelude::*;

pub mod constants;
pub mod ed25519;
pub mod errors;
pub mod instructions;
pub mod quote;
pub mod state;

pub use instructions::*;

declare_id!("2Rg7a72ScjSoZhcwbAEm2pNxkJbtAimtZdCmQs1qL4N7");

#[program]
pub mod kiss {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, args: InitializeArgs) -> Result<()> {
        instructions::initialize::handler(ctx, args)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, args: UpdateConfigArgs) -> Result<()> {
        instructions::update_config::handler(ctx, args)
    }

    pub fn maker_deposit(ctx: Context<MakerDeposit>, amount: u64) -> Result<()> {
        instructions::maker_deposit::handler(ctx, amount)
    }

    pub fn maker_withdraw(ctx: Context<MakerWithdraw>, amount: u64) -> Result<()> {
        instructions::maker_withdraw::handler(ctx, amount)
    }

    pub fn fill_quote(ctx: Context<FillQuote>, nonce: u64) -> Result<()> {
        instructions::fill_quote::handler(ctx, nonce)
    }

    pub fn prove_touch(ctx: Context<ProveTouch>) -> Result<()> {
        instructions::prove_touch::handler(ctx)
    }

    pub fn settle_expired(ctx: Context<SettleExpired>) -> Result<()> {
        instructions::settle_expired::handler(ctx)
    }

    pub fn close_cover(ctx: Context<CloseCover>) -> Result<()> {
        instructions::close_cover::handler(ctx)
    }
}
