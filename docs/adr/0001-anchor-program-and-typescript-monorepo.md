# 0001. One Anchor program; a TypeScript monorepo for everything else

Date: 27 Sep 2026

## Context

One developer, twelve days, six deliverables: an on-chain program, an SDK, two maker bots, a keeper and a web app. The owner's Airbag repo settled a TypeScript toolchain that works (its ADR 0001). Anchor 1.x is current: 1.2.0, released 4 Sep 2026. It is built on Solana 3.x crates, and its default test template is LiteSVM. The Pyth receiver SDK 2.0.0 is built on the same crates.

## Decision

- **On-chain.** One Anchor 1.2 program, `programs/tripwire`. Its tests are Rust on **LiteSVM**: fast and hermetic, able to write any account (synthetic Pyth updates, `ProgramData`) and to set the clock to the exact second. There are no validator-based TypeScript tests for the program.
- **Off-chain.** TypeScript everywhere, strict, in a **pnpm workspace**:
  - `packages/pricing`
  - `packages/sdk`
  - `packages/jupiter`
  - `apps/maker`
  - `apps/keeper`
  - `apps/web`

  Each directory is created in the milestone that needs it, not before.
- **Runtime and build.** Node 24 runs `.ts` directly: packages export `src/*.ts`, with no build step. Only erasable syntax is allowed (`erasableSyntaxOnly`: no enums, namespaces or parameter properties). Next.js compiles the packages through `transpilePackages`.
- **Tooling.** Biome for lint and format. Vitest for tests, fast-check for property tests. `tsc --noEmit` for types.
- **Stdlib before dependencies.** `node:crypto` for Ed25519 signing, `node:http` for the services, global `fetch` and `WebSocket`.

## Consequences

- One `pnpm install`, one `pnpm check`. There is no `dist/` to go stale.
- **The quote codec exists twice**, in Rust (the program) and TypeScript (the SDK). Both assert the byte-exact golden vector in PROTOCOL.md §6.4, so they can't drift apart.
- **Pricing exists only in TypeScript.** The program never prices anything; it compares integers.
- The IDL JSON is copied into `packages/sdk` after each program build, so TypeScript work never needs the Rust toolchain.
