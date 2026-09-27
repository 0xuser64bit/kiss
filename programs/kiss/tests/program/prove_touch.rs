//! PROTOCOL.md §4.6 `prove_touch`: happy paths, window and grace edges, and every rejection.

use anchor_lang::{error::ErrorCode, prelude::Pubkey};
use kiss::{
    errors::KissError,
    state::{CoverStatus, Direction},
};
use pyth_solana_receiver_sdk::price_update::VerificationLevel;

use crate::harness::*;

struct Armed {
    env: Env,
    maker: User,
    buyer: User,
    cover: Pubkey,
}

fn armed(direction: Direction) -> Armed {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let mut terms = env.terms();
    terms.direction = direction;
    let cover = env.arm(&buyer, &maker.kp, &terms);
    Armed {
        env,
        maker,
        buyer,
        cover,
    }
}

impl Armed {
    fn window(&self) -> (i64, i64, i64) {
        let c = self.env.cover_state(&self.cover);
        (
            c.window_start,
            c.window_end,
            c.window_end + i64::from(c.grace_secs),
        )
    }

    /// Proves with a fresh Full update of `price` published at `publish_time`.
    fn prove_at(&mut self, price: i64, publish_time: i64) -> TxResult {
        let update = self.env.update(price, 1_000, publish_time);
        let (cover, usdc) = (self.cover, self.buyer.usdc);
        self.env.prove(&cover, &update, &usdc)
    }

    fn assert_paid(&self, price: i64, publish_time: i64) {
        let cover = self.env.cover_state(&self.cover);
        assert_eq!(cover.status, CoverStatus::Tripped);
        assert_eq!(cover.trip_price, price);
        assert_eq!(cover.trip_conf, 1_000);
        assert_eq!(cover.trip_publish_time, publish_time);
        assert_eq!(
            self.env.balance(&self.buyer.usdc),
            100 * USDC - cover.premium + cover.payout
        );
        assert_eq!(
            self.env.vault_balance(),
            self.env.maker_free(&self.maker.key())
        );
    }

    fn assert_armed(&self) {
        expect_state(&self.env, &self.cover, CoverStatus::Armed);
        let cover = self.env.cover_state(&self.cover);
        assert_eq!(
            self.env.balance(&self.buyer.usdc),
            100 * USDC - cover.premium
        );
    }
}

#[test]
fn a_down_cover_trips_and_pays_the_buyer() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start + 5);
    let meta = ok(a.prove_at(BARRIER - 1, start + 4));
    a.assert_paid(BARRIER - 1, start + 4);
    assert!(meta.logs.iter().any(|l| l.contains(&format!(
        "tripped cover={} price={} conf=1000 expo=-8 publish_time={}",
        a.cover,
        BARRIER - 1,
        start + 4
    ))));
}

#[test]
fn an_up_cover_trips_and_pays_the_buyer() {
    let mut a = armed(Direction::Up);
    let (start, _, _) = a.window();
    a.env.set_time(start + 5);
    ok(a.prove_at(BARRIER + 1, start + 4));
    a.assert_paid(BARRIER + 1, start + 4);
}

#[test]
fn a_price_exactly_at_the_barrier_trips() {
    for direction in [Direction::Down, Direction::Up] {
        let mut a = armed(direction);
        let (start, _, _) = a.window();
        a.env.set_time(start);
        ok(a.prove_at(BARRIER, start));
        a.assert_paid(BARRIER, start);
    }
}

#[test]
fn publish_time_at_either_end_of_the_window_trips() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    ok(a.prove_at(BARRIER, start));
    a.assert_paid(BARRIER, start);

    let mut a = armed(Direction::Down);
    let (_, end, _) = a.window();
    a.env.set_time(end);
    ok(a.prove_at(BARRIER, end));
    a.assert_paid(BARRIER, end);
}

#[test]
fn a_proof_at_exactly_the_end_of_grace_passes() {
    let mut a = armed(Direction::Down);
    let (_, end, deadline) = a.window();
    a.env.set_time(deadline);
    ok(a.prove_at(BARRIER, end));
    a.assert_paid(BARRIER, end);
}

