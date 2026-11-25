# 0018. Keep durable coverage, not money state, in the keeper

Date: 25 Nov 2026

Supersedes the keeper's stateless recovery assumption in [0010](0010-stateless-services.md).
Maker state and on-chain authority are unchanged.

## Context

A one-day cover takes 1,440 chronological minute requests to replay. Even without fetch or proof
latency, a restart after its window can exhaust the default ten-minute grace before finding a late
touch. The chain records terms and status, not which oracle seconds the keeper already checked.
Newest-first replay only relocates the failure; it does not bound full recovery.

## Decision

- Persist lifetime- and deployment-bound coverage snapshots plus a write-ahead invalidation journal
  using Node's filesystem and crypto stdlib. No database dependency or on-chain change.
- Chain reads create watches and determine status. Local state grants no payout authority and
  stores no keys. Strict bounded checksums detect corruption, not a malicious host.
- Fsync gaps before asynchronous proof work, including late ticks that invalidate pending saves;
  serialize snapshot saves and journal compaction. Replay the recent five-second tail on restart.
- One writer on a persistent keeper-only volume. Errors and stale checkpoints fail health, not
  the proof loop. Do not delete/reset a volume while covers are armed.
- Expose cumulative deadline-ordered restart work and conservative outage/fetch/proof reserves
  (PROTOCOL §9). Capacity is an operator alert, not permissionless fill admission or a guarantee.

## Consequences

Short restarts preserve already checked time and old failed-proof gaps. Cold starts, long outages,
lost/corrupt state, insufficient fees, oracle omissions and blocked transactions remain liveness
risks. Operators must validate their capacity, storage latency and oracle access before mainnet.
Fresh directories are required for reset/forked local validators, even when their genesis repeats.
