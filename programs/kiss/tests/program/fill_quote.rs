//! PROTOCOL.md §4.5 `fill_quote`: the happy path and one test per listed rejection.

use anchor_lang::{prelude::Pubkey, solana_program::instruction::Instruction};
use kiss::{
    constants::{MAX_WINDOW_SECS, MIN_PAYOUT, MIN_WINDOW_SECS},
    errors::KissError,
    quote::Quote,
    state::{CoverStatus, Direction},
    UpdateConfigArgs,
};
use solana_keypair::Keypair;
use solana_signer::Signer;

use crate::harness::*;

struct Setup {
    env: Env,
    maker: User,
    buyer: User,
}

fn setup() -> Setup {
    let mut env = Env::new();
    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    Setup { env, maker, buyer }
}

impl Setup {
    fn quote(&self, terms: &Terms) -> Quote {
        self.env.quote(&self.maker.key(), &self.buyer.key(), terms)
    }

    fn fill(&mut self, quote: &Quote) -> TxResult {
        self.env.fill(&self.buyer, &self.maker.kp, quote)
    }

    /// Sends `[prefix..., fill_quote(nonce)]` for the setup's buyer and maker.
    fn fill_with(&mut self, prefix: Vec<Instruction>, nonce: u64) -> TxResult {
        let mut ixs = prefix;
        ixs.push(self.env.fill_ix(
            &self.buyer.key(),
            &self.buyer.usdc,
            &self.maker.key(),
            nonce,
        ));
        let buyer = self.buyer.kp.insecure_clone();
        self.env.send(&ixs, &buyer, &[])
    }

    fn with(&self, f: impl FnOnce(&mut Terms)) -> Terms {
        let mut terms = self.env.terms();
        f(&mut terms);
        terms
    }
}

#[test]
fn happy_path_moves_the_premium_and_locks_the_collateral() {
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let now = s.env.now();
    let meta = ok(s.fill(&quote));

    assert_eq!(s.env.balance(&s.buyer.usdc), 100 * USDC - terms.premium);
    assert_eq!(s.env.vault_balance(), 500 * USDC + terms.premium);
    assert_eq!(
        s.env.maker_free(&s.maker.key()),
        500 * USDC - (terms.payout - terms.premium)
    );

    let address = cover_pda(&s.maker.key(), terms.nonce);
    let cover = s.env.cover_state(&address);
    assert_eq!(cover.maker, s.maker.key());
    assert_eq!(cover.buyer, s.buyer.key());
    assert_eq!(cover.feed_id, SOL_USD);
    assert_eq!(cover.direction, Direction::Down);
    assert_eq!(cover.barrier, BARRIER);
    assert_eq!(cover.expo, EXPO);
    assert_eq!(cover.window_start, now + 3);
    assert_eq!(cover.window_end, terms.window_end);
    assert_eq!(cover.grace_secs, 600);
    assert_eq!(cover.max_conf_bps, 50);
    assert_eq!(cover.payout, terms.payout);
    assert_eq!(cover.premium, terms.premium);
    assert_eq!(cover.nonce, terms.nonce);
    assert_eq!(cover.status, CoverStatus::Armed);
    assert_eq!(
        (cover.trip_price, cover.trip_conf, cover.trip_publish_time),
        (0, 0, 0)
    );
    assert_eq!(
        cover.bump,
        Pubkey::find_program_address(
            &[b"cover", s.maker.key().as_ref(), &terms.nonce.to_le_bytes()],
            &kiss::ID
        )
        .1
    );
    assert_eq!(s.env.svm.get_account(&address).unwrap().data.len(), 189);
    assert!(meta.logs.iter().any(|l| l.contains(&format!(
        "fill cover={address} maker={} buyer={} payout={} premium={} window={}..{}",
        s.maker.key(),
        s.buyer.key(),
        terms.payout,
        terms.premium,
        now + 3,
        terms.window_end
    ))));
}

#[test]
fn an_up_cover_fills() {
    let mut s = setup();
    let terms = s.with(|t| t.direction = Direction::Up);
    ok(s.fill(&s.quote(&terms)));
    let cover = s.env.cover_state(&cover_pda(&s.maker.key(), terms.nonce));
    assert_eq!(cover.direction, Direction::Up);
}

