# 0007. A 229-byte signed quote, read through Ed25519 instruction introspection

Date: 27 Sep 2026

## Context

- **Where signing happens.** Quotes are made off-chain by makers and must be verified on-chain in the buyer's transaction.
- **Size.** Transactions are limited to 1,232 bytes.
- **Replay.** A quote must not be replayable across programs, clusters or buyers.
- **The known attack.** The Ed25519 precompile verifies whatever its offsets point at, including bytes in other instructions.

## Decision

- **Layout.** A fixed 229-byte Borsh layout (PROTOCOL.md §6.1). It binds `domain`, `program_id`, `usdc_mint` (which differs per cluster), `maker`, `buyer` and a random `nonce`.
- **The signed bytes are the quote.** The program takes no quote terms as arguments. The one argument, `nonce`, exists for PDA derivation and must equal the signed nonce.
- **Where the signature sits.** The Ed25519 instruction must come directly before `fill_quote`. The program requires:
  - exactly one signature;
  - all three instruction-index fields equal to `0xFFFF`;
  - bounds-checked offsets;
  - a 229-byte message.
- **Golden vector.** A byte-exact vector (PROTOCOL.md §6.4) is asserted by the Rust and TypeScript codecs.

## Consequences

- A fill transaction is about 900 bytes.
- Quotes can't be replayed across deployments, clusters, buyers or nonces.
- **Wallet risk.** Wallets must not insert instructions between the Ed25519 check and `fill_quote`. Verify with Phantom, Solflare and Backpack in M4. If one does, relax the check to a backward search for the matching Ed25519 instruction, still requiring the `0xFFFF` indices.
- **Format changes bump `QUOTE_DOMAIN`.**
