//! PROTOCOL.md §4.7 `settle_expired`, and the time partition with `prove_touch` (I6).

use anchor_lang::error::ErrorCode;
use kiss::{errors::KissError, state::CoverStatus};

use crate::harness::*;

fn armed() -> (Env, User, User, anchor_lang::prelude::Pubkey) {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let cover = env.arm(&buyer, &maker.kp, &env.terms());
    (env, maker, buyer, cover)
}

#[test]
fn grace_edge_exactly_at_the_deadline_fails_and_one_second_later_passes() {
    let (mut env, maker, buyer, cover) = armed();
    let c = env.cover_state(&cover);
    let deadline = c.window_end + i64::from(c.grace_secs);
    let free = env.maker_free(&maker.key());

    env.set_time(deadline);
    expect_kiss(&env.settle(&cover), KissError::GraceNotElapsed);
    env.set_time(deadline + 1);
    let meta = ok(env.settle(&cover));

    expect_state(&env, &cover, CoverStatus::Expired);
    assert_eq!(env.maker_free(&maker.key()), free + c.payout);
    // Settlement moves no tokens: the escrow stays in the vault as the maker's free balance.
    assert_eq!(env.vault_balance(), env.maker_free(&maker.key()));
    assert_eq!(env.balance(&buyer.usdc), 100 * USDC - c.premium);
    assert!(meta
        .logs
        .iter()
        .any(|l| l.contains(&format!("expired cover={cover}"))));
}

#[test]
fn settling_before_the_window_ends_fails() {
    let (mut env, _, _, cover) = armed();
    expect_kiss(&env.settle(&cover), KissError::GraceNotElapsed);
    let end = env.cover_state(&cover).window_end;
    env.set_time(end);
    expect_kiss(&env.settle(&cover), KissError::GraceNotElapsed);
}

#[test]
fn the_wrong_maker_account_is_rejected_by_seeds() {
    let (mut env, maker, _, cover) = armed();
    let other = env.maker(500 * USDC);
    let c = env.cover_state(&cover);
    env.set_time(c.window_end + i64::from(c.grace_secs) + 1);
    let ix = env.settle_ix(&cover, &other.key());
    let settler = env.admin.insecure_clone();
    expect_anchor(&env.send(&[ix], &settler, &[]), ErrorCode::ConstraintSeeds);
    assert_eq!(env.maker_free(&other.key()), 500 * USDC);
    let _ = maker;
}

#[test]
fn settling_twice_or_after_a_trip_is_not_armed() {
    let (mut env, maker, _, cover) = armed();
    let c = env.cover_state(&cover);
    env.set_time(c.window_end + i64::from(c.grace_secs) + 1);
    ok(env.settle(&cover));
    let free = env.maker_free(&maker.key());
    expect_kiss(&env.settle(&cover), KissError::NotArmed);
    assert_eq!(env.maker_free(&maker.key()), free);

    let (mut env, _, buyer, cover) = armed();
    let c = env.cover_state(&cover);
    env.set_time(c.window_start);
    let update = env.update(BARRIER, 1_000, c.window_start);
    ok(env.prove(&cover, &update, &buyer.usdc));
    env.set_time(c.window_end + i64::from(c.grace_secs) + 1);
    expect_kiss(&env.settle(&cover), KissError::NotArmed);
}

#[test]
fn prove_and_settle_are_never_both_possible() {
    // I6 at the boundary: at the deadline only a proof works; one second later only settlement.
    let (mut env, _, buyer, cover) = armed();
    let c = env.cover_state(&cover);
    let deadline = c.window_end + i64::from(c.grace_secs);
    let update = env.update(BARRIER, 1_000, c.window_end);
    let payer = env.admin.insecure_clone();
    for t in [
        c.window_start,
        c.window_end,
        deadline - 1,
        deadline,
        deadline + 1,
        deadline + 86_400,
    ] {
        env.set_time(t);
        let can_prove = env.simulate(&[env.prove_ix(&cover, &update, &buyer.usdc)], &payer);
        let can_settle = env.simulate(&[env.settle_ix(&cover, &c.maker)], &payer);
        assert_eq!(can_prove, t <= deadline, "prove at {t}");
        assert_eq!(can_settle, t > deadline, "settle at {t}");
    }
}