#[test]
fn the_golden_ed25519_instruction_verifies_in_the_precompile() {
    // PROTOCOL.md §6.4, byte for byte: the precompile accepts it on its own.
    let mut env = Env::new();
    let payer = env.user(0);
    let data = golden_ed25519_data();
    let ix = Instruction {
        program_id: ED25519_PROGRAM,
        accounts: vec![],
        data,
    };
    ok(env.send(&[ix], &payer.kp, &[]));
}

#[test]
fn paused() {
    let mut s = setup();
    ok(s.env.update_config(UpdateConfigArgs {
        paused: Some(true),
        ..Default::default()
    }));
    let quote = s.quote(&s.env.terms());
    expect_kiss(&s.fill(&quote), KissError::Paused);
}

#[test]
fn no_ed25519_instruction() {
    let mut s = setup();
    let terms = s.env.terms();
    let result = s.fill_with(vec![], terms.nonce);
    expect_kiss(&result, KissError::MissingEd25519Instruction);
}

#[test]
fn another_instruction_between_ed25519_and_fill() {
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let prefix = vec![
        ed25519_ix(&s.maker.kp, &encode(&quote)),
        set_compute_unit_limit(400_000),
    ];
    expect_kiss(
        &s.fill_with(prefix, terms.nonce),
        KissError::MissingEd25519Instruction,
    );
}

#[test]
fn two_signatures() {
    let mut s = setup();
    let terms = s.env.terms();
    let message = encode(&s.quote(&terms));
    let signature = s.maker.kp.sign_message(&message);
    // Two valid entries, both pointing at the same key, signature and message.
    let base = 2 + 2 * 14;
    let (pk, sig, msg) = (base as u16, base as u16 + 32, base as u16 + 96);
    let mut data = vec![2u8, 0];
    for _ in 0..2 {
        for field in [
            sig,
            u16::MAX,
            pk,
            u16::MAX,
            msg,
            message.len() as u16,
            u16::MAX,
        ] {
            data.extend_from_slice(&field.to_le_bytes());
        }
    }
    data.extend_from_slice(s.maker.key().as_ref());
    data.extend_from_slice(signature.as_ref());
    data.extend_from_slice(&message);
    let ix = Instruction {
        program_id: ED25519_PROGRAM,
        accounts: vec![],
        data,
    };
    // The precompile accepts both signatures; Kiss refuses the count.
    expect_kiss(
        &s.fill_with(vec![ix], terms.nonce),
        KissError::InvalidEd25519Instruction,
    );
}

/// The offset-redirection attack (SECURITY.md S2). Instruction 0 is a genuine Ed25519 check of
/// the maker's quote. Instruction 1 points one of its three sources at instruction 0, so the
/// precompile verifies the genuine bytes, while its own data carries forged bytes that a naive
/// program would read. Each variant must pass the precompile and be refused by Kiss.
#[test]
fn offset_redirection_through_each_instruction_index() {
    for field in [4usize, 8, 14] {
        let mut s = setup();
        let terms = s.env.terms();
        let genuine = s.quote(&terms);
        let genuine_bytes = encode(&genuine);
        let genuine_ix = ed25519_ix(&s.maker.kp, &genuine_bytes);

        // The forgery: same nonce and buyer, a premium of one unit.
        let mut forged = genuine.clone();
        forged.premium = 1;
        let forged_bytes = encode(&forged);
        let attacker = Keypair::new();
        let mut data = match field {
            // Signature from instruction 0; key and message local, so the message must be the
            // genuine one for the precompile to pass.
            4 => ed25519_ix_raw(s.maker.key().as_ref(), &[0u8; 64], &genuine_bytes).data,
            // Key from instruction 0 (the maker's); a local key the attacker controls.
            8 => {
                ed25519_ix_raw(
                    attacker.pubkey().as_ref(),
                    s.maker.kp.sign_message(&genuine_bytes).as_ref(),
                    &genuine_bytes,
                )
                .data
            }
            // Message from instruction 0 (genuine); the local message is the forgery.
            _ => {
                ed25519_ix_raw(
                    s.maker.key().as_ref(),
                    s.maker.kp.sign_message(&genuine_bytes).as_ref(),
                    &forged_bytes,
                )
                .data
            }
        };
        data[field..field + 2].copy_from_slice(&0u16.to_le_bytes());
        let redirecting = Instruction {
            program_id: ED25519_PROGRAM,
            accounts: vec![],
            data,
        };
        let result = s.fill_with(vec![genuine_ix, redirecting], terms.nonce);
        // Failing at instruction 2 proves both precompile checks passed.
        expect_failed_at(&result, 2);
        expect_kiss(&result, KissError::InvalidEd25519Instruction);
        assert!(!s.env.exists(&cover_pda(&s.maker.key(), terms.nonce)));
        assert_eq!(s.env.balance(&s.buyer.usdc), 100 * USDC);
    }
}

