use anchor_lang::prelude::*;

/// PROTOCOL.md §10. The order fixes the codes (6000 upwards): append, never reorder.
#[error_code]
pub enum KissError {
    #[msg("Fills are paused")]
    Paused,
    #[msg("Signer is not the program's upgrade authority")]
    NotUpgradeAuthority,
    #[msg("Signer is not the admin, the maker's authority or the cover's buyer")]
    Unauthorized,
    #[msg("A config value is out of bounds")]
    InvalidConfig,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("The maker's free balance is too low")]
    InsufficientFree,
    #[msg("No Ed25519 instruction directly before fill_quote")]
    MissingEd25519Instruction,
    #[msg("Ed25519 instruction header, count, indices or offsets are invalid")]
    InvalidEd25519Instruction,
    #[msg("Quote is not 229 bytes or doesn't decode")]
    QuoteMalformed,
    #[msg("Quote has the wrong domain or version")]
    QuoteDomain,
    #[msg("Quote is for another program")]
    QuoteProgram,
    #[msg("Quote is for another USDC mint")]
    QuoteMint,
    #[msg("Quote signer, quote maker and maker account disagree")]
    QuoteMaker,
    #[msg("Nonce argument differs from the signed nonce")]
    QuoteNonce,
    #[msg("Transaction signer is not the quote's buyer")]
    QuoteBuyer,
    #[msg("Quote has expired")]
    QuoteExpired,
    #[msg("Window is shorter than the minimum after the start delay")]
    WindowTooShort,
    #[msg("Window ends too far in the future")]
    WindowTooLong,
    #[msg("Barrier must be positive")]
    InvalidBarrier,
    #[msg("Payout is out of range")]
    PayoutOutOfRange,
    #[msg("Premium must be positive and below the payout")]
    InvalidPremium,
    #[msg("Cover is not armed")]
    NotArmed,
    #[msg("Proof submitted after the grace period")]
    ProofTooLate,
    #[msg("Price update is not fully verified")]
    NotFullyVerified,
    #[msg("Price update is for another feed")]
    FeedMismatch,
    #[msg("Price update has another exponent")]
    ExponentMismatch,
    #[msg("Price update was published outside the window")]
    OutsideWindow,
    #[msg("Price must be positive")]
    InvalidPrice,
    #[msg("Price confidence is wider than the cover allows")]
    ConfidenceTooWide,
    #[msg("Price does not reach the barrier")]
    NotCrossed,
    #[msg("Too early to settle")]
    GraceNotElapsed,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("The cover is still armed")]
    CoverArmed,
    #[msg("fill_quote must be a top-level instruction")]
    FillNotTopLevel,
}
