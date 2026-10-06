//! PROTOCOL.md §4.1 `initialize` and §4.2 `update_config`.

use anchor_lang::{error::ErrorCode, prelude::Pubkey};
use kiss::{errors::KissError, state::CoverStatus, InitializeArgs, UpdateConfigArgs};
use solana_keypair::Keypair;
use solana_signer::Signer;

use crate::harness::*;

#[test]
fn happy_path_sets_every_field() {
    let env = Env::new();
    let config = env.config_state();
    assert_eq!(config.admin, env.admin.pubkey());
    assert_eq!(config.usdc_mint, env.mint);
    assert_eq!(config.vault, vault_pda());
    assert_eq!(config.max_payout, DEVNET.max_payout);
    assert_eq!(config.max_conf_bps, DEVNET.max_conf_bps);
    assert_eq!(config.start_delay_secs, DEVNET.start_delay_secs);
    assert_eq!(config.grace_secs, DEVNET.grace_secs);
    assert!(!config.paused);
    assert_eq!(
        config.bump,
        Pubkey::find_program_address(&[b"config"], &kiss::ID).1
    );
    assert_eq!(
        config.vault_bump,
        Pubkey::find_program_address(&[b"vault"], &kiss::ID).1
    );
    // The vault is a USDC token account owned by the Config PDA.
    let vault = env.svm.get_account(&env.vault).unwrap();
    let vault = anchor_spl::token::spl_token::state::Account::unpack(&vault.data).unwrap();
    assert_eq!(vault.mint, env.mint);
    assert_eq!(vault.owner, env.config);
    assert_eq!(vault.amount, 0);
}

#[test]
fn account_sizes_and_discriminators_match_the_spec() {
    let env = Env::new();
    let config = env.svm.get_account(&env.config).unwrap();
    assert_eq!(config.data.len(), 125);
    assert_eq!(
        discriminator_of::<kiss::state::Config>(),
        [0x9b, 0x0c, 0xaa, 0xe0, 0x1e, 0xfa, 0xcc, 0x82]
    );
    assert_eq!(
        discriminator_of::<kiss::state::Maker>(),
        [0x1f, 0xff, 0xe8, 0x3d, 0x26, 0x1c, 0xbd, 0x93]
    );
    assert_eq!(
        discriminator_of::<kiss::state::Cover>(),
        [0x68, 0x9d, 0xa0, 0xc1, 0x68, 0x85, 0xe4, 0x4a]
    );
    assert_eq!(
        8 + <kiss::state::Maker as anchor_lang::Space>::INIT_SPACE,
        49
    );
    assert_eq!(
        8 + <kiss::state::Cover as anchor_lang::Space>::INIT_SPACE,
        189
    );
}

#[test]
fn a_signer_that_is_not_the_upgrade_authority_is_rejected() {
    let mut env = Env::bare();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 10_000_000_000).unwrap();
    let result = env.initialize(&stranger, DEVNET);
    expect_kiss(&result, KissError::NotUpgradeAuthority);
    assert!(!env.exists(&env.config));
}

#[test]
fn another_programs_program_data_is_rejected() {
    // The attacker is the upgrade authority of *some* program and passes its ProgramData.
    let mut env = Env::bare();
    let attacker = Keypair::new();
    env.svm.airdrop(&attacker.pubkey(), 10_000_000_000).unwrap();
    let other_program = Pubkey::new_unique();
    env.svm.add_program(other_program, SO).unwrap();
    let other_data = Pubkey::find_program_address(
        &[other_program.as_ref()],
        &anchor_lang::solana_program::bpf_loader_upgradeable::ID,
    )
    .0;
    let mut account = env.svm.get_account(&other_data).unwrap();
    account.data[12] = 1;
    account.data[13..45].copy_from_slice(attacker.pubkey().as_ref());
    env.svm.set_account(other_data, account).unwrap();

    env.program_data = other_data;
    let result = env.initialize(&attacker, DEVNET);
    expect_kiss(&result, KissError::NotUpgradeAuthority);
}

#[test]
fn a_second_initialize_fails() {
    let mut env = Env::new();
    let admin = env.admin.insecure_clone();
    let result = env.initialize(&admin, DEVNET);
    // The system program refuses to allocate an account that already exists.
    expect_custom(&result, 0);
}

/// Each bound at its edge passes; one step past it is `InvalidConfig`.
fn bound_cases() -> Vec<(InitializeArgs, bool)> {
    let with = |f: &dyn Fn(&mut InitializeArgs)| {
        let mut args = DEVNET;
        f(&mut args);
        args
    };
    vec![
        (with(&|a| a.max_conf_bps = 1), true),
        (with(&|a| a.max_conf_bps = 0), false),
        (with(&|a| a.max_conf_bps = 1_000), true),
        (with(&|a| a.max_conf_bps = 1_001), false),
        (with(&|a| a.start_delay_secs = 0), true),
        (with(&|a| a.start_delay_secs = 60), true),
        (with(&|a| a.start_delay_secs = 61), false),
        (with(&|a| a.grace_secs = 60), true),
        (with(&|a| a.grace_secs = 59), false),
        (with(&|a| a.grace_secs = 86_400), true),
        (with(&|a| a.grace_secs = 86_401), false),
        (with(&|a| a.max_payout = 1_000_000), true),
        (with(&|a| a.max_payout = 999_999), false),
        (with(&|a| a.max_payout = 10_000_000_000_000), true),
        (with(&|a| a.max_payout = 10_000_000_000_001), false),
        (with(&|a| a.max_payout = u64::MAX), false),
    ]
}

