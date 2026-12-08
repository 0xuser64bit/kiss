use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};
use solana_sdk_ids::ed25519_program;

use crate::{
    constants::*,
    ed25519,
    errors::KissError,
    quote::Quote,
    state::{Config, Cover, CoverStatus, Maker},
};

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct FillQuote<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [MAKER_SEED, maker.authority.as_ref()], bump = maker.bump)]
    pub maker: Account<'info, Maker>,
    // `init` fails if the (maker, nonce) cover exists: this is the replay protection.
    #[account(
        init,
        payer = buyer,
        space = 8 + Cover::INIT_SPACE,
        seeds = [COVER_SEED, maker.authority.as_ref(), &nonce.to_le_bytes()],
        bump,
    )]
    pub cover: Account<'info, Cover>,
    #[account(mut, token::mint = usdc_mint, token::authority = buyer)]
    pub buyer_usdc: Account<'info, TokenAccount>,
    #[account(mut, address = config.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    /// CHECK: the address constraint pins it to the instructions sysvar.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Arms a cover from a maker's signed quote. The terms come only from the Ed25519 instruction
/// directly before this one; `nonce` is an argument only to derive the cover's address.
pub(crate) fn handler(ctx: Context<FillQuote>, nonce: u64) -> Result<()> {
    let config = &ctx.accounts.config;
    require!(!config.paused, KissError::Paused);

    // Top level only: under CPI the instructions sysvar's "current index" is the outer
    // transaction's, so "directly before this one" would resolve against the wrong list and the
    // Ed25519-binding guarantee would not hold (PROTOCOL.md §6.3, `TRANSACTION_LEVEL_STACK_HEIGHT`).
    require!(
        anchor_lang::solana_program::instruction::get_stack_height() == 1,
        KissError::FillNotTopLevel
    );

    // The Ed25519 instruction must sit directly before this one.
    let instructions = ctx.accounts.instructions.to_account_info();
    let current = load_current_index_checked(&instructions)?;
    let previous = current
        .checked_sub(1)
        .ok_or(KissError::MissingEd25519Instruction)?;
    let ed25519_ix = load_instruction_at_checked(usize::from(previous), &instructions)
        .map_err(|_| KissError::MissingEd25519Instruction)?;
    require_keys_eq!(
        ed25519_ix.program_id,
        ed25519_program::ID,
        KissError::MissingEd25519Instruction
    );
    let signed = ed25519::parse(&ed25519_ix.data)?;
    let quote = Quote::decode(signed.message)?;

    require!(quote.domain == QUOTE_DOMAIN, KissError::QuoteDomain);
    require_keys_eq!(quote.program_id, crate::ID, KissError::QuoteProgram);
    require_keys_eq!(quote.usdc_mint, config.usdc_mint, KissError::QuoteMint);
    require_keys_eq!(signed.pubkey, quote.maker, KissError::QuoteMaker);
    require_keys_eq!(
        quote.maker,
        ctx.accounts.maker.authority,
        KissError::QuoteMaker
    );
    require_eq!(quote.nonce, nonce, KissError::QuoteNonce);
    require_keys_eq!(quote.buyer, ctx.accounts.buyer.key(), KissError::QuoteBuyer);

    let now = Clock::get()?.unix_timestamp;
    require!(now <= quote.valid_until, KissError::QuoteExpired);

    // An already-ended window is too short, not too long: name the common case explicitly.
    require!(quote.window_end > now, KissError::WindowTooShort);
    // Nothing published before the fill, or within the start delay, can trip the cover.
    let window_start = now
        .checked_add(i64::from(config.start_delay_secs))
        .ok_or(KissError::MathOverflow)?;
    let window_len = quote
        .window_end
        .checked_sub(window_start)
        .ok_or(KissError::MathOverflow)?;
    require!(window_len >= MIN_WINDOW_SECS, KissError::WindowTooShort);
    let horizon = quote
        .window_end
        .checked_sub(now)
        .ok_or(KissError::MathOverflow)?;
    require!(horizon <= MAX_WINDOW_SECS, KissError::WindowTooLong);

    require!(quote.barrier > 0, KissError::InvalidBarrier);
    require!(
        quote.payout >= MIN_PAYOUT && quote.payout <= config.max_payout,
        KissError::PayoutOutOfRange
    );
    require!(
        quote.premium > 0 && quote.premium < quote.payout,
        KissError::InvalidPremium
    );

    // Full collateral: the premium plus the maker's collateral is exactly the payout.
    let collateral = quote
        .payout
        .checked_sub(quote.premium)
        .ok_or(KissError::MathOverflow)?;
    let maker = &mut ctx.accounts.maker;
    require!(maker.free >= collateral, KissError::InsufficientFree);
    maker.free = maker
        .free
        .checked_sub(collateral)
        .ok_or(KissError::MathOverflow)?;

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.buyer_usdc.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.buyer.to_account_info(),
            },
        ),
        quote.premium,
        ctx.accounts.usdc_mint.decimals,
    )?;

    let (grace_secs, max_conf_bps) = (config.grace_secs, config.max_conf_bps);
    let cover = &mut ctx.accounts.cover;
    cover.set_inner(Cover {
        maker: quote.maker,
        buyer: quote.buyer,
        feed_id: quote.feed_id,
        direction: quote.direction,
        barrier: quote.barrier,
        expo: quote.expo,
        window_start,
        window_end: quote.window_end,
        grace_secs,
        max_conf_bps,
        payout: quote.payout,
        premium: quote.premium,
        nonce: quote.nonce,
        status: CoverStatus::Armed,
        trip_price: 0,
        trip_conf: 0,
        trip_publish_time: 0,
        bump: ctx.bumps.cover,
    });
    msg!(
        "fill cover={} maker={} buyer={} payout={} premium={} window={}..{}",
        cover.key(),
        quote.maker,
        quote.buyer,
        quote.payout,
        quote.premium,
        window_start,
        quote.window_end
    );
    Ok(())
}