#[test]
fn an_out_of_bounds_offset_fails_in_the_precompile() {
    // The precompile bounds-checks the same offsets first, so the transaction fails at
    // instruction 0; ed25519.rs unit-tests the parser's own bounds checks.
    let mut s = setup();
    let terms = s.env.terms();
    let mut ix = ed25519_ix(&s.maker.kp, &encode(&s.quote(&terms)));
    let len = ix.data.len() as u16;
    ix.data[10..12].copy_from_slice(&(len - 228).to_le_bytes());
    let result = s.fill_with(vec![ix], terms.nonce);
    expect_failed_at(&result, 0);
}

#[test]
fn message_length_228_and_230() {
    for len in [228usize, 230] {
        let mut s = setup();
        let terms = s.env.terms();
        let mut message = encode(&s.quote(&terms));
        message.resize(len, 0);
        let ix = ed25519_ix(&s.maker.kp, &message);
        // A 228/230-byte message makes a 340/342-byte instruction, rejected before decoding.
        expect_kiss(
            &s.fill_with(vec![ix], terms.nonce),
            KissError::InvalidEd25519Instruction,
        );
    }
}

#[test]
fn direction_byte_two() {
    let mut s = setup();
    let terms = s.env.terms();
    let mut message = encode(&s.quote(&terms));
    message[176] = 2;
    let ix = ed25519_ix(&s.maker.kp, &message);
    expect_kiss(
        &s.fill_with(vec![ix], terms.nonce),
        KissError::QuoteMalformed,
    );
}

#[test]
fn wrong_domain() {
    let mut s = setup();
    let mut quote = s.quote(&s.env.terms());
    quote.domain = *b"KISS_QUOTE_00002";
    expect_kiss(&s.fill(&quote), KissError::QuoteDomain);
}

#[test]
fn wrong_program_id() {
    let mut s = setup();
    let mut quote = s.quote(&s.env.terms());
    quote.program_id = Pubkey::new_from_array([0x11; 32]);
    expect_kiss(&s.fill(&quote), KissError::QuoteProgram);
}

#[test]
fn wrong_mint_a_quote_for_another_deployment() {
    let mut s = setup();
    let mut quote = s.quote(&s.env.terms());
    quote.usdc_mint = Pubkey::new_unique();
    expect_kiss(&s.fill(&quote), KissError::QuoteMint);
}

#[test]
fn signed_by_a_key_other_than_the_quote_maker() {
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let impostor = Keypair::new();
    let ix = ed25519_ix(&impostor, &encode(&quote));
    expect_kiss(&s.fill_with(vec![ix], terms.nonce), KissError::QuoteMaker);
}

#[test]
fn maker_account_of_another_authority() {
    let mut s = setup();
    let other = s.env.maker(500 * USDC);
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    // Signed by the setup's maker, but naming the other maker's account (and cover address).
    let ixs = [
        ed25519_ix(&s.maker.kp, &encode(&quote)),
        s.env
            .fill_ix(&s.buyer.key(), &s.buyer.usdc, &other.key(), terms.nonce),
    ];
    let buyer = s.buyer.kp.insecure_clone();
    expect_kiss(&s.env.send(&ixs, &buyer, &[]), KissError::QuoteMaker);
    assert_eq!(s.env.maker_free(&other.key()), 500 * USDC);
}

#[test]
fn nonce_argument_differs_from_the_signed_nonce() {
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let ix = ed25519_ix(&s.maker.kp, &encode(&quote));
    expect_kiss(
        &s.fill_with(vec![ix], terms.nonce + 1),
        KissError::QuoteNonce,
    );
}

