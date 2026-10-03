# Demo and submission

The demo has to prove the one claim in two minutes: **cover a trader buys in one transaction, that no
maker can default on, and that anyone can resolve with a signed Pyth price.** Nothing in the video is
mocked. If something isn't built, it isn't shown.

## 1. Pitch video (≤ 3:00)

| Time | Shot | On screen | Say |
|---|---|---|---|
| 0:00–0:15 | Hook | "10 Oct 2025: $3.21B liquidated in 60 seconds." Then a Solana perp position with its liquidation price | "Every perp app shows you your liquidation price. Not one will sell you protection against it." |
| 0:15–0:40 | Real position | Connect a wallet holding a **small real mainnet Jupiter 10x SOL long** (O-4). Kiss decodes its `Position` account; the liquidation price matches Jupiter's own UI side by side. The hero number: "Chance SOL touches $182.91 in the next 24 h: 0.47%". Without a position of the owner's: the ticket reads any public wallet's positions (`/cover?wallet=<address>`, or "Or read any wallet's positions"), say a real 28x SOL long, and the landing instrument gives the number for a new position | "That's your real position, read straight from chain, and the actual chance you get liquidated today." |
| 0:40–1:05 | Quote race | "Cover 24 h, $50 payout": two signed quotes arrive (Maker A, Maker B) with different premiums. Buy the cheaper one in one transaction. The escrow card: "Payout fully funded". Explorer link | "Two makers compete for your cover. One transaction, and the whole payout is locked on-chain. No pool. Nobody can default." |
| 1:05–1:50 | **A real touch** | Switch to a pre-armed 10-minute demo cover (§3) with a trigger 0.15% from spot. The live Pyth line crosses the trigger; the keeper posts the signed update; the cover flips to **TRIPPED** and USDC lands in the buyer's wallet | "The price just touched. Our keeper posted Pyth's signed price, the program checked it, and paid, in one transaction. No committee. No Binance candle." |
| 1:50–2:15 | Proof | The proof card shows feed, price, confidence, publish time, verification level `Full` and the transaction. Replay an update from outside the window: `OutsideWindow`. "Anyone can post this proof; here's the command." | "You don't have to trust us. That's the proof, and the program rejects anything outside the window." |
| 2:15–2:40 | Makers and the ledger | The makers page: the vault equation live, each maker's exposure and result. Then the ledger: every cover, what it paid out, and "Priced, then what happened" (covers priced around 64% touched about half the time). A terminal shows the invariant test passing | "Makers are fully collateralized and priced honestly, and you can check it: every cover, its price, and how often covers like it touched. The books balance to the unit, by construction." |
| 2:40–3:00 | Why Solana, what's next | Pyth pull proofs · Ed25519 RFQ · one market per trader · a cover as a Blink. Next: the payout deposited straight into your Phoenix margin to *save* the position. Repo, program id, live URL | "Kiss makes Solana leverage survivable. Set a kiss at your liquidation price." |

Disclose on screen and aloud: **positions are read from mainnet, covers run on devnet**, unless the
mainnet canary is approved and live (T-33), in which case reshoot 0:40–1:50 on mainnet with covers
capped at 10 USDC.

## 2. Technical video (≤ 5:00)

1. **Architecture** (ARCHITECTURE.md §1). The chain is the database; services are stateless, and
   `pnpm smoke` buys a cover through the live site in about ten seconds.
2. **`fill_quote`.** The 229-byte quote, Ed25519 introspection, the `0xFFFF` rule and why it exists,
   the bindings (domain, program, mint, buyer, nonce), the window starting after the fill.
3. **`prove_touch`.** `Full`, feed, exponent, window, confidence, barrier; why not
   `get_price_no_older_than`; the time partition with settlement. Then liveness: the keeper's sweep
   proved two touches from Pyth's history after an outage (cover `6fNh6aX3…`, `origin: history` on
   `/keeper/health`), and `cli.ts prove --scan` lets anyone do the same.
3b. **`close_cover`.** The rent comes back once nothing can change a cover; why the old quote can
   never fill again (`WindowTooShort` after `window_end`); a closed cover's page rebuilt from its
   transactions.
