# Tripwire

**Set a tripwire at your liquidation price.** Liquidation cover for Solana perps: a fully
collateralized contract that pays you if the price touches your trigger. Competing makers quote it,
and anyone can resolve it with a signed Pyth price.

> **Status, 27 Sep 2026: design and plan only.** This repository holds the specs, decisions and
> backlog; no program is deployed yet. Built for the Solana Foundation Perps and Prediction Markets
> hackathon, and meant to outlive it. Work started on 27 Sep 2026.

## How it works

1. **Connect a wallet.** Tripwire finds your Jupiter Perps positions and shows your liquidation price,
   and the chance the price touches it in the next hour, day, three days and week.
2. **Choose the cover.** Pick a trigger (by default just before your liquidation price), a window and a
   payout.
3. **Buy the best quote.** Two or more makers quote a premium over signed RFQ. You buy the best one in
   one transaction, and the whole payout is escrowed on-chain at that moment.
4. **If the price touches your trigger during the window,** anyone (our keeper, you, a stranger) can
   post the signed Pyth price update. The program checks it and pays you in the same instruction.
5. **If it doesn't,** the maker gets the escrow back after a short grace period.

There's no pool, no liquidation engine and no insurance fund. Nothing can go into bad debt, because
every payout is funded before the cover exists.

## Why Solana

- **Pyth's pull oracle.** A signed price update from any moment in the window can be verified
  on-chain. So a touch is a proof: not a committee vote, not one exchange's candle.
- **The Ed25519 precompile and instruction introspection.** A maker's off-chain quote is verified
  on-chain and filled atomically: RFQ with competing makers, settled fully on-chain.
- **Sub-cent transactions.** Every trader gets a contract with their own trigger, not a shared market
  with a few fixed strikes.
- **The positions are already here.** Jupiter Perps accounts are public, so Tripwire reads your
  liquidation price straight from chain.

## What's here

| Path | What |
|---|---|
| [docs/BRIEF.md](docs/BRIEF.md) | The product, scope, milestones and hackathon constraints |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | The program, the quote format and the maker API (normative) |
| [docs/PRICING.md](docs/PRICING.md) | Touch-probability math and golden vectors |
| [docs/SECURITY.md](docs/SECURITY.md) | Threats, controls and the tests that prove them |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, flows, deployment, failure modes |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Verified external facts, with sources |
| [docs/adr/](docs/adr/) | Design decisions |
| [docs/STATUS.md](docs/STATUS.md) | Backlog, gates and progress |
| [docs/DEMO.md](docs/DEMO.md) | The demo script and submission checklist |
| [AGENTS.md](AGENTS.md) | How coding agents work in this repository |

## AI disclosure

This project is built with AI coding tools. What was made by whom:

| Part | Written by | Reviewed by the owner |
|---|---|---|
| The idea and the choice to build it | Owner (Arth), from an AI-assisted strategy review | n/a |
| Research, specs, ADRs and all documentation in `docs/` | Claude Code (Anthropic, Claude Opus 5.5) | Pending |
| Agent configuration (`AGENTS.md`, `CLAUDE.md`, `.claude/`) | Claude Code (Anthropic, Claude Opus 5.5) | Pending |
| All code, tests and CI | Not written yet | — |

Commits carry no co-author trailer (the owner's convention, carried over from Airbag), so this table is
the disclosure of record. It's updated as the owner reviews each part.

## License

[MIT](LICENSE)