#[test]
fn one_update_proves_three_covers_in_one_transaction() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyers: Vec<User> = (0..3).map(|_| env.user(100 * USDC)).collect();
    let covers: Vec<Pubkey> = buyers
        .iter()
        .map(|b| env.arm(b, &maker.kp, &env.terms()))
        .collect();
    let start = env.cover_state(&covers[0]).window_start;
    env.set_time(start + 1);
    let update = env.update(BARRIER - 100, 1_000, start + 1);
    let ixs: Vec<_> = covers
        .iter()
        .zip(&buyers)
        .map(|(c, b)| env.prove_ix(c, &update, &b.usdc))
        .collect();
    let prover = env.admin.insecure_clone();
    let meta = ok(env.send(&ixs, &prover, &[]));
    for (cover, buyer) in covers.iter().zip(&buyers) {
        expect_state(&env, cover, CoverStatus::Tripped);
        let c = env.cover_state(cover);
        assert_eq!(env.balance(&buyer.usdc), 100 * USDC - c.premium + c.payout);
    }
    assert_eq!(env.vault_balance(), env.maker_free(&maker.key()));
    eprintln!("prove_touch x3: {} CU", meta.compute_units_consumed);
}

#[test]
fn publish_time_one_second_outside_the_window() {
    let mut a = armed(Direction::Down);
    let (start, end, _) = a.window();
    a.env.set_time(end);
    expect_kiss(&a.prove_at(BARRIER, start - 1), KissError::OutsideWindow);
    expect_kiss(&a.prove_at(BARRIER, end + 1), KissError::OutsideWindow);
    a.assert_armed();
}

#[test]
fn nothing_published_before_the_fill_can_trip() {
    // S6: a crossing the buyer saw before buying never counts.
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    let fill_time = start - 3;
    expect_kiss(
        &a.prove_at(BARRIER - 1, fill_time),
        KissError::OutsideWindow,
    );
    expect_kiss(
        &a.prove_at(BARRIER - 1, fill_time - 60),
        KissError::OutsideWindow,
    );
    a.assert_armed();
}

#[test]
fn a_proof_one_second_after_grace_is_too_late() {
    let mut a = armed(Direction::Down);
    let (_, end, deadline) = a.window();
    a.env.set_time(deadline + 1);
    expect_kiss(&a.prove_at(BARRIER, end), KissError::ProofTooLate);
    a.assert_armed();
}

#[test]
fn a_partially_verified_update_is_rejected() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let update = a.env.put_price_update(price_update_account(
        price_message(BARRIER, 1_000, start),
        VerificationLevel::Partial { num_signatures: 3 },
    ));
    let (cover, usdc) = (a.cover, a.buyer.usdc);
    expect_kiss(
        &a.env.prove(&cover, &update, &usdc),
        KissError::NotFullyVerified,
    );
    a.assert_armed();
}

#[test]
fn wrong_feed_and_wrong_exponent() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let (cover, usdc) = (a.cover, a.buyer.usdc);

    let mut btc = price_message(BARRIER, 1_000, start);
    btc.feed_id = BTC_USD;
    let update = a
        .env
        .put_price_update(price_update_account(btc, VerificationLevel::Full));
    expect_kiss(
        &a.env.prove(&cover, &update, &usdc),
        KissError::FeedMismatch,
    );

    // The same price at another exponent: 1832 × 10^-1 is still $183.20, and still refused.
    let mut rescaled = price_message(1_832, 0, start);
    rescaled.exponent = -1;
    let update = a
        .env
        .put_price_update(price_update_account(rescaled, VerificationLevel::Full));
    expect_kiss(
        &a.env.prove(&cover, &update, &usdc),
        KissError::ExponentMismatch,
    );
    a.assert_armed();
}

#[test]
fn confidence_at_the_limit_passes_and_one_unit_more_fails() {
    // conf × 10,000 ≤ max_conf_bps (50) × price.
    let limit = 50 * BARRIER as u64 / 10_000;
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let (cover, usdc) = (a.cover, a.buyer.usdc);
    let wide = a.env.update(BARRIER, limit + 1, start);
    expect_kiss(
        &a.env.prove(&cover, &wide, &usdc),
        KissError::ConfidenceTooWide,
    );
    let at_limit = a.env.update(BARRIER, limit, start);
    ok(a.env.prove(&cover, &at_limit, &usdc));
    expect_state(&a.env, &cover, CoverStatus::Tripped);
}

#[test]
fn extreme_confidence_values_do_not_overflow() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let (cover, usdc) = (a.cover, a.buyer.usdc);
    let update = a.env.update(BARRIER, u64::MAX, start);
    expect_kiss(
        &a.env.prove(&cover, &update, &usdc),
        KissError::ConfidenceTooWide,
    );
    a.assert_armed();
}