#[test]
fn a_different_buyer_submits_the_quote() {
    // A copier sees the buyer's quote and tries to fill it first.
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let copier = s.env.user(100 * USDC);
    let ixs = [
        ed25519_ix(&s.maker.kp, &encode(&quote)),
        s.env
            .fill_ix(&copier.key(), &copier.usdc, &s.maker.key(), terms.nonce),
    ];
    expect_kiss(&s.env.send(&ixs, &copier.kp, &[]), KissError::QuoteBuyer);
}

#[test]
fn quote_expiry_is_inclusive() {
    let mut s = setup();
    let terms = s.env.terms();
    s.env.set_time(terms.valid_until);
    ok(s.fill(&s.quote(&terms)));

    // One second past valid_until.
    let now = s.env.now();
    let late = s.with(|t| t.valid_until = now - 1);
    expect_kiss(&s.fill(&s.quote(&late)), KissError::QuoteExpired);
}

#[test]
fn window_exactly_min_passes_and_one_second_less_is_too_short() {
    let mut s = setup();
    let now = s.env.now();
    // window_start = now + 3.
    let exact = s.with(|t| t.window_end = now + 3 + MIN_WINDOW_SECS);
    ok(s.fill(&s.quote(&exact)));
    let short = s.with(|t| t.window_end = now + 3 + MIN_WINDOW_SECS - 1);
    expect_kiss(&s.fill(&s.quote(&short)), KissError::WindowTooShort);
}

#[test]
fn window_over_thirty_days_is_too_long() {
    let mut s = setup();
    let now = s.env.now();
    let exact = s.with(|t| t.window_end = now + MAX_WINDOW_SECS);
    ok(s.fill(&s.quote(&exact)));
    let long = s.with(|t| t.window_end = now + MAX_WINDOW_SECS + 1);
    expect_kiss(&s.fill(&s.quote(&long)), KissError::WindowTooLong);
}

#[test]
fn a_window_already_over_is_too_short() {
    let mut s = setup();
    let now = s.env.now();
    let past = s.with(|t| t.window_end = now - 1);
    expect_kiss(&s.fill(&s.quote(&past)), KissError::WindowTooShort);
}

#[test]
fn barrier_zero_and_negative() {
    for barrier in [0, -1, i64::MIN] {
        let mut s = setup();
        let terms = s.with(|t| t.barrier = barrier);
        expect_kiss(&s.fill(&s.quote(&terms)), KissError::InvalidBarrier);
    }
}

#[test]
fn payout_bounds() {
    let mut s = setup();
    let min = s.with(|t| {
        t.payout = MIN_PAYOUT;
        t.premium = 1;
    });
    ok(s.fill(&s.quote(&min)));
    let below = s.with(|t| {
        t.payout = MIN_PAYOUT - 1;
        t.premium = 1;
    });
    expect_kiss(&s.fill(&s.quote(&below)), KissError::PayoutOutOfRange);

    let max = s.with(|t| t.payout = DEVNET.max_payout);
    let mut rich = setup();
    let rich_maker = rich.env.maker(2_000 * USDC);
    let quote = rich.env.quote(&rich_maker.key(), &rich.buyer.key(), &max);
    ok(rich.env.fill(&rich.buyer, &rich_maker.kp, &quote));
    let above = rich.with(|t| t.payout = DEVNET.max_payout + 1);
    let quote = rich.env.quote(&rich_maker.key(), &rich.buyer.key(), &above);
    expect_kiss(
        &rich.env.fill(&rich.buyer, &rich_maker.kp, &quote),
        KissError::PayoutOutOfRange,
    );
}

#[test]
fn premium_zero_and_premium_equal_to_payout() {
    let mut s = setup();
    let zero = s.with(|t| t.premium = 0);
    expect_kiss(&s.fill(&s.quote(&zero)), KissError::InvalidPremium);
    let equal = s.with(|t| t.premium = t.payout);
    expect_kiss(&s.fill(&s.quote(&equal)), KissError::InvalidPremium);
    let above = s.with(|t| t.premium = t.payout + 1);
    expect_kiss(&s.fill(&s.quote(&above)), KissError::InvalidPremium);
}

