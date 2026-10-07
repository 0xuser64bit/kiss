//! Account aliasing: the same account passed in two roles must fail safe.
//! An attacker can name any account for any parameter; mismatched authorities,
//! mints and PDA seeds must reject before money moves.

use anchor_lang::error::ErrorCode;

use crate::harness::*;

#[test]
fn fill_rejects_the_vault_as_the_buyers_token_account() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let terms = env.terms();
    let quote = env.quote(&maker.key(), &buyer.key(), &terms);
    let vault = env.vault;
    let ixs = [
        ed25519_ix(&maker.kp, &encode(&quote)),
        env.fill_ix(&buyer.key(), &vault, &maker.key(), terms.nonce),
    ];
    let buyer_kp = buyer.kp.insecure_clone();
    // Both token accounts are mut: Anchor rejects the alias before the token-owner check.
    expect_anchor(
        &env.send(&ixs, &buyer_kp, &[]),
        ErrorCode::ConstraintDuplicateMutableAccount,
    );
    assert_eq!(env.maker_free(&maker.key()), 500 * USDC);
}

#[test]
fn prove_rejects_the_vault_as_the_buyers_token_account() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let cover = env.arm(&buyer, &maker.kp, &env.terms());
    let c = env.cover_state(&cover);
    env.set_time(c.window_start);
    let update = env.update(BARRIER, 1_000, c.window_start);
    let vault = env.vault;
    let ix = env.prove_ix(&cover, &update, &vault);
    let payer = env.admin.insecure_clone();
    expect_anchor(
        &env.send(&[ix], &payer, &[]),
        ErrorCode::ConstraintDuplicateMutableAccount,
    );
    expect_state(&env, &cover, kiss::state::CoverStatus::Armed);
}

#[test]
fn withdraw_rejects_the_vault_as_the_destination() {
    let mut env = Env::new();
    let maker = env.maker(50 * USDC);
    let vault = env.vault;
    let ix = env.withdraw_ix(&maker.key(), &maker.key(), &vault, USDC);
    let result = env.send(&[ix], &maker.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintDuplicateMutableAccount);
    assert_eq!(env.maker_free(&maker.key()), 50 * USDC);
}

#[test]
fn deposit_rejects_the_vault_as_the_source() {
    let mut env = Env::new();
    let maker = env.user(10 * USDC);
    let vault = env.vault;
    let ix = env.deposit_ix(&maker.key(), &vault, USDC);
    let result = env.send(&[ix], &maker.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintDuplicateMutableAccount);
}

#[test]
fn fill_rejects_the_maker_pda_as_the_cover_account() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let terms = env.terms();
    let quote = env.quote(&maker.key(), &buyer.key(), &terms);
    let mut fill = env.fill_ix(&buyer.key(), &buyer.usdc, &maker.key(), terms.nonce);
    fill.accounts[3].pubkey = maker_pda(&maker.key());
    let ixs = [ed25519_ix(&maker.kp, &encode(&quote)), fill];
    let buyer_kp = buyer.kp.insecure_clone();
    expect_anchor(&env.send(&ixs, &buyer_kp, &[]), ErrorCode::ConstraintSeeds);
}

#[test]
fn settle_rejects_the_cover_as_the_maker_account() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let cover = env.arm(&buyer, &maker.kp, &env.terms());
    let c = env.cover_state(&cover);
    env.set_time(c.window_end + i64::from(c.grace_secs) + 1);
    let ix = env.settle_ix(&cover, &c.maker);
    let mut forged = ix;
    forged.accounts[1].pubkey = cover;
    let payer = env.admin.insecure_clone();
    // A Cover account cannot deserialize as a Maker: the type check fires first.
    expect_anchor(
        &env.send(&[forged], &payer, &[]),
        ErrorCode::AccountDiscriminatorMismatch,
    );
    expect_state(&env, &cover, kiss::state::CoverStatus::Armed);
}
