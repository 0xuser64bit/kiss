---
name: next
description: Pick the next unblocked Tripwire backlog item from docs/STATUS.md (or the ID given) and take it to a verified, committed change following the session loop in AGENTS.md. Use when asked to continue, keep going, start the next task, or work on a backlog ID such as T-10.
argument-hint: "[backlog ID, e.g. T-10]"
---

# /next: one backlog item to a verified commit

The target is `$ARGUMENTS`. If that's empty, take the first `todo` row in `docs/STATUS.md` → Backlog whose dependencies are all `done`.

1. **Orient.**
   - Read `docs/STATUS.md`: Now, Owner checklist, Backlog.
   - Confirm the target's dependencies are `done`. If it depends on an open owner item (O-n), stop and give the owner that item's exact steps, and nothing else.
   - Set the row to `doing` and update Now.
2. **Read the spec.** Read every section the row cites: PROTOCOL.md, PRICING.md, the SECURITY.md rows, the ADRs.
   - Write out the acceptance checks: the row's Verify column plus every test the spec lists for it.
   - If the spec is ambiguous or silent, stop and ask. If it contains a plain factual error, fix the doc in the same commit and add a Corrections row.
3. **Delegate, or do it yourself.**

   | Work | Who |
   |---|---|
   | `programs/**` | `program-engineer` |
   | `packages/**`, `apps/maker`, `apps/keeper`, `spike/`, `scripts/` | `offchain-engineer` |
   | `apps/web` | `web-engineer` |
   | An unverified external fact | `researcher`, first |

   Give the subagent the row, the spec sections and the acceptance checks. You own the result: read the whole diff.
4. **Write the failing tests first,** then the smallest implementation that passes, matching the surrounding code.
5. **Verify** with `/check`: all green, nothing skipped, nothing weakened. Check UI work in the browser.
6. **Record it** in `docs/STATUS.md`:
   - set the row to `done`, with one line of evidence in its Verify cell (test counts, signatures, measurements);
   - update Now;
   - add a Corrections row for every doc you fixed.
7. **Commit.** Use a conventional prefix with the area as scope, and a body saying what was verified. Several commits per item are fine, but each must be green.
8. **Stop at gates.** If the item is a gate (T-06, T-16, T-21, T-24, T-30, T-36), fill in its table in STATUS.md and stop for the owner's go or no-go.

Never push, deploy, send a mainnet transaction, move funds between wallets, or add a dependency without the owner's explicit yes in chat.
