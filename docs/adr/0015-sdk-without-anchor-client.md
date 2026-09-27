# 0015. The SDK encodes instructions and accounts itself, pinned to the IDL by tests

Date: 27 Sep 2026. Supersedes the `@anchor-lang/core` part of ADR 0011.

## Context

- ADR 0011 planned to build transactions with `@solana/web3.js` 1.99 and `@anchor-lang/core` 1.2.
- **What Anchor's client would bring.** A `Program` object generated from the IDL, and with it
  `bn.js` numbers (the codebase uses `bigint` for u64 and i64), `buffer-layout`, `camelcase`,
  `eventemitter3`, `pako` and more. Every one of those is supply-chain surface in the browser that
  signs money transactions.
- **What Kiss actually needs.** Seven instructions with fixed arguments, three accounts with fixed
  layouts, and `memcmp` filters on byte offsets that PROTOCOL.md already specifies. The quote codec
  has to be hand-written anyway, to match the golden vector.

## Decision

- `packages/sdk` encodes instructions (discriminator plus Borsh arguments) and decodes accounts by
  offset, with `bigint` for every u64 and i64. Its only runtime dependency is `@solana/web3.js`.
- The IDL from `anchor build` is copied into the SDK (`pnpm program:build`) and **conformance tests
  pin the SDK to it**: every instruction's account order, signer and writable flags and fixed
  addresses; every discriminator (also checked against the Anchor sighash); argument encodings;
  every error code and message; the exported constants.

## Consequences

- One small dependency tree for the web app, the makers and the keeper, and `bigint` end to end.
- A program change that forgets the SDK fails `pnpm test` once `pnpm program:build` refreshes the
  IDL, instead of failing at runtime.
- No generated client to lean on: a new instruction means a hand-written builder and its test.
