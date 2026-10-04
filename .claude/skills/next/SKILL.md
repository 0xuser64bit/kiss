---
name: next
description: Take one Kiss task (the one given, or the next item in docs/ROADMAP.md) to a verified, committed change following the work loop in AGENTS.md. Use when asked to continue, keep going, or start the next task.
argument-hint: "[task, or empty for the next roadmap item]"
---

# /next: one task to a verified commit

The target is `$ARGUMENTS`. If that's empty, take the first item in `docs/ROADMAP.md` → Before mainnet, then Next, that can be done in code.

1. **Orient.**
   - Read `docs/ROADMAP.md` and the git log since the item was last touched.
   - If the task needs something only a maintainer can do (a key, funds, a deploy, a new dependency), stop and give the exact steps, and nothing else.
2. **Read the spec.** Read every section the task touches: PROTOCOL.md, PRICING.md, the SECURITY.md controls, the ADRs.
   - Write out the acceptance checks: every test the spec lists for it.
   - If the spec is ambiguous or silent, stop and ask. If it contains a plain factual error, fix the doc in the same commit.
3. **Delegate, or do it yourself.**

   | Work | Who |
   |---|---|
   | `programs/**` | `program-engineer` |
   | `packages/**`, `apps/maker`, `apps/keeper`, `scripts/` | `offchain-engineer` |
   | `apps/web` | `web-engineer` |
   | An unverified external fact | `researcher`, first |

   Give the subagent the task, the spec sections and the acceptance checks. You own the result: read the whole diff.
4. **Write the failing tests first,** then the smallest implementation that passes, matching the surrounding code.
5. **Verify** with `/check`: all green, nothing skipped, nothing weakened. Check UI work in the browser.
6. **Update the docs.** The spec sections the change affects, and ROADMAP.md when an item ships.
7. **Commit.** Use a conventional prefix with the area as scope, and a body saying what was verified. Several commits per task are fine, but each must be green.

Never push, deploy, send a mainnet transaction, move funds between wallets, or add a dependency without a maintainer's explicit yes.
