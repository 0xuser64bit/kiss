---
name: audit
description: Fresh-eyes security review of Kiss's money path using the security-auditor subagent, recorded in docs/SECURITY.md → Review history, with fixes landing one commit per finding when asked. Use after any change to on-chain code or the quote format, before a deploy, or when asked for a security review.
argument-hint: "[program | offchain | web | all] (default all)"
---

# /audit

1. **Scope and range.** The scope is `$ARGUMENTS`, or `all` if empty. The range runs from the end commit of the last review in `docs/SECURITY.md` → Review history to `HEAD`.
2. **Run the auditor.** Launch the `security-auditor` subagent with the scope and range. It returns a findings table and "Checked and fine" bullets.
3. **Verify each finding yourself,** with a failing test wherever possible. Drop any finding you can't substantiate, and say why.
4. **Record the review.** Add a heading `### Review <n>, <date>: <from>..<to>, <scope>` at the top of Review history, then the table: ID, severity, area, finding, fix.
5. **Fix or report.**
   - If asked to fix, work through the findings in order.
   - Otherwise list each Critical, High or Medium finding as open in the table.

   Each fix: a failing test first, then one commit per finding, `/check` green, and the table's fix cell set to the commit. A fix that changes the threat model updates SECURITY.md in the same commit.
6. **Report:** counts by severity, what's fixed, what's still open.
