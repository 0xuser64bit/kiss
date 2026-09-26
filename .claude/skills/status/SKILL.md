---
name: status
description: Close out a Tripwire working session — update docs/STATUS.md (Now block, backlog states and evidence, gate results, owner items, corrections, session log) so the next session can resume cold, then commit it. Use at the end of a session, before a context reset, or when asked for a status update.
---

# /status

1. **Gather.** Read `git log` since the last session-log entry, and `git status`.
2. **Update `docs/STATUS.md`:**
   - **Now:** the milestone, the next item, what's waiting on the owner, and one line on this session. Keep it under eight lines: the SessionStart hook prints it into every new session.
   - **Backlog:** the state and Verify evidence of every row you touched.
   - **Gates:** results for any gate reached.
   - **Owner checklist:** current states.
   - **Corrections:** a row for any document fixed this session, if one is missing.
   - **Session log:** one row with the date, the session number, what happened, and what is still unverified.
3. **Commit** as `docs: status, session <n>`.
4. **Tell the owner, briefly:** what got done, what's verified and what isn't, and what you need from them.