4. **The invariant test** running: seeds, steps, I1–I6.
5. **Pricing.** The first-passage formula, golden vectors, the honest pricing table.
6. **Threat model highlights.** S2, S6, S16, S23.

## 3. Arming the demo covers

`pnpm e2e:devnet` arms them, against the running makers and keeper:
- It buys, from the cheaper maker each time, one `Down` cover at spot × (1 − 0.001) and one `Up` at
  spot × (1 + 0.001), each with a 10-minute window and a 5 USDC payout (and an expiring cover, to
  show settlement).
- At σ = 60%, each touches within 10 minutes about 70% of the time by the model; on devnet without a
  Pyth key the keeper sees only the cluster's push feed, which moves about every five minutes, so a
  brief touch can be missed. It is likely that one of the pair is proven, but not certain.
- It prints the cover addresses and every signature; open a cover in the app to watch it, or to
  prove it yourself from the browser.

The first run on devnet (1 Oct) tripped its `Up` cover on a real Pyth print, proven keylessly.

To arm a pair on its own, without the rest of the run: `pnpm ops arm --yes` (SOL, 10 bps each side,
10 minutes, 5 USDC; `--market ETH`, `--bps`, `--minutes`, `--payout` and `--side down` change it).
It prints each cover's address to open in the app.

Makers normally refuse triggers this close (`too_close`). The demo makers run with
`MAKER_MIN_DISTANCE_BPS=5`, and the 0.1% triggers are 10 bps away.

## 4. Preflight (the morning of recording)

- [ ] `pnpm check` green, and the program at the commit you'll show.
- [ ] `pnpm ops status` with `MAKER_URLS` and `KEEPER_URL` at the hosted services: I1 holds, both
  makers and the keeper ok, the keeper's fees and the faucet's float not low.
- [ ] The keeper's `/health`: price age under 2 s, watching covers, no errors.
- [ ] Both makers' `/health` are ok, with `free` at least 3× the demo payouts.
- [ ] The Pyth API key works: makers quote and the keeper streams.
- [ ] Devnet RPC healthy. The buyer wallet has SOL for fees and USDC for premiums.
- [ ] The mainnet Jupiter position (O-4) is open and far from liquidation.
- [ ] Browser: a clean profile, zoom 110%, notifications off, only the wallet extension.
- [ ] Screen recorder at 1080p; the terminal font large enough.
- [ ] A run-through of the full script once, off camera.

## 5. If nothing touches

- Re-arm and take another recording (each pair costs a few USDC of devnet premium).
- Use whichever of SOL, ETH and BTC is moving; BTC has a lower σ, so arm it at ±0.10%.
- Never fake a touch. As a last resort, show a touch from an earlier recording, clearly labelled
  with its date and transaction.

## 6. Submission checklist (by 8 Oct 2026, 12:00 UTC)

- [ ] **Rules re-read** on the day they publish (probably around 2 Oct); BRIEF.md §7 corrected.
- [ ] **Repository**:
  - public (O-9), MIT, README final (T-34);
  - the AI disclosure reviewed by the owner (O-10);
  - the start date (27 Sep) disclosed.
- [ ] **Program**:
  - program id, deploy transaction and IDL recorded in the README;
  - explorer links for one fill, one touch-paid proof and one settlement.
- [ ] **Live URL**:
  - works in a fresh browser, on phone width too;
  - the maker and keeper health endpoints are green.
- [ ] **Videos**: the pitch video (≤ 3:00) and the technical video (≤ 5:00), uploaded and publicly
  viewable. Test the links while logged out.
- [ ] **Submission form**: the links, a short description, the sponsor tracks chosen (up to 3, if
  any fit).
- [ ] **Services stay up until 23 Oct**:
  - the Pyth key is valid through judging;
  - RPC isn't on the OrbitFlare free week;
  - makers funded, the keeper funded for fees.
- [ ] **Colosseum World's Fair** (12 Oct): decide after reading its rules.

## 7. Keep-alive until judging ends (23 Oct)

- No breaking changes on the deployed program. Fixes go behind a new deploy only if they're critical,
  and are noted in the README.
- Check the health endpoints daily and top up the maker balances and keeper fees.
- Keep one maker quoting at all times so judges can buy a cover themselves.
