use anchor_lang::prelude::*;

// Field order is spec (PROTOCOL.md §3): the keeper and the web app filter on these byte offsets
// with `memcmp`. Never reorder a field.

/// PDA `[b"config"]`, 125 bytes.
#[account]
#[derive(InitSpace, Debug)]
pub struct Config {
    pub admin: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault: Pubkey,
    pub max_payout: u64,
    pub max_conf_bps: u16,
    pub start_delay_secs: u32,
    pub grace_secs: u32,
    pub paused: bool,
    pub bump: u8,
    pub vault_bump: u8,
}

/// PDA `[b"maker", authority]`, 49 bytes.
#[account]
#[derive(InitSpace, Debug)]
pub struct Maker {
    pub authority: Pubkey,
    pub free: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Direction {
    /// Trips at price ≤ barrier (covers a long).
    Down,
    /// Trips at price ≥ barrier (covers a short).
    Up,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum CoverStatus {
    Armed,
    Tripped,
    Expired,
}

/// PDA `[b"cover", maker authority, nonce as u64 LE]`, 189 bytes. Lives until its buyer closes it
/// after it settles and its proof deadline passes (ADR 0017); until then its existence is the
/// replay protection for the quote's nonce.
#[account]
#[derive(InitSpace, Debug)]
pub struct Cover {
    pub maker: Pubkey,
    pub buyer: Pubkey,
    pub feed_id: [u8; 32],
    pub direction: Direction,
    pub barrier: i64,
    pub expo: i32,
    pub window_start: i64,
    pub window_end: i64,
    pub grace_secs: u32,
    pub max_conf_bps: u16,
    pub payout: u64,
    pub premium: u64,
    pub nonce: u64,
    pub status: CoverStatus,
    pub trip_price: i64,
    pub trip_conf: u64,
    pub trip_publish_time: i64,
    pub bump: u8,
}
