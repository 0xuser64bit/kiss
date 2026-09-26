---
name: check
description: Run Tripwire's full verification suite — Biome, typecheck, Vitest, the program build and LiteSVM tests including the invariant test, clippy, rustfmt, gitleaks — and report a pass/fail table. Use before every commit, whenever asked to verify, and as step 5 of /next.
---

# /check: verify everything that exists

Run from the repository root. Before T-02 there's no workspace: say so, run only the two gitleaks steps, and stop.

| Step | Command |
|---|---|
| Lint | `pnpm lint` |
| Types | `pnpm typecheck` |
| TypeScript tests | `pnpm test` |
| Program | `pnpm program:test` (anchor build + cargo test, including the invariant test) |
| Rust lint | `cargo clippy --workspace --all-targets -- -D warnings` |
| Rust format | `cargo fmt --all --check` |
| Secrets, history | `gitleaks git . --redact` |
| Secrets, uncommitted | `gitleaks git . --redact --pre-commit` |

Report a table with each step, its result, test counts (passed, failed, skipped) and the first error of any failure.

A failure gets fixed in the code, or reported. Never fix one by:
- skipping a test;
- loosening an assertion;
- reducing the invariant test's steps or seeds;
- adding an ignore without a comment saying why.
