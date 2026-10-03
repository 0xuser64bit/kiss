//! LiteSVM harness for the kiss program: accounts, clock, quotes, the Ed25519 instruction and
//! synthetic Pyth updates.
//!
//! The program is loaded with LiteSVM's upgradeable loader, which writes a `ProgramData` account
//! with no upgrade authority; `Env::bare` patches the admin in (RESEARCH.md §8 Q10).
#![allow(dead_code)]

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        bpf_loader_upgradeable, instruction::Instruction, program_option::COption,
        program_pack::Pack, system_program,
    },
    AccountDeserialize, AccountSerialize, Discriminator, InstructionData, ToAccountMetas,
};
use anchor_spl::token::spl_token;
use kiss::{
    constants::*,
    errors::KissError,
    quote::Quote,
    state::{Config, Cover, Direction, Maker},
    InitializeArgs, UpdateConfigArgs,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use pyth_solana_receiver_sdk::price_update::{PriceFeedMessage, PriceUpdateV2, VerificationLevel};
use solana_account::Account;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;
use solana_transaction_error::TransactionError;

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

pub const SO: &[u8] = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/kiss.so"));

/// Crypto.SOL/USD (RESEARCH.md §2).
pub const SOL_USD: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda, 0x39,
    0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80, 0xb5, 0x6d,
];
/// Crypto.BTC/USD.
pub const BTC_USD: [u8; 32] = [
    0xe6, 0x2d, 0xf6, 0xc8, 0xb4, 0xa8, 0x5f, 0xe1, 0xa6, 0x7d, 0xb4, 0x4d, 0xc1, 0x2d, 0xe5, 0xdb,
    0x33, 0x0f, 0x7a, 0xc6, 0x6b, 0x72, 0xdc, 0x65, 0x8a, 0xfe, 0xdf, 0x0f, 0x4a, 0x41, 0x5b, 0x43,
];
pub const USDC: u64 = 1_000_000;
pub const DECIMALS: u8 = 6;
pub const EXPO: i32 = -8;
/// $183.20 at expo −8, the PROTOCOL.md §6.4 barrier.
pub const BARRIER: i64 = 18_320_000_000;
/// The clock at the start of every test.
pub const T0: i64 = 1_790_000_000;

/// PROTOCOL.md §2, devnet values.
pub const DEVNET: InitializeArgs = InitializeArgs {
    max_payout: 1_000 * USDC,
    max_conf_bps: 50,
    start_delay_secs: 3,
    grace_secs: 600,
};

pub const ED25519_PROGRAM: Pubkey = solana_sdk_ids::ed25519_program::ID;
pub const COMPUTE_BUDGET_PROGRAM: Pubkey = solana_sdk_ids::compute_budget::ID;

/// A funded wallet with a USDC token account.
pub struct User {
    pub kp: Keypair,
    pub usdc: Pubkey,
}

impl User {
    pub fn key(&self) -> Pubkey {
        self.kp.pubkey()
    }
}

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub mint: Pubkey,
    pub config: Pubkey,
    pub vault: Pubkey,
    pub program_data: Pubkey,
}

pub fn config_pda() -> Pubkey {
    Pubkey::find_program_address(&[CONFIG_SEED], &kiss::ID).0
}

pub fn vault_pda() -> Pubkey {
    Pubkey::find_program_address(&[VAULT_SEED], &kiss::ID).0
}

pub fn maker_pda(authority: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[MAKER_SEED, authority.as_ref()], &kiss::ID).0
}

pub fn cover_pda(authority: &Pubkey, nonce: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[COVER_SEED, authority.as_ref(), &nonce.to_le_bytes()],
        &kiss::ID,
    )
    .0
}

/// The Ed25519-program instruction exactly as web3.js `createInstructionWithPublicKey` builds
/// it: one signature, offsets 48/16/112, every instruction index `0xFFFF`.
pub fn ed25519_ix(signer: &Keypair, message: &[u8]) -> Instruction {
    let signature = signer.sign_message(message);
    ed25519_ix_raw(&signer.pubkey().to_bytes(), signature.as_ref(), message)
}

pub fn ed25519_ix_raw(pubkey: &[u8], signature: &[u8], message: &[u8]) -> Instruction {
    let mut data = vec![1u8, 0];
    for field in [
        48u16,
        u16::MAX,
        16,
        u16::MAX,
        112,
        message.len() as u16,
        u16::MAX,
    ] {
        data.extend_from_slice(&field.to_le_bytes());
    }
    data.extend_from_slice(pubkey);
    data.extend_from_slice(signature);
    data.extend_from_slice(message);
    Instruction {
        program_id: ED25519_PROGRAM,
        accounts: vec![],
        data,
    }
}

