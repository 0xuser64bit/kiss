//! PROTOCOL.md §5: seeded random sequences of deposit, withdraw, fill, prove, settle, close and
//! clock warps, with I1–I6 asserted after every step against an exact model.
//!
//! `KISS_INVARIANT_SEEDS` and `KISS_INVARIANT_STEPS` override the defaults (64 × 200 = 12,800
//! steps; the M1 gate needs at least 10,000 steps over at least 50 seeds). A failure prints the
//! seed and step so it can be replayed.

use std::collections::{HashMap, HashSet};

use anchor_lang::{error::ErrorCode, prelude::Pubkey};
use kiss::{
    errors::KissError,
    state::{Cover, CoverStatus, Direction},
};
use pyth_solana_receiver_sdk::price_update::VerificationLevel;

use crate::harness::*;

/// SplitMix64: small, seedable, no dependency.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn range(&mut self, lo: i64, hi: i64) -> i64 {
        lo + self.below((hi - lo + 1) as u64) as i64
    }
    fn chance(&mut self, percent: u64) -> bool {
        self.below(100) < percent
    }
}

struct Modelled {
    address: Pubkey,
    maker: usize,
    buyer: usize,
    /// The cover as filled: I5 compares every field but status and trip_* against it.
    terms: Cover,
}

struct World {
    env: Env,
    makers: Vec<User>,
    buyers: Vec<User>,
    covers: Vec<Modelled>,
    /// The model: expected free balance per maker, wallet balance per buyer and status per cover.
    free: Vec<u64>,
    buyer_usdc: Vec<u64>,
    status: HashMap<Pubkey, CoverStatus>,
    /// Covers their buyer has closed (ADR 0017): settled, and gone from chain.
    closed: HashSet<Pubkey>,
    /// I4: every change to a maker's free balance, by kind.
    flows: Vec<[u64; 4]>,
}

const DEPOSIT: usize = 0;
const WITHDRAW: usize = 1;
const FILL: usize = 2;
const SETTLE: usize = 3;

fn expect(result: &TxResult, expected: Result<(), KissError>) {
    match expected {
        Ok(()) => {
            if let Err(failed) = result {
                panic!(
                    "expected success, got {:?}\n{}",
                    failed.err,
                    failed.meta.pretty_logs()
                );
            }
        }
        Err(error) => expect_kiss(result, error),
    }
}

impl World {
    fn new() -> Self {
        let mut env = Env::new();
        let makers: Vec<User> = (0..3).map(|_| env.user(100_000 * USDC)).collect();
        let buyers: Vec<User> = (0..4).map(|_| env.user(1_000 * USDC)).collect();
        World {
            env,
            free: vec![0; makers.len()],
            buyer_usdc: vec![1_000 * USDC; buyers.len()],
            flows: vec![[0; 4]; makers.len()],
            makers,
            buyers,
            covers: vec![],
            status: HashMap::new(),
            closed: HashSet::new(),
        }
    }

    fn deadline(c: &Cover) -> i64 {
        c.window_end + i64::from(c.grace_secs)
    }

    fn step(&mut self, rng: &mut Rng) {
        match rng.below(100) {
            0..=14 => self.deposit(rng),
            15..=24 => self.withdraw(rng),
            25..=54 => self.fill(rng),
            55..=79 => self.prove(rng),
            80..=87 => self.settle(rng),
            88..=92 => self.close(rng),
            _ => {
                let secs = if rng.chance(10) {
                    rng.range(3_600, 20_000)
                } else {
                    rng.range(1, 900)
                };
                self.env.warp(secs);
            }
        }
    }

    fn deposit(&mut self, rng: &mut Rng) {
        let m = rng.below(self.makers.len() as u64) as usize;
        let amount = if rng.chance(5) {
            0
        } else {
            rng.below(300 * USDC) + 1
        };
        let result = self.env.deposit(&self.makers[m], amount);
        if amount == 0 {
            expect(&result, Err(KissError::InvalidAmount));
        } else {
            expect(&result, Ok(()));
            self.free[m] += amount;
            self.flows[m][DEPOSIT] += amount;
        }
    }

