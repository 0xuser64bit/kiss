//! LiteSVM tests for every instruction in PROTOCOL.md §4, and the §5 invariants.
//! Run with `pnpm program:test` (anchor build, then cargo test).

// The harness passes LiteSVM's own `FailedTransactionMetadata` through; boxing it buys nothing.
#![allow(clippy::result_large_err)]

mod harness;

mod aliasing;
mod close_cover;
mod cpi;
mod fill_quote;
mod initialize;
mod invariants;
mod maker;
mod prove_touch;
mod settle_expired;