pub fn set_compute_unit_limit(units: u32) -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&units.to_le_bytes());
    Instruction {
        program_id: COMPUTE_BUDGET_PROGRAM,
        accounts: vec![],
        data,
    }
}

pub fn encode(quote: &Quote) -> Vec<u8> {
    anchor_lang::prelude::borsh::to_vec(quote).unwrap()
}

/// A synthetic `PriceUpdateV2`: what the Pyth receiver writes when an update is posted.
pub fn price_message(price: i64, conf: u64, publish_time: i64) -> PriceFeedMessage {
    PriceFeedMessage {
        feed_id: SOL_USD,
        price,
        conf,
        exponent: EXPO,
        publish_time,
        prev_publish_time: publish_time - 1,
        ema_price: price,
        ema_conf: conf,
    }
}

pub fn price_update_account(message: PriceFeedMessage, level: VerificationLevel) -> Account {
    price_update_account_owned(message, level, pyth_solana_receiver_sdk::ID)
}

pub fn price_update_account_owned(
    message: PriceFeedMessage,
    level: VerificationLevel,
    owner: Pubkey,
) -> Account {
    let update = PriceUpdateV2 {
        write_authority: Pubkey::new_unique(),
        verification_level: level,
        price_message: message,
        posted_slot: 1,
    };
    let mut data = Vec::with_capacity(PriceUpdateV2::LEN);
    update.try_serialize(&mut data).unwrap();
    data.resize(PriceUpdateV2::LEN, 0);
    Account {
        lamports: 1_000_000_000,
        data,
        owner,
        executable: false,
        rent_epoch: 0,
    }
}

pub fn expect_kiss(result: &TxResult, error: KissError) {
    expect_custom(result, anchor_lang::error::ERROR_CODE_OFFSET + error as u32);
}

pub fn expect_anchor(result: &TxResult, error: anchor_lang::error::ErrorCode) {
    expect_custom(result, error as u32);
}

pub fn expect_custom(result: &TxResult, code: u32) {
    match result {
        Err(failed) => match &failed.err {
            TransactionError::InstructionError(_, err) => assert_eq!(
                *err,
                anchor_lang::solana_program::instruction::error::InstructionError::Custom(code),
                "logs:\n{}",
                failed.meta.pretty_logs()
            ),
            other => panic!("expected custom error {code}, got {other:?}"),
        },
        Ok(meta) => panic!(
            "expected custom error {code}, but it succeeded:\n{}",
            meta.pretty_logs()
        ),
    }
}

/// The transaction failed in instruction `index` (for example the precompile, at 0).
pub fn expect_failed_at(result: &TxResult, index: u8) {
    match result {
        Err(failed) => match &failed.err {
            TransactionError::InstructionError(at, _) => assert_eq!(*at, index, "{failed:?}"),
            other => panic!("expected an instruction error at {index}, got {other:?}"),
        },
        Ok(_) => panic!("expected a failure at instruction {index}"),
    }
}

pub fn ok(result: TxResult) -> TransactionMetadata {
    match result {
        Ok(meta) => meta,
        Err(failed) => panic!("{:?}\n{}", failed.err, failed.meta.pretty_logs()),
    }
}

/// Terms of a quote, with defaults a test overrides field by field.
#[derive(Clone)]
pub struct Terms {
    pub direction: Direction,
    pub barrier: i64,
    pub window_end: i64,
    pub payout: u64,
    pub premium: u64,
    pub valid_until: i64,
    pub nonce: u64,
}

impl Env {
    /// Program loaded with `admin` as its upgrade authority, a 6-decimal USDC mint, the clock at
    /// `T0`. Not initialized.
    pub fn bare() -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program(kiss::ID, SO).unwrap();
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();

        let program_data =
            Pubkey::find_program_address(&[kiss::ID.as_ref()], &bpf_loader_upgradeable::ID).0;
        let mut account = svm.get_account(&program_data).unwrap();
        // UpgradeableLoaderState::ProgramData { slot, upgrade_authority_address: Some(admin) },
        // bincode: tag u32 = 3, slot u64, option tag u8 = 1, pubkey.
        account.data[12] = 1;
        account.data[13..45].copy_from_slice(admin.pubkey().as_ref());
        svm.set_account(program_data, account).unwrap();