    fn withdraw(&mut self, rng: &mut Rng) {
        let m = rng.below(self.makers.len() as u64) as usize;
        let amount = match rng.below(10) {
            0 => 0,
            1 => self.free[m] + 1,
            2 => self.free[m],
            _ => rng.below(self.free[m] + 1),
        };
        let result = self.env.withdraw(&self.makers[m], amount);
        if !self.env.exists(&maker_pda(&self.makers[m].key())) {
            // Before the first deposit there is no Maker account to withdraw from.
            expect_anchor(
                &result,
                anchor_lang::error::ErrorCode::AccountNotInitialized,
            );
        } else if amount == 0 {
            expect(&result, Err(KissError::InvalidAmount));
        } else if amount > self.free[m] {
            expect(&result, Err(KissError::InsufficientFree));
        } else {
            expect(&result, Ok(()));
            self.free[m] -= amount;
            self.flows[m][WITHDRAW] += amount;
        }
    }

    fn fill(&mut self, rng: &mut Rng) {
        let m = rng.below(self.makers.len() as u64) as usize;
        let b = rng.below(self.buyers.len() as u64) as usize;
        let now = self.env.now();
        let payout = rng.below(80 * USDC) + USDC;
        let premium = rng.below(payout - 1) + 1;
        let terms = Terms {
            direction: if rng.chance(50) {
                Direction::Down
            } else {
                Direction::Up
            },
            barrier: rng.range(BARRIER - 50_000_000, BARRIER + 50_000_000),
            window_end: now + 3 + rng.range(60, 7_200),
            payout,
            premium,
            valid_until: now + rng.range(0, 10),
            nonce: rng.next(),
        };
        let quote = self
            .env
            .quote(&self.makers[m].key(), &self.buyers[b].key(), &terms);
        let result = self.env.fill(&self.buyers[b], &self.makers[m].kp, &quote);

        let collateral = payout - premium;
        if !self.env.exists(&maker_pda(&self.makers[m].key())) {
            expect_anchor(
                &result,
                anchor_lang::error::ErrorCode::AccountNotInitialized,
            );
            return;
        }
        if self.free[m] < collateral {
            expect(&result, Err(KissError::InsufficientFree));
            return;
        }
        if self.buyer_usdc[b] < premium {
            expect_custom(&result, 1); // SPL Token: insufficient funds
            return;
        }
        expect(&result, Ok(()));
        self.free[m] -= collateral;
        self.flows[m][FILL] += collateral;
        self.buyer_usdc[b] -= premium;
        let address = cover_pda(&self.makers[m].key(), terms.nonce);
        let cover = self.env.cover_state(&address);
        assert_eq!(cover.window_start, now + 3);
        assert_eq!(cover.payout, payout);
        self.status.insert(address, CoverStatus::Armed);
        self.covers.push(Modelled {
            address,
            maker: m,
            buyer: b,
            terms: cover,
        });
    }

    fn pick(&self, rng: &mut Rng) -> Option<usize> {
        if self.covers.is_empty() {
            return None;
        }
        // Favour recent covers, which are more often still armed.
        let n = self.covers.len() as u64;
        let i = if rng.chance(70) {
            n - 1 - rng.below(n.min(8))
        } else {
            rng.below(n)
        };
        Some(i as usize)
    }

    fn prove(&mut self, rng: &mut Rng) {
        let Some(i) = self.pick(rng) else { return };
        let c = &self.covers[i];
        let cover = c.terms.clone();
        let now = self.env.now();
        // Now and then jump into the window, so proofs are often timely.
        if rng.chance(30) && now < cover.window_start {
            self.env
                .set_time(rng.range(cover.window_start, cover.window_end));
        }
        let now = self.env.now();
        let publish_time = rng.range(cover.window_start - 3, cover.window_end + 3);
        let crossed_by = rng.range(-3, 3);
        let price = match cover.direction {
            Direction::Down => cover.barrier - crossed_by,
            Direction::Up => cover.barrier + crossed_by,
        };
        let limit = (u128::from(cover.max_conf_bps) * price.max(0) as u128 / 10_000) as u64;
        let conf = if rng.chance(85) {
            rng.below(limit + 1)
        } else {
            limit + 1 + rng.below(1_000)
        };
        let full = rng.chance(90);
        let level = if full {
            VerificationLevel::Full
        } else {
            VerificationLevel::Partial { num_signatures: 3 }
        };
        let update = self.env.put_price_update(price_update_account(
            price_message(price, conf, publish_time),
            level,
        ));
        let buyer_usdc = self.buyers[c.buyer].usdc;
        let result = self.env.prove(&c.address, &update, &buyer_usdc);
        if self.closed.contains(&c.address) {
            expect_anchor(&result, ErrorCode::AccountNotInitialized);
            return;
        }

        let status = self.status[&c.address];
        let expected = if status != CoverStatus::Armed {
            Err(KissError::NotArmed)
        } else if now > Self::deadline(&cover) {
            Err(KissError::ProofTooLate)
        } else if !full {
            Err(KissError::NotFullyVerified)
        } else if publish_time < cover.window_start || publish_time > cover.window_end {
            Err(KissError::OutsideWindow)
        } else if u128::from(conf) * 10_000 > u128::from(cover.max_conf_bps) * price as u128 {
            Err(KissError::ConfidenceTooWide)
        } else if crossed_by < 0 {
            Err(KissError::NotCrossed)
        } else {
            Ok(())
        };
        expect(&result, expected);
        if expected.is_ok() {
            self.status.insert(c.address, CoverStatus::Tripped);
            self.buyer_usdc[c.buyer] += cover.payout;
            let after = self.env.cover_state(&c.address);
            assert_eq!(
                (after.trip_price, after.trip_conf, after.trip_publish_time),
                (price, conf, publish_time)
            );
        }
    }

