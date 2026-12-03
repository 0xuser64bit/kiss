# 0011. Web: Next.js 16, CSS custom properties, wallet-adapter, web3.js 1.x, `@anchor-lang/core`

Date: 27 Sep 2026

## Context

- **The owner's stack.** Airbag's web app is Next.js 16 with CSS custom properties; its ADR 0013 moved it off Tailwind.
- **Solana libraries.** Solana wallet connection is still mostly `@solana/wallet-adapter`, on web3.js 1.x, and `@anchor-lang/core` 1.2 builds on web3.js 1.x too.
- **Secrets.** Two server-side secrets exist: the Pyth API key and a mainnet RPC URL.

## Decision

- `apps/web` uses the Next.js 16 App Router, with design tokens as CSS custom properties (no Tailwind).
- Wallets: `@solana/wallet-adapter-react`, with Wallet Standard auto-detection.
- Transactions are built by `packages/sdk` (`@solana/web3.js` 1.99 and `@anchor-lang/core` 1.2).
  *Superseded in part by ADR 0015: the SDK encodes instructions itself, without `@anchor-lang/core`.*
- `lightweight-charts` 5 draws price against the barrier.
- **Server route handlers own the secrets:**
  - `/api/pyth/*` proxies Hermes (latest and SSE) with the API key.
  - `/api/positions` reads Jupiter accounts through the mainnet RPC.

  Nothing secret goes in a `NEXT_PUBLIC_*` variable.
- A Content-Security-Policy like Airbag's: `connect-src` allows only self, the devnet RPC and the maker URLs; no framing; no third-party scripts.

## Consequences

- The web app matches the owner's other projects.
- web3.js 1.x is the legacy line next to `@solana/kit`; migrating is v2 work.
- **Read the bundled docs.** Next.js 16 ships its own documentation in `node_modules/next/dist/docs/`; read it before using an API.

Postscript (3 Dec 2026). As built, the app calls Hermes from `/api/price` and draws the price chart
itself (SVG, `PricingChart`); `lightweight-charts` was not needed and `/api/pyth/*` never shipped.
