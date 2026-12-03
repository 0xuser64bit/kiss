# Contributing

Kiss moves money, so the bar is the specs and the tests. Thanks for helping hold it.

## Before you start

- **Read the spec for the area you're touching.** [PROTOCOL.md](docs/PROTOCOL.md) and
  [PRICING.md](docs/PRICING.md) are normative: the code matches them. If a change needs the spec to
  change, change the spec in the same pull request. A design decision gets a new
  [ADR](docs/adr/).
- **Open an issue first** for anything bigger than a fix, so the approach can be agreed before the
  work.
- **Security issues** go through private reporting, never a public issue
  ([SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability)).

## Setup

Node 24 and pnpm 11; for the program, Rust (pinned in `rust-toolchain.toml`), Solana CLI 3.1,
anchor-cli 1.2.0 and Surfpool 1.8.0. [AGENTS.md](AGENTS.md) → Commands lists every script.

```bash
pnpm install
pnpm check        # must be green before a pull request
pnpm e2e:local    # for changes to the program, the SDK, the makers or the keeper
```

Build the program only with `pnpm program:build` (SBPF v2); a bare `anchor build` produces a binary
devnet, mainnet and the tests can't load.

## The rules

[AGENTS.md](AGENTS.md) is the full list. The ones a review will check first:

- **Never weaken an invariant to make a test pass.** Full collateral, one transition per cover,
  payouts only to the buyer, and the proof and quote checks are listed in AGENTS.md → Invariants.
- **Tests first,** from the spec: golden vectors, every listed rejection case, exact boundaries.
  Never skip a test, loosen an assertion or reduce the invariant test's steps.
- **On-chain:** checked arithmetic, no floats, no `unwrap`, `expect`, `panic!` or `unsafe`.
- **Off-chain:** `bigint` for token amounts; decode the signed quote bytes, never trust a quote's
  JSON; never log a secret.
- **No new dependency** without discussing it in the issue first.
- **No secrets** in the repository, ever. `.env` and `.keys/` are gitignored; run
  `gitleaks git . --redact` before you push.
- **UI changes** are checked in a browser, at desktop and 375 px widths; say what you checked.

## Commits and pull requests

- Small commits with a conventional prefix and the area as scope: `feat(program):`, `fix(sdk):`,
  `test(keeper):`, `docs(adr):`, `chore:`.
- The commit body or the pull request says what was verified and how.
- Keep each pull request to one change; a refactor and a feature are two.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