    fn settle(&mut self, rng: &mut Rng) {
        let Some(i) = self.pick(rng) else { return };
        let c = &self.covers[i];
        let cover = c.terms.clone();
        if rng.chance(30) {
            let deadline = Self::deadline(&cover);
            let now = self.env.now();
            if now <= deadline {
                self.env.set_time(deadline + rng.range(0, 2));
            }
        }
        if self.closed.contains(&c.address) {
            let ix = self.env.settle_ix(&c.address, &cover.maker);
            let payer = self.env.admin.insecure_clone();
            expect_anchor(
                &self.env.send(&[ix], &payer, &[]),
                ErrorCode::AccountNotInitialized,
            );
            return;
        }
        let result = self.env.settle(&c.address);
        let expected = if self.status[&c.address] != CoverStatus::Armed {
            Err(KissError::NotArmed)
        } else if self.env.now() <= Self::deadline(&cover) {
            Err(KissError::GraceNotElapsed)
        } else {
            Ok(())
        };
        expect(&result, expected);
        if expected.is_ok() {
            self.status.insert(c.address, CoverStatus::Expired);
            self.free[c.maker] += cover.payout;
            self.flows[c.maker][SETTLE] += cover.payout;
        }
    }

    /// The buyer (or now and then someone else) closes a cover to take its rent back.
    fn close(&mut self, rng: &mut Rng) {
        let Some(i) = self.pick(rng) else { return };
        let c = &self.covers[i];
        let (address, owner, cover) = (c.address, c.buyer, c.terms.clone());
        if rng.chance(30) {
            let deadline = Self::deadline(&cover);
            if self.env.now() <= deadline {
                self.env.set_time(deadline + rng.range(0, 2));
            }
        }
        let signer = if rng.chance(90) {
            owner
        } else {
            rng.below(self.buyers.len() as u64) as usize
        };
        let rent = self.env.lamports(&address);
        let before = self.env.lamports(&self.buyers[owner].key());
        let kp = self.buyers[signer].kp.insecure_clone();
        let result = self.env.close(&address, &kp);
        if self.closed.contains(&address) {
            expect_anchor(&result, ErrorCode::AccountNotInitialized);
            return;
        }
        // Anchor checks has_one before the handler runs.
        let expected = if signer != owner {
            Err(KissError::Unauthorized)
        } else if self.status[&address] == CoverStatus::Armed {
            Err(KissError::CoverArmed)
        } else if self.env.now() <= Self::deadline(&cover) {
            Err(KissError::GraceNotElapsed)
        } else {
            Ok(())
        };
        expect(&result, expected);
        if expected.is_ok() {
            self.closed.insert(address);
            assert_eq!(self.env.lamports(&self.buyers[owner].key()), before + rent);
            assert!(!self.env.exists(&address));
        }
    }

