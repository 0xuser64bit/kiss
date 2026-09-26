---
name: audit
description: Fresh-eyes security pass over Tripwire's money path using the security-auditor subagent, recorded in docs/STATUS.md → Audits, with fixes landing one commit per finding when the owner says so. Use at the M1 and M5 gates (T-15, T-31), after any change to on-chain code or the quote format, or when asked for a security review.
argument-hint: "[program | offchain | web | all] (default all)"
---

# /audit

1. **Scope and range.** The scope is `$ARGUMENTS`, or `all` if empty. The range runs from the end commit of the last audit in `docs/STATUS.md` → Audits to `HEAD`; the first audit covers everything.
2. **Run the auditor.** Launch the `security-auditor` subagent with the scope and range. It returns a findings table and "Checked and fine" bullets.
3. **Verify each finding yourself,** with a failing test wherever possible. Drop any finding you can't substantiate, and say why.
4. **Record the audit.** Append to Audits a heading `### Audit <n>: <date>, <from>..<to>, <scope>`, then the table: ID, severity, area, finding, fix commit, state.
5. **Fix or queue.**
   - If the owner said "fix", work through the findings in order.
   - Otherwise add a backlog row for each Critical, High or Medium finding.

   Each fix: a failing test first, then one commit per finding, `/check` green, and the table state set to `fixed` with the commit. A fix that changes the threat model updates SECURITY.md in the same commit.
6. **Report to the owner:** counts by severity, what's fixed, what's still open.
