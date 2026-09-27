//! PROTOCOL.md §4.3 `maker_deposit` and §4.4 `maker_withdraw`.

use anchor_lang::{error::ErrorCode, prelude::Pubkey};
use kiss::{errors::KissError, UpdateConfigArgs};

use crate::harness::*;

fn pause(env: &mut Env) {
    ok(env.update_config(UpdateConfigArgs {
        paused: Some(true),
        ..Default::default()
    }));
}

#[test]
fn a_deposit_creates_the_maker_account() {
    let mut env = Env::new();
    let maker = env.user(250 * USDC);
    assert!(!env.exists(&maker_pda(&maker.key())));
    ok(env.deposit(&maker, 250 * USDC));
    let state = env.maker_state(&maker.key());
    assert_eq!(state.authority, maker.key());
    assert_eq!(state.free, 250 * USDC);
    assert_eq!(
        state.bump,
        Pubkey::find_program_address(&[b"maker", maker.key().as_ref()], &kiss::ID).1
    );
    assert_eq!(env.balance(&maker.usdc), 0);
    assert_eq!(env.vault_balance(), 250 * USDC);
    assert_eq!(
        env.svm
            .get_account(&maker_pda(&maker.key()))
            .unwrap()
            .data
            .len(),
        49
    );
}

#[test]
fn a_second_deposit_adds_to_free() {
    let mut env = Env::new();
    let maker = env.user(300 * USDC);
    ok(env.deposit(&maker, 100 * USDC));
    ok(env.deposit(&maker, 1));
    assert_eq!(env.maker_free(&maker.key()), 100 * USDC + 1);
    assert_eq!(env.vault_balance(), 100 * USDC + 1);
}

#[test]
fn a_zero_deposit_is_rejected() {
    let mut env = Env::new();
    let maker = env.user(USDC);
    expect_kiss(&env.deposit(&maker, 0), KissError::InvalidAmount);
}

#[test]
fn a_token_account_of_the_wrong_mint_is_rejected() {
    let mut env = Env::new();
    let maker = env.user(0);
    let other_mint = Pubkey::new_unique();
    env.write_mint(other_mint);
    let wrong = env.token_account_of(other_mint, maker.key(), 100 * USDC);
    let ix = env.deposit_ix(&maker.key(), &wrong, USDC);
    let result = env.send(&[ix], &maker.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintTokenMint);
}

#[test]
fn a_deposit_from_someone_elses_token_account_is_rejected() {
    let mut env = Env::new();
    let victim = env.user(100 * USDC);
    let thief = env.user(0);
    let ix = env.deposit_ix(&thief.key(), &victim.usdc, USDC);
    let result = env.send(&[ix], &thief.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintTokenOwner);
}

#[test]
fn deposits_work_while_paused() {
    let mut env = Env::new();
    pause(&mut env);
    let maker = env.user(10 * USDC);
    ok(env.deposit(&maker, 10 * USDC));
    assert_eq!(env.maker_free(&maker.key()), 10 * USDC);
}

#[test]
fn withdrawing_exactly_free_passes_and_one_more_unit_fails() {
    let mut env = Env::new();
    let maker = env.maker(50 * USDC);
    expect_kiss(
        &env.withdraw(&maker, 50 * USDC + 1),
        KissError::InsufficientFree,
    );
    let before = env.balance(&maker.usdc);
    ok(env.withdraw(&maker, 50 * USDC));
    assert_eq!(env.maker_free(&maker.key()), 0);
    assert_eq!(env.balance(&maker.usdc), before + 50 * USDC);
    assert_eq!(env.vault_balance(), 0);
    expect_kiss(&env.withdraw(&maker, 1), KissError::InsufficientFree);
}

#[test]
fn a_zero_withdrawal_is_rejected() {
    let mut env = Env::new();
    let maker = env.maker(5 * USDC);
    expect_kiss(&env.withdraw(&maker, 0), KissError::InvalidAmount);
}

#[test]
fn another_signer_cannot_withdraw_a_makers_balance() {
    let mut env = Env::new();
    let maker = env.maker(50 * USDC);
    let thief = env.user(0);
    // The thief signs, names the victim's Maker account and receives into its own account.
    let ix = env.withdraw_ix(&thief.key(), &maker.key(), &thief.usdc, USDC);
    let result = env.send(&[ix], &thief.kp, &[]);
    expect_kiss(&result, KissError::Unauthorized);
    assert_eq!(env.maker_free(&maker.key()), 50 * USDC);
    assert_eq!(env.vault_balance(), 50 * USDC);
}

#[test]
fn withdrawals_go_only_to_the_authoritys_own_token_account() {
    let mut env = Env::new();
    let maker = env.maker(50 * USDC);
    let stranger = env.user(0);
    let ix = env.withdraw_ix(&maker.key(), &maker.key(), &stranger.usdc, USDC);
    let result = env.send(&[ix], &maker.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintTokenOwner);
}

#[test]
fn withdrawals_work_while_paused() {
    let mut env = Env::new();
    let maker = env.maker(50 * USDC);
    pause(&mut env);
    ok(env.withdraw(&maker, 50 * USDC));
    assert_eq!(env.maker_free(&maker.key()), 0);
}

#[test]
fn free_never_backs_covers() {
    let mut env = Env::new();
    let maker = env.maker(300 * USDC);
    let buyer = env.user(100 * USDC);
    let first = env.arm(&buyer, &maker.kp, &env.terms());
    let second = env.arm(&buyer, &maker.kp, &env.terms());
    let armed = env.cover_state(&first).payout + env.cover_state(&second).payout;

    let free = env.maker_free(&maker.key());
    assert_eq!(free, 300 * USDC - 2 * (100 * USDC - 522_238));
    ok(env.withdraw(&maker, free));
    assert_eq!(env.maker_free(&maker.key()), 0);
    // Every armed payout is still in the vault.
    assert_eq!(env.vault_balance(), armed);
    expect_kiss(&env.withdraw(&maker, 1), KissError::InsufficientFree);
}

#[test]
fn a_deposit_to_another_authoritys_maker_account_is_impossible() {
    // The Maker PDA is derived from the signer, so naming another maker's account fails seeds.
    let mut env = Env::new();
    let victim = env.maker(10 * USDC);
    let other = env.user(10 * USDC);
    let mut ix = env.deposit_ix(&other.key(), &other.usdc, USDC);
    ix.accounts[2].pubkey = maker_pda(&victim.key());
    let result = env.send(&[ix], &other.kp, &[]);
    expect_anchor(&result, ErrorCode::ConstraintSeeds);
    assert_eq!(env.maker_free(&victim.key()), 10 * USDC);
}