        let mut env = Env {
            svm,
            admin,
            mint: Pubkey::new_unique(),
            config: config_pda(),
            vault: vault_pda(),
            program_data,
        };
        let mint = env.mint;
        env.write_mint(mint);
        env.set_time(T0);
        env
    }

    /// `bare()` initialized with the devnet values.
    pub fn new() -> Self {
        Self::with(DEVNET)
    }

    pub fn with(args: InitializeArgs) -> Self {
        let mut env = Self::bare();
        let admin = env.admin.insecure_clone();
        ok(env.initialize(&admin, args));
        env
    }

    pub fn write_mint(&mut self, address: Pubkey) {
        let mut data = vec![0u8; spl_token::state::Mint::LEN];
        spl_token::state::Mint {
            mint_authority: COption::Some(Pubkey::new_unique()),
            supply: u64::MAX / 2,
            decimals: DECIMALS,
            is_initialized: true,
            freeze_authority: COption::None,
        }
        .pack_into_slice(&mut data);
        self.set_raw(address, data, spl_token::ID);
    }

    pub fn set_raw(&mut self, address: Pubkey, data: Vec<u8>, owner: Pubkey) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(
                address,
                Account {
                    lamports,
                    data,
                    owner,
                    executable: false,
                    rent_epoch: 0,
                },
            )
            .unwrap();
    }

    /// A token account of `mint` owned by `owner`, holding `amount`.
    pub fn token_account_of(&mut self, mint: Pubkey, owner: Pubkey, amount: u64) -> Pubkey {
        let address = Pubkey::new_unique();
        let mut data = vec![0u8; spl_token::state::Account::LEN];
        spl_token::state::Account {
            mint,
            owner,
            amount,
            delegate: COption::None,
            state: spl_token::state::AccountState::Initialized,
            is_native: COption::None,
            delegated_amount: 0,
            close_authority: COption::None,
        }
        .pack_into_slice(&mut data);
        self.set_raw(address, data, spl_token::ID);
        address
    }

    pub fn token_account(&mut self, owner: Pubkey, amount: u64) -> Pubkey {
        let mint = self.mint;
        self.token_account_of(mint, owner, amount)
    }

    /// A wallet with 100 SOL and `usdc` base units of USDC.
    pub fn user(&mut self, usdc: u64) -> User {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 100_000_000_000).unwrap();
        let usdc = self.token_account(kp.pubkey(), usdc);
        User { kp, usdc }
    }

    pub fn balance(&self, token_account: &Pubkey) -> u64 {
        let account = self.svm.get_account(token_account).unwrap();
        spl_token::state::Account::unpack(&account.data)
            .unwrap()
            .amount
    }

    pub fn vault_balance(&self) -> u64 {
        self.balance(&self.vault)
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn set_time(&mut self, unix_timestamp: i64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.unix_timestamp = unix_timestamp;
        self.svm.set_sysvar(&clock);
    }

    pub fn warp(&mut self, secs: i64) {
        let now = self.now();
        self.set_time(now + secs);
    }

    fn account<T: AccountDeserialize>(&self, address: &Pubkey) -> T {
        let account = self.svm.get_account(address).unwrap();
        T::try_deserialize(&mut account.data.as_slice()).unwrap()
    }

    pub fn config_state(&self) -> Config {
        self.account(&self.config)
    }

    pub fn maker_state(&self, authority: &Pubkey) -> Maker {
        self.account(&maker_pda(authority))
    }

    pub fn maker_free(&self, authority: &Pubkey) -> u64 {
        self.maker_state(authority).free
    }

    pub fn cover_state(&self, cover: &Pubkey) -> Cover {
        self.account(cover)
    }

    pub fn exists(&self, address: &Pubkey) -> bool {
        self.svm
            .get_account(address)
            .is_some_and(|a| a.lamports > 0)
    }

    /// Signs and sends, then expires the blockhash so an identical transaction can be sent again.
    pub fn send(&mut self, ixs: &[Instruction], payer: &Keypair, extra: &[&Keypair]) -> TxResult {
        let mut signers: Vec<&Keypair> = vec![payer];
        signers.extend_from_slice(extra);
        let tx = Transaction::new_signed_with_payer(
            ixs,
            Some(&payer.pubkey()),
            &signers,
            self.svm.latest_blockhash(),
        );
        let result = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        result
    }

    /// Runs a transaction without changing any state.
    pub fn simulate(&self, ixs: &[Instruction], payer: &Keypair) -> bool {
        let tx = Transaction::new_signed_with_payer(
            ixs,
            Some(&payer.pubkey()),
            &[payer],
            self.svm.latest_blockhash(),
        );
        self.svm.simulate_transaction(tx).is_ok()
    }

    // --- instructions ---------------------------------------------------------------------

    pub fn initialize_ix(&self, admin: &Pubkey, args: InitializeArgs) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::Initialize { args }.data(),
            kiss::accounts::Initialize {
                admin: *admin,
                config: self.config,
                usdc_mint: self.mint,
                vault: self.vault,
                program: kiss::ID,
                program_data: self.program_data,
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn initialize(&mut self, admin: &Keypair, args: InitializeArgs) -> TxResult {
        let ix = self.initialize_ix(&admin.pubkey(), args);
        self.send(&[ix], admin, &[])
    }

    pub fn update_config_by(&mut self, admin: &Keypair, args: UpdateConfigArgs) -> TxResult {
        let ix = Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::UpdateConfig { args }.data(),
            kiss::accounts::UpdateConfig {
                admin: admin.pubkey(),
                config: self.config,
            }
            .to_account_metas(None),
        );
        self.send(&[ix], admin, &[])
    }

    pub fn update_config(&mut self, args: UpdateConfigArgs) -> TxResult {
        let admin = self.admin.insecure_clone();
        self.update_config_by(&admin, args)
    }

    pub fn deposit_ix(&self, authority: &Pubkey, from: &Pubkey, amount: u64) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::MakerDeposit { amount }.data(),
            kiss::accounts::MakerDeposit {
                authority: *authority,
                config: self.config,
                maker: maker_pda(authority),
                authority_usdc: *from,
                vault: self.vault,
                usdc_mint: self.mint,
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn deposit(&mut self, maker: &User, amount: u64) -> TxResult {
        let ix = self.deposit_ix(&maker.key(), &maker.usdc, amount);
        self.send(&[ix], &maker.kp, &[])
    }

    /// Withdraw from `maker_authority`'s account, signed by `signer`, into `to`.
    pub fn withdraw_ix(
        &self,
        signer: &Pubkey,
        maker_authority: &Pubkey,
        to: &Pubkey,
        amount: u64,
    ) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::MakerWithdraw { amount }.data(),
            kiss::accounts::MakerWithdraw {
                authority: *signer,
                config: self.config,
                maker: maker_pda(maker_authority),
                authority_usdc: *to,
                vault: self.vault,
                usdc_mint: self.mint,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn withdraw(&mut self, maker: &User, amount: u64) -> TxResult {
        let ix = self.withdraw_ix(&maker.key(), &maker.key(), &maker.usdc, amount);
        self.send(&[ix], &maker.kp, &[])
    }

    /// Default terms: a Down cover at $183.20, 100 USDC payout, the PRICING.md P1 premium, a
    /// one-hour window and a 10-second quote.
    pub fn terms(&self) -> Terms {
        let now = self.now();
        Terms {
            direction: Direction::Down,
            barrier: BARRIER,
            window_end: now + 3_600,
            payout: 100 * USDC,
            premium: 522_238,
            valid_until: now + 10,
            nonce: rand_nonce(),
        }
    }

    pub fn quote(&self, maker: &Pubkey, buyer: &Pubkey, terms: &Terms) -> Quote {
        Quote {
            domain: QUOTE_DOMAIN,
            program_id: kiss::ID,
            usdc_mint: self.mint,
            maker: *maker,
            buyer: *buyer,
            feed_id: SOL_USD,
            direction: terms.direction,
            barrier: terms.barrier,
            expo: EXPO,
            window_end: terms.window_end,
            payout: terms.payout,
            premium: terms.premium,
            valid_until: terms.valid_until,
            nonce: terms.nonce,
        }
    }

    /// `fill_quote(nonce)` against `maker_authority`'s Maker account.
    pub fn fill_ix(
        &self,
        buyer: &Pubkey,
        buyer_usdc: &Pubkey,
        maker_authority: &Pubkey,
        nonce: u64,
    ) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::FillQuote { nonce }.data(),
            kiss::accounts::FillQuote {
                buyer: *buyer,
                config: self.config,
                maker: maker_pda(maker_authority),
                cover: cover_pda(maker_authority, nonce),
                buyer_usdc: *buyer_usdc,
                vault: self.vault,
                usdc_mint: self.mint,
                instructions: solana_instructions_sysvar::ID,
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    /// The honest fill: [Ed25519(maker, quote), fill_quote(nonce)], signed by the buyer.
    pub fn fill(&mut self, buyer: &User, maker: &Keypair, quote: &Quote) -> TxResult {
        let ixs = [
            ed25519_ix(maker, &encode(quote)),
            self.fill_ix(&buyer.key(), &buyer.usdc, &maker.pubkey(), quote.nonce),
        ];
        self.send(&ixs, &buyer.kp, &[])
    }

    /// Fills default terms and returns the cover's address.
    pub fn arm(&mut self, buyer: &User, maker: &Keypair, terms: &Terms) -> Pubkey {
        let quote = self.quote(&maker.pubkey(), &buyer.key(), terms);
        ok(self.fill(buyer, maker, &quote));
        cover_pda(&maker.pubkey(), terms.nonce)
    }

    pub fn put_price_update(&mut self, account: Account) -> Pubkey {
        let address = Pubkey::new_unique();
        self.svm.set_account(address, account).unwrap();
        address
    }

    pub fn update(&mut self, price: i64, conf: u64, publish_time: i64) -> Pubkey {
        self.put_price_update(price_update_account(
            price_message(price, conf, publish_time),
            VerificationLevel::Full,
        ))
    }

    pub fn prove_ix(
        &self,
        cover: &Pubkey,
        price_update: &Pubkey,
        buyer_usdc: &Pubkey,
    ) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::ProveTouch {}.data(),
            kiss::accounts::ProveTouch {
                cover: *cover,
                price_update: *price_update,
                config: self.config,
                vault: self.vault,
                buyer_usdc: *buyer_usdc,
                usdc_mint: self.mint,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
        )
    }

    /// Proves `cover` with `price_update`, paying into `buyer_usdc`, sent by a stranger.
    pub fn prove(
        &mut self,
        cover: &Pubkey,
        price_update: &Pubkey,
        buyer_usdc: &Pubkey,
    ) -> TxResult {
        let prover = self.admin.insecure_clone();
        let ix = self.prove_ix(cover, price_update, buyer_usdc);
        self.send(&[ix], &prover, &[])
    }

    pub fn settle_ix(&self, cover: &Pubkey, maker_authority: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::SettleExpired {}.data(),
            kiss::accounts::SettleExpired {
                cover: *cover,
                maker: maker_pda(maker_authority),
            }
            .to_account_metas(None),
        )
    }

    pub fn settle(&mut self, cover: &Pubkey) -> TxResult {
        let maker = self.cover_state(cover).maker;
        let ix = self.settle_ix(cover, &maker);
        let settler = self.admin.insecure_clone();
        self.send(&[ix], &settler, &[])
    }

    pub fn close_ix(&self, cover: &Pubkey, buyer: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            kiss::ID,
            &kiss::instruction::CloseCover {}.data(),
            kiss::accounts::CloseCover {
                buyer: *buyer,
                cover: *cover,
            }
            .to_account_metas(None),
        )
    }

    /// Closes `cover` signed by `signer`, with a stranger paying the fee so the signer's lamports
    /// change by exactly the rent.
    pub fn close(&mut self, cover: &Pubkey, signer: &Keypair) -> TxResult {
        let ix = self.close_ix(cover, &signer.pubkey());
        let payer = self.admin.insecure_clone();
        self.send(&[ix], &payer, &[signer])
    }

    pub fn lamports(&self, address: &Pubkey) -> u64 {
        self.svm.get_account(address).map_or(0, |a| a.lamports)
    }

    /// A maker with `free` deposited and 1,000 USDC to spare in its wallet.
    pub fn maker(&mut self, free: u64) -> User {
        let maker = self.user(free + 1_000 * USDC);
        if free > 0 {
            ok(self.deposit(&maker, free));
        }
        maker
    }
}

/// Distinct nonces without a `rand` dependency.
pub fn rand_nonce() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

pub fn discriminator_of<T: Discriminator>() -> Vec<u8> {
    T::DISCRIMINATOR.to_vec()
}

pub fn expect_state(env: &Env, cover: &Pubkey, status: kiss::state::CoverStatus) {
    assert_eq!(env.cover_state(cover).status, status);
}
