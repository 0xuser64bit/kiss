//! LiteSVM tests for every instruction in PROTOCOL.md §4.
//! Run with `pnpm program:test` (anchor build, then cargo test).

// The harness passes LiteSVM's own `FailedTransactionMetadata` through; boxing it buys nothing.
#![allow(clippy::result_large_err)]

mod harness;

mod fill_quote;
mod initialize;
mod maker;
mod prove_touch;
mod settle_expired;