#[test]
fn initialize_enforces_every_bound() {
    for (args, passes) in bound_cases() {
        let mut env = Env::bare();
        let admin = env.admin.insecure_clone();
        let result = env.initialize(&admin, args);
        if passes {
            ok(result);
        } else {
            expect_kiss(&result, KissError::InvalidConfig);
        }
    }
}

#[test]
fn update_config_enforces_every_bound() {
    let mut env = Env::new();
    for (args, passes) in bound_cases() {
        let update = UpdateConfigArgs {
            max_payout: Some(args.max_payout),
            max_conf_bps: Some(args.max_conf_bps),
            start_delay_secs: Some(args.start_delay_secs),
            grace_secs: Some(args.grace_secs),
            paused: None,
        };
        let before = env.config_state();
        let result = env.update_config(update);
        if passes {
            ok(result);
            let after = env.config_state();
            assert_eq!(after.max_payout, args.max_payout);
            assert_eq!(after.max_conf_bps, args.max_conf_bps);
            assert_eq!(after.start_delay_secs, args.start_delay_secs);
            assert_eq!(after.grace_secs, args.grace_secs);
        } else {
            expect_kiss(&result, KissError::InvalidConfig);
            let after = env.config_state();
            assert_eq!(
                (after.max_payout, after.max_conf_bps, after.grace_secs),
                (before.max_payout, before.max_conf_bps, before.grace_secs)
            );
        }
    }
}

#[test]
fn update_config_changes_only_the_provided_fields() {
    let mut env = Env::new();
    ok(env.update_config(UpdateConfigArgs {
        grace_secs: Some(1_200),
        ..Default::default()
    }));
    let config = env.config_state();
    assert_eq!(config.grace_secs, 1_200);
    assert_eq!(config.max_payout, DEVNET.max_payout);
    assert_eq!(config.max_conf_bps, DEVNET.max_conf_bps);
    assert_eq!(config.start_delay_secs, DEVNET.start_delay_secs);
    assert!(!config.paused);
    // The mint, vault and admin can never change.
    assert_eq!(config.usdc_mint, env.mint);
    assert_eq!(config.vault, env.vault);
    assert_eq!(config.admin, env.admin.pubkey());
}

#[test]
fn update_config_by_a_non_admin_is_unauthorized() {
    let mut env = Env::new();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 10_000_000_000).unwrap();
    let result = env.update_config_by(
        &stranger,
        UpdateConfigArgs {
            paused: Some(true),
            ..Default::default()
        },
    );
    expect_kiss(&result, KissError::Unauthorized);
    assert!(!env.config_state().paused);
}

#[test]
fn pause_blocks_fills_only() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let tripped = env.arm(&buyer, &maker.kp, &env.terms());
    let expiring = env.arm(&buyer, &maker.kp, &env.terms());

    ok(env.update_config(UpdateConfigArgs {
        paused: Some(true),
        ..Default::default()
    }));
    assert!(env.config_state().paused);

    // Fills are blocked.
    let quote = env.quote(&maker.key(), &buyer.key(), &env.terms());
    expect_kiss(&env.fill(&buyer, &maker.kp, &quote), KissError::Paused);

    // Deposits, withdrawals, proofs and settlement are not.
    ok(env.deposit(&maker, USDC));
    ok(env.withdraw(&maker, USDC));
    let window_start = env.cover_state(&tripped).window_start;
    env.set_time(window_start);
    let update = env.update(BARRIER, 1_000, window_start);
    ok(env.prove(&tripped, &update, &buyer.usdc));
    expect_state(&env, &tripped, CoverStatus::Tripped);
    let cover = env.cover_state(&expiring);
    env.set_time(cover.window_end + i64::from(cover.grace_secs) + 1);
    ok(env.settle(&expiring));
    expect_state(&env, &expiring, CoverStatus::Expired);

    // Unpausing restores fills.
    ok(env.update_config(UpdateConfigArgs {
        paused: Some(false),
        ..Default::default()
    }));
    let terms = env.terms();
    env.arm(&buyer, &maker.kp, &terms);
}

#[test]
fn changing_grace_does_not_change_an_existing_cover() {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let cover = env.arm(&buyer, &maker.kp, &env.terms());
    ok(env.update_config(UpdateConfigArgs {
        grace_secs: Some(86_400),
        max_conf_bps: Some(1),
        ..Default::default()
    }));
    let state = env.cover_state(&cover);
    assert_eq!(state.grace_secs, DEVNET.grace_secs);
    assert_eq!(state.max_conf_bps, DEVNET.max_conf_bps);

    // Settlement uses the cover's own grace, not the new one.
    env.set_time(state.window_end + i64::from(DEVNET.grace_secs) + 1);
    ok(env.settle(&cover));
}

#[test]
fn initialize_rejects_a_mint_that_is_not_an_spl_token_mint() {
    let mut env = Env::bare();
    let fake = Pubkey::new_unique();
    env.set_raw(fake, vec![0u8; 82], Pubkey::new_unique());
    env.mint = fake;
    let admin = env.admin.insecure_clone();
    let result = env.initialize(&admin, DEVNET);
    expect_anchor(&result, ErrorCode::AccountOwnedByWrongProgram);
}

use anchor_lang::solana_program::program_pack::Pack;
