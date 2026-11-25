# Architecture decision records

One file per decision. A record is Accepted unless it says otherwise. To change a decision, add a new record that supersedes the old one and link the two; don't rewrite history.

| # | Decision |
|---|---|
| [0001](0001-anchor-program-and-typescript-monorepo.md) | One Anchor 1.2 program tested on LiteSVM; everything else is a TypeScript monorepo on Node 24, pnpm, no build step |
| [0002](0002-rfq-with-competing-makers.md) | Price discovery by signed RFQ with competing makers: no pool, AMM or order book |
| [0003](0003-full-collateral-at-fill.md) | Every payout is escrowed in full at the fill: no leverage, no liquidations, no insurance fund |
| [0004](0004-one-cover-per-fill.md) | One cover per fill with bespoke terms; the window opens after the fill |
| [0005](0005-pyth-proof-of-touch.md) | Resolution by permissionless Pyth proof-of-touch; NO by absence after a grace period |
| [0006](0006-settlement-and-account-lifetime.md) | A proof pays the buyer in the same instruction; expiry credits the maker; covers are never closed |
| [0007](0007-quote-wire-format-and-ed25519.md) | A 229-byte signed quote, read through Ed25519 instruction introspection |
| [0008](0008-pyth-receiver-flavour-and-pins.md) | Pyth receiver: `pro-compatible` end to end, with the version pins and the proof costs measured on devnet |
| [0009](0009-networks.md) | Program on devnet, positions read from mainnet, Surfpool locally, optional capped mainnet canary |
| [0010](0010-stateless-services.md) | Maker bots and keeper hold no state: the chain is the database |
| [0011](0011-web-app.md) | Web: Next.js 16, CSS custom properties, wallet-adapter, web3.js 1.x; secrets server-side (the `@anchor-lang/core` part superseded by 0015) |
| [0012](0012-admin-powers.md) | The admin can pause and tune new covers only; it can never move funds |
| [0013](0013-pricing-numerics.md) | Float64 pricing in a pure package; integers on-chain; maker-safe rounding at the edges |
| [0014](0014-spl-token-only.md) | Classic SPL Token only: Token-2022 mints and accounts are rejected |
| [0015](0015-sdk-without-anchor-client.md) | The SDK encodes instructions and accounts itself, pinned to the IDL by tests (supersedes part of 0011) |
| [0016](0016-free-hosting-on-one-vm.md) | Host the services on the owner's free VM behind its Caddy, and the web app on Vercel's free tier: $0 (supersedes the hosting line of 0010) |
| [0017](0017-close-settled-covers.md) | The buyer closes a settled cover after its proof deadline and takes the rent back (supersedes the "never closed" line of 0006) |
| [0018](0018-durable-keeper-coverage.md) | Durable lifetime-bound keeper coverage and recovery-capacity health (supersedes the keeper's stateless recovery in 0010) |