    fn check(&mut self, rng: &mut Rng) {
        let env = &self.env;
        // I1 solvency, exactly: vault == Σ free + Σ armed payouts.
        let mut chain_free = 0u64;
        for (m, maker) in self.makers.iter().enumerate() {
            let pda = maker_pda(&maker.key());
            let free = if env.exists(&pda) {
                env.maker_free(&maker.key())
            } else {
                0
            };
            // I4: free moves only by deposit, withdraw, fill and settle.
            let [dep, wd, fill, settle] = self.flows[m];
            assert_eq!(free, dep + settle - wd - fill, "I4 maker {m}");
            assert_eq!(free, self.free[m], "maker {m} free");
            chain_free += free;
        }
        let mut armed = 0u64;
        for c in &self.covers {
            if self.closed.contains(&c.address) {
                // Closed only when settled; nothing of it is left on chain.
                assert_ne!(
                    self.status[&c.address],
                    CoverStatus::Armed,
                    "closed armed {}",
                    c.address
                );
                assert!(!env.exists(&c.address), "closed {}", c.address);
                continue;
            }
            let on_chain = env.cover_state(&c.address);
            // I2: one transition, and only the ones the model made.
            assert_eq!(on_chain.status, self.status[&c.address], "I2 {}", c.address);
            if on_chain.status == CoverStatus::Armed {
                armed += on_chain.payout;
                assert_eq!(
                    (
                        on_chain.trip_price,
                        on_chain.trip_conf,
                        on_chain.trip_publish_time
                    ),
                    (0, 0, 0)
                );
            }
            // I5: terms are written once, at fill.
            let mut terms = on_chain.clone();
            terms.status = c.terms.status;
            terms.trip_price = 0;
            terms.trip_conf = 0;
            terms.trip_publish_time = 0;
            assert_eq!(
                format!("{terms:?}"),
                format!("{:?}", c.terms),
                "I5 {}",
                c.address
            );
        }
        assert_eq!(env.vault_balance(), chain_free + armed, "I1");
        // I3: a buyer holds exactly its start, minus premiums, plus payouts of its tripped covers.
        for (b, buyer) in self.buyers.iter().enumerate() {
            let premiums: u64 = self
                .covers
                .iter()
                .filter(|c| c.buyer == b)
                .map(|c| c.terms.premium)
                .sum();
            let payouts: u64 = self
                .covers
                .iter()
                .filter(|c| c.buyer == b && self.status[&c.address] == CoverStatus::Tripped)
                .map(|c| c.terms.payout)
                .sum();
            assert_eq!(
                env.balance(&buyer.usdc),
                1_000 * USDC + payouts - premiums,
                "I3 buyer {b}"
            );
            assert_eq!(env.balance(&buyer.usdc), self.buyer_usdc[b]);
        }
        // I6: for an armed cover, a proof and a settlement are never both possible now.
        let armed_covers: Vec<usize> = (0..self.covers.len())
            .filter(|&i| self.status[&self.covers[i].address] == CoverStatus::Armed)
            .collect();
        if !armed_covers.is_empty() {
            let i = armed_covers[rng.below(armed_covers.len() as u64) as usize];
            let c = &self.covers[i];
            let (address, buyer, cover) = (c.address, c.buyer, c.terms.clone());
            let price = cover.barrier;
            let update = price_update_account(
                price_message(price, 0, cover.window_end),
                VerificationLevel::Full,
            );
            // Simulations change no state; the probe update is not a kiss account.
            let update = self.env.put_price_update(update);
            let payer = self.env.admin.insecure_clone();
            let can_prove = self.env.simulate(
                &[self
                    .env
                    .prove_ix(&address, &update, &self.buyers[buyer].usdc)],
                &payer,
            );
            let can_settle = self
                .env
                .simulate(&[self.env.settle_ix(&address, &cover.maker)], &payer);
            assert!(!(can_prove && can_settle), "I6 {address}");
            assert!(can_prove || can_settle, "I6 neither {address}");
        }
    }
}

fn var(name: &str, default: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

#[test]
fn invariants_hold_over_random_sequences() {
    let seeds = var("KISS_INVARIANT_SEEDS", 64);
    let steps = var("KISS_INVARIANT_STEPS", 200);
    let mut outcomes = [0u64; 3];
    for seed in 0..seeds {
        let mut rng = Rng(seed);
        let mut world = World::new();
        for step in 0..steps {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                world.step(&mut rng);
                world.check(&mut rng);
            }));
            if let Err(panic) = result {
                eprintln!("invariant failure at seed {seed}, step {step}");
                std::panic::resume_unwind(panic);
            }
        }
        for status in world.status.values() {
            outcomes[*status as usize] += 1;
        }
    }
    eprintln!(
        "invariants: {seeds} seeds x {steps} steps = {} steps; covers armed {}, tripped {}, expired {}",
        seeds * steps,
        outcomes[0],
        outcomes[1],
        outcomes[2]
    );
    assert!(seeds * steps >= 10_000 || std::env::var("KISS_INVARIANT_STEPS").is_ok());
    // The sequences must reach every terminal state, or they prove little.
    assert!(outcomes[1] > 0 && outcomes[2] > 0);
}
