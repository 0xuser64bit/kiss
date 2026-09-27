//! Kiss: fully collateralized one-touch cover on Solana, quoted by makers over signed RFQ and
//! resolved by anyone with a signed Pyth price. The normative spec is docs/PROTOCOL.md.
#![allow(clippy::result_large_err)]

use anchor_lang::prelude::*;

pub mod constants;
pub mod ed25519;
pub mod errors;
pub mod quote;
pub mod state;

declare_id!("KissHwgk2Zaa98ZhVweTL2L3FjXNGYg3HBDv3g5pkpD");

#[program]
pub mod kiss {}