#[test]
fn price_zero_and_negative_are_invalid() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    expect_kiss(&a.prove_at(0, start), KissError::InvalidPrice);
    expect_kiss(&a.prove_at(-1, start), KissError::InvalidPrice);
    expect_kiss(&a.prove_at(i64::MIN, start), KissError::InvalidPrice);
    a.assert_armed();
}

#[test]
fn a_price_one_unit_on_the_wrong_side_has_not_crossed() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    expect_kiss(&a.prove_at(BARRIER + 1, start), KissError::NotCrossed);
    a.assert_armed();

    let mut a = armed(Direction::Up);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    expect_kiss(&a.prove_at(BARRIER - 1, start), KissError::NotCrossed);
    a.assert_armed();
}

#[test]
fn a_second_proof_and_a_proof_after_settlement_are_not_armed() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    ok(a.prove_at(BARRIER, start));
    let paid = a.env.balance(&a.buyer.usdc);
    expect_kiss(&a.prove_at(BARRIER - 5, start + 1), KissError::NotArmed);
    assert_eq!(a.env.balance(&a.buyer.usdc), paid);

    let mut a = armed(Direction::Down);
    let (_, end, deadline) = a.window();
    a.env.set_time(deadline + 1);
    let cover = a.cover;
    ok(a.env.settle(&cover));
    expect_kiss(&a.prove_at(BARRIER, end), KissError::NotArmed);
}

#[test]
fn a_buyer_usdc_account_owned_by_someone_else_is_rejected() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let thief = a.env.user(0);
    let update = a.env.update(BARRIER, 1_000, start);
    let cover = a.cover;
    let result = a.env.prove(&cover, &update, &thief.usdc);
    expect_anchor(&result, ErrorCode::ConstraintTokenOwner);
    a.assert_armed();
    assert_eq!(a.env.balance(&thief.usdc), 0);
}

#[test]
fn any_usdc_account_the_buyer_owns_receives_the_payout() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let buyer = a.buyer.key();
    let second = a.env.token_account(buyer, 0);
    let update = a.env.update(BARRIER, 1_000, start);
    let cover = a.cover;
    ok(a.env.prove(&cover, &update, &second));
    assert_eq!(a.env.balance(&second), 100 * USDC);
}

#[test]
fn a_price_update_owned_by_another_program_is_rejected() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let (cover, usdc) = (a.cover, a.buyer.usdc);
    // The legacy receiver (the other ADR 0008 flavour), then an arbitrary program.
    let legacy: Pubkey = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"
        .parse()
        .unwrap();
    for owner in [legacy, Pubkey::new_unique()] {
        let update = a.env.put_price_update(price_update_account_owned(
            price_message(BARRIER, 1_000, start),
            VerificationLevel::Full,
            owner,
        ));
        expect_anchor(
            &a.env.prove(&cover, &update, &usdc),
            ErrorCode::AccountOwnedByWrongProgram,
        );
    }
    a.assert_armed();
}

#[test]
fn a_receiver_owned_account_of_another_type_is_rejected() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let (cover, usdc) = (a.cover, a.buyer.usdc);
    let mut account = price_update_account(
        price_message(BARRIER, 1_000, start),
        VerificationLevel::Full,
    );
    account.data[..8].copy_from_slice(&[0; 8]);
    let update = a.env.put_price_update(account);
    expect_anchor(
        &a.env.prove(&cover, &update, &usdc),
        ErrorCode::AccountDiscriminatorMismatch,
    );
}

#[test]
fn the_pyth_receiver_is_the_pro_compatible_flavour() {
    // ADR 0008: the program's owner check and every client use this receiver.
    assert_eq!(
        pyth_solana_receiver_sdk::ID.to_string(),
        "rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp"
    );
}

#[test]
fn a_fake_vault_is_rejected() {
    let mut a = armed(Direction::Down);
    let (start, _, _) = a.window();
    a.env.set_time(start);
    let config = a.env.config;
    let fake_vault = a.env.token_account(config, 1_000 * USDC);
    let update = a.env.update(BARRIER, 1_000, start);
    let mut ix = a.env.prove_ix(&a.cover, &update, &a.buyer.usdc);
    ix.accounts[3].pubkey = fake_vault;
    let prover = a.env.admin.insecure_clone();
    expect_anchor(
        &a.env.send(&[ix], &prover, &[]),
        ErrorCode::ConstraintAddress,
    );
}
