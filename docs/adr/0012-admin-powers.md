# 0012. The admin can pause and tune new covers only; it can never move funds

Date: 27 Sep 2026

## Context

- **Drift's lesson.** Drift lost about $285M on 1 Apr 2026 when an attacker got two of five council signers to pre-sign transactions with durable nonces, then used them to seize admin powers.
- **How users read a protocol.** Judges and users look first at what an admin can do.

## Decision

- **`Config.admin` can:**
  - pause new fills;
  - change `max_payout`, `max_conf_bps`, `start_delay_secs` and `grace_secs`, which apply to future covers only.
- **It can't:**
  - move any funds;
  - change an existing cover, whose terms are copied in at fill;
  - block withdrawals, proofs or settlement;
  - change the USDC mint.
- **`initialize` requires the program's upgrade authority**, so nobody can initialize it first.
- **The upgrade authority is the real power.**
  - During the hackathon it's the owner's devnet key.
  - Afterwards it moves to a hardware wallet or Squads v4 with a timelock.
  - Never pre-sign or blind-sign, and never use durable nonces for admin actions.

## Consequences

- A pause can never trap funds, and the trust story fits in one sentence.
- An upgrade could still change everything. That's disclosed in SECURITY.md and mitigated by how the key is held.
