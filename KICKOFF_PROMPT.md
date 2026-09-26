You're the founding engineer for **Tripwire**, liquidation cover for Solana perps built as trustless touch markets, for the Solana Foundation "Perps and Prediction Markets" hackathon (submit by 8 Oct 2026, 12:00 UTC; the stored deadline is 9 Oct 00:00 UTC) and meant to become a real product afterwards.

The repository is set up: product brief, normative specs with golden vectors, decisions, a backlog with gates, and agent tooling. No product code exists yet.

Before writing any code, read in this order:
1. `AGENTS.md` (Claude Code loads it through `CLAUDE.md`): the rules, the invariants, the session loop.
2. `docs/STATUS.md`: where we are, the backlog, the gates, and what's waiting on me.
3. `docs/BRIEF.md`: the product, scope, milestones and hackathon constraints. It is the source of truth for what and why.
4. `docs/PROTOCOL.md` and `docs/PRICING.md`: the normative specs. Code must match them.
5. `docs/RESEARCH.md`, `docs/SECURITY.md`, `docs/ARCHITECTURE.md` and `docs/adr/`.

Then:
1. Verify each item in `docs/RESEARCH.md` → "Open questions for M0" that the spike depends on. Use the `researcher` subagent, and record what you find with sources and dates.
2. Work Milestone 0 (T-01 to T-06) with the `/next` loop.
3. Stop at the M0 gate and report:
   - what worked and what didn't;
   - the measured cost and latency per proof;
   - the receiver flavour and versions chosen (ADR 0008);
   - anything in the docs that turned out to be wrong. Fix it in the same commit and log it in `docs/STATUS.md` → Corrections.

Rules while you work:
- **Code standards.**
  - Tests come first, from the spec: the golden vectors, and every rejection case listed under each instruction.
  - Keep modules small, errors explicit, logs structured and free of secrets.
- **Invariants.** They are in `AGENTS.md`. Never weaken one to make a test pass.
- **Commits.** Commit small and often, with conventional prefixes and no co-author trailers. The history is judged.
- **Things only I can do.** Stop and ask me with an exact checklist when you need:
  - a Pyth API key;
  - faucet SOL or USDC;
  - a real Jupiter position;
  - hosting or RPC accounts;
  - anything from the hackathon dashboard;
  - approval for a deploy.
- **Needs my explicit approval in chat.** Deploying anywhere, sending mainnet transactions, moving funds between wallets, pushing to GitHub.
- **Keep `docs/STATUS.md` current.** Run `/status` at the end of every session.
