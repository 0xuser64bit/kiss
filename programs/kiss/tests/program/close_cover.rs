//! PROTOCOL.md §4.8 `close_cover`: the buyer takes a settled cover's rent back (ADR 0017).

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

fn deadline(env: &Env, cover: &anchor_lang::prelude::Pubkey) -> i64 {
    let c = env.cover_state(cover);
    c.window_end + i64::from(c.grace_secs)
}

#[test]
fn a_tripped_cover_closes_after_the_deadline_and_the_buyer_gets_the_rent() {
    let (mut env, _, buyer, cover) = armed();
    let c = env.cover_state(&cover);
    env.set_time(c.window_start);
    let update = env.update(BARRIER, 1_000, c.window_start);
    ok(env.prove(&cover, &update, &buyer.usdc));

    let end = deadline(&env, &cover);
    env.set_time(end);
    expect_kiss(&env.close(&cover, &buyer.kp), KissError::GraceNotElapsed);
    env.set_time(end + 1);
    let rent = env.lamports(&cover);
    let before = env.lamports(&buyer.key());
    let vault = env.vault_balance();
    let meta = ok(env.close(&cover, &buyer.kp));

    assert!(rent > 0);
    assert_eq!(env.lamports(&buyer.key()), before + rent);
    assert!(!env.exists(&cover));
    // No token moves: the payout already left with the proof.
    assert_eq!(env.vault_balance(), vault);
    assert!(meta
        .logs
        .iter()
        .any(|l| l.contains(&format!("closed cover={cover}"))));
}

#[test]
fn an_expired_cover_closes_too() {
    let (mut env, maker, buyer, cover) = armed();
    let end = deadline(&env, &cover);
    env.set_time(end + 1);
    ok(env.settle(&cover));
    let free = env.maker_free(&maker.key());
    let rent = env.lamports(&cover);
    let before = env.lamports(&buyer.key());
    ok(env.close(&cover, &buyer.kp));
    assert_eq!(env.lamports(&buyer.key()), before + rent);
    assert!(!env.exists(&cover));
    assert_eq!(env.maker_free(&maker.key()), free);
    assert_eq!(env.vault_balance(), free);
}

#[test]
fn an_armed_cover_never_closes_even_past_its_deadline() {
    let (mut env, _, buyer, cover) = armed();
    expect_kiss(&env.close(&cover, &buyer.kp), KissError::CoverArmed);
    let end = deadline(&env, &cover);
    env.set_time(end + 86_400);
    expect_kiss(&env.close(&cover, &buyer.kp), KissError::CoverArmed);
    expect_state(&env, &cover, CoverStatus::Armed);
}

#[test]
fn only_the_buyer_can_close() {
    let (mut env, maker, _, cover) = armed();
    env.set_time(deadline(&env, &cover) + 1);
    ok(env.settle(&cover));
    let stranger = env.user(0);
    expect_kiss(&env.close(&cover, &stranger.kp), KissError::Unauthorized);
    expect_kiss(&env.close(&cover, &maker.kp), KissError::Unauthorized);
    assert!(env.exists(&cover));
}

#[test]
fn the_same_signed_quote_cannot_arm_the_cover_again_after_a_close() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let terms = env.terms();
    let mut quote = env.quote(&maker.key(), &buyer.key(), &terms);
    // A quote valid far beyond its window: the window alone must stop a refill.
    quote.valid_until = quote.window_end + 30 * 86_400;
    ok(env.fill(&buyer, &maker.kp, &quote));
    let cover = cover_pda(&maker.key(), quote.nonce);
    env.set_time(deadline(&env, &cover) + 1);
    ok(env.settle(&cover));
    ok(env.close(&cover, &buyer.kp));

    expect_kiss(
        &env.fill(&buyer, &maker.kp, &quote),
        KissError::WindowTooShort,
    );
    assert!(!env.exists(&cover));
}

#[test]
fn a_second_close_fails() {
    let (mut env, _, buyer, cover) = armed();
    env.set_time(deadline(&env, &cover) + 1);
    ok(env.settle(&cover));
    ok(env.close(&cover, &buyer.kp));
    expect_anchor(
        &env.close(&cover, &buyer.kp),
        ErrorCode::AccountNotInitialized,
    );
}

#[test]
fn many_covers_close_in_one_transaction() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let covers: Vec<_> = (0..5)
        .map(|_| {
            let terms = env.terms();
            env.arm(&buyer, &maker.kp, &terms)
        })
        .collect();
    env.set_time(deadline(&env, &covers[0]) + 1);
    for cover in &covers {
        ok(env.settle(cover));
    }
    let rent: u64 = covers.iter().map(|c| env.lamports(c)).sum();
    let before = env.lamports(&buyer.key());
    let ixs: Vec<_> = covers
        .iter()
        .map(|c| env.close_ix(c, &buyer.key()))
        .collect();
    let payer = env.admin.insecure_clone();
    ok(env.send(&ixs, &payer, &[&buyer.kp]));
    assert_eq!(env.lamports(&buyer.key()), before + rent);
    assert!(covers.iter().all(|c| !env.exists(c)));
}