#[test]
fn free_exactly_equal_to_the_collateral_passes_and_one_unit_less_fails() {
    let terms_for = |env: &Env| {
        let mut t = env.terms();
        t.payout = 100 * USDC;
        t.premium = 522_238;
        t
    };
    let collateral = 100 * USDC - 522_238;

    let mut env = Env::new();
    let maker = env.maker(collateral);
    let buyer = env.user(100 * USDC);
    let terms = terms_for(&env);
    let quote = env.quote(&maker.key(), &buyer.key(), &terms);
    ok(env.fill(&buyer, &maker.kp, &quote));
    assert_eq!(env.maker_free(&maker.key()), 0);

    let mut env = Env::new();
    let maker = env.maker(collateral - 1);
    let buyer = env.user(100 * USDC);
    let terms = terms_for(&env);
    let quote = env.quote(&maker.key(), &buyer.key(), &terms);
    expect_kiss(
        &env.fill(&buyer, &maker.kp, &quote),
        KissError::InsufficientFree,
    );
}

#[test]
fn the_same_quote_filled_twice_fails_the_second_time() {
    let mut s = setup();
    let quote = s.quote(&s.env.terms());
    ok(s.fill(&quote));
    let free = s.env.maker_free(&s.maker.key());
    // The cover PDA already exists: the system program refuses to allocate it again.
    expect_custom(&s.fill(&quote), 0);
    assert_eq!(s.env.maker_free(&s.maker.key()), free);
}

#[test]
fn a_corrupted_signature_fails_in_the_precompile() {
    let mut s = setup();
    let terms = s.env.terms();
    let mut ix = ed25519_ix(&s.maker.kp, &encode(&s.quote(&terms)));
    ix.data[48] ^= 1;
    let result = s.fill_with(vec![ix], terms.nonce);
    expect_failed_at(&result, 0);

    // An altered message byte fails the same way.
    let mut ix = ed25519_ix(&s.maker.kp, &encode(&s.quote(&terms)));
    ix.data[112 + 205] ^= 1; // premium
    expect_failed_at(&s.fill_with(vec![ix], terms.nonce), 0);
}

#[test]
fn a_buyer_without_enough_usdc_cannot_fill() {
    let mut s = setup();
    let poor = s.env.user(1);
    let terms = s.env.terms();
    let quote = s.env.quote(&s.maker.key(), &poor.key(), &terms);
    let result = s.env.fill(&poor, &s.maker.kp, &quote);
    expect_custom(&result, 1); // SPL Token: insufficient funds
    assert_eq!(s.env.maker_free(&s.maker.key()), 500 * USDC);
}

#[test]
fn fits_the_compute_and_size_budgets() {
    let mut s = setup();
    let terms = s.env.terms();
    let quote = s.quote(&terms);
    let ixs = [
        set_compute_unit_limit(200_000),
        ed25519_ix(&s.maker.kp, &encode(&quote)),
        s.env
            .fill_ix(&s.buyer.key(), &s.buyer.usdc, &s.maker.key(), terms.nonce),
    ];
    let tx = solana_transaction::Transaction::new_signed_with_payer(
        &ixs,
        Some(&s.buyer.key()),
        &[&s.buyer.kp],
        s.env.svm.latest_blockhash(),
    );
    let size = wire_len(&tx);
    assert!(size <= 1_232, "fill transaction is {size} bytes");
    let meta = ok(s.env.svm.send_transaction(tx));
    assert!(
        meta.compute_units_consumed < 100_000,
        "fill used {} CU",
        meta.compute_units_consumed
    );
    eprintln!(
        "fill: {size} bytes, {} CU (with the compute-budget instruction)",
        meta.compute_units_consumed
    );
}

fn wire_len(tx: &solana_transaction::Transaction) -> usize {
    // Legacy wire size: signatures + message.
    1 + 64 * tx.signatures.len() + tx.message_data().len()
}

fn golden_ed25519_data() -> Vec<u8> {
    let hex = |s: &str| {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect::<Vec<u8>>()
    };
    [
        "01003000ffff1000ffff7000e500ffff",
        "8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c",
        "80ae2ff3fc6d4e309af711f25ad1970031355db8b1d394268bb2348cfad6ad379b2b11e0f3cb62093e760e08269135dd02ca5d1c19c8d5715cfe9a779c484106",
        "4b4953535f51554f54455f303030303111111111111111111111111111111111111111111111111111111111111111113b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea78a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d000004f54304000000f8ffffff802ec86a0000000000e1f50500000000fef70700000000000addc66a000000002a00000000000000",
    ]
    .iter()
    .flat_map(|s| hex(s))
    .collect()
}
