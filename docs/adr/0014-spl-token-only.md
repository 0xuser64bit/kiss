# 0014. Classic SPL Token only: the mint, the vault and every token account

Date: 27 Sep 2026

## Context

- **What the spec said.** PROTOCOL.md §4 typed the mint and token program as `InterfaceAccount<Mint>`
  and `Interface<TokenInterface>`, which accept Token-2022 mints as well as classic SPL Token.
- **What Token-2022 would bring.** Its extensions break Kiss's accounting or custody:
  - a transfer fee delivers less than `amount` to the vault, so solvency (I1) fails from the first
    deposit;
  - a permanent delegate can move vault tokens without the Config PDA's signature;
  - a transfer hook runs another program's code inside every transfer.
- **What we actually need.** USDC on mainnet and Circle's devnet USDC are classic SPL Token mints, and
  a tUSDC test mint can be created under SPL Token. Nothing needs Token-2022.

## Decision

- The mint is `Account<Mint>`, every token account `Account<TokenAccount>` and the token program
  `Program<Token>`, all from `anchor_spl::token`. A Token-2022 mint fails `initialize` with
  `AccountOwnedByWrongProgram`.
- The `token_2022` feature of `anchor-spl` is compiled in only because Anchor 1.2's code generation
  for `init` token accounts calls `token_interface`; no account type accepts a Token-2022 account.

## Consequences

- One class of vault drains and solvency breaks is impossible by construction, and there is less to
  audit.
- If USDC ever moves to Token-2022, Kiss needs a new deployment (the mint is fixed at `initialize`
  anyway).
- USDC's issuer can still freeze token accounts, including the vault. That is a trust assumption of
  holding USDC at all, recorded in SECURITY.md.
