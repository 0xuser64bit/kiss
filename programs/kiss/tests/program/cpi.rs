//! `fill_quote` must be a top-level instruction (PROTOCOL.md §6.3). Under CPI the instructions
//! sysvar's "current index" is the *top-level* instruction's, so "directly before this one" would
//! resolve against the outer transaction's list, not the CPI's. This test drives a real CPI with a
//! test-only native builtin, so the guard is exercised against the stack height the runtime
//! reports, not simulated in a unit test.

use std::cell::RefCell;

use anchor_lang::prelude::Pubkey;
use anchor_lang::solana_program::instruction::Instruction;
use anchor_lang::solana_program::program_error::ProgramError;
use kiss::errors::KissError;
// `solana_sbpf` is a re-export of `solana_program_runtime`, so naming only the latter keeps the
// dev-dependency list to one crate that is already in the tree through litesvm.
use solana_program_runtime::invoke_context::InvokeContext;
use solana_program_runtime::solana_sbpf::declare_builtin_function;
use solana_program_runtime::solana_sbpf::memory_region::MemoryMapping;

use crate::harness::*;

thread_local! {
    /// The instruction the relay invokes. The builtin entry point is a plain function with no user
    /// context, so the target is stashed for the duration of one `send`.
    static RELAY: RefCell<Option<Instruction>> = const { RefCell::new(None) };
}

declare_builtin_function!(
    CpiRelay,
    fn rust(
        invoke_context: &mut InvokeContext,
        _a: u64,
        _b: u64,
        _c: u64,
        _d: u64,
        _e: u64,
        _memory: &mut MemoryMapping,
    ) -> Result<u64, Box<dyn std::error::Error>> {
        // Invoke one stack level deeper, exactly like a program CPI: `get_stack_height()` inside
        // `fill_quote` becomes 2, so the top-level guard must reject it.
        let target = RELAY.with(|r| r.borrow_mut().take());
        let Some(ix) = target else {
            return Err(Box::new(ProgramError::InvalidInstructionData));
        };
        invoke_context
            .native_invoke(ix, &[])
            .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
        Ok(0)
    }
);

/// A program id for the test relay; it is only a builtin in the in-process SVM.
fn relay_id() -> Pubkey {
    Pubkey::new_from_array([0x42; 32])
}

/// `[Ed25519(real quote), relay]`, where the relay invokes the honest `fill_quote` one level deep.
/// The quote is genuine, so the only reason the fill can fail is the top-level guard.
#[test]
fn fill_quote_rejects_a_cross_program_invocation() {
    let mut env = Env::new();
    env.svm.add_builtin(relay_id(), CpiRelay::vm);
    // LiteSVM caches the builtin under its program id but leaves the account owned by `bpf_loader`,
    // which the runtime resolves back to `bpf_loader` and misses in the cache. Own it by
    // `native_loader` so the runtime resolves the builtin id to the relay's own id.
    {
        let mut account = env.svm.get_account(&relay_id()).expect("relay account");
        account.owner = solana_sdk_ids::native_loader::id();
        env.svm.set_account(relay_id(), account).expect("own relay");
    }

    let maker = env.maker(500 * USDC);
    let buyer = env.user(100 * USDC);
    let terms = env.terms();
    let quote = env.quote(&maker.key(), &buyer.key(), &terms);
    let fill = env.fill_ix(&buyer.key(), &buyer.usdc, &maker.key(), quote.nonce);
    let ed25519 = ed25519_ix(&maker.kp, &encode(&quote));

    // The relay carries no data of its own; it re-invokes the stashed `fill_quote` by value. A CPI
    // requires the callee program's account in the caller's account list, so kiss's id is appended.
    let mut accounts = fill.accounts.clone();
    accounts.push(anchor_lang::solana_program::instruction::AccountMeta {
        pubkey: kiss::ID,
        is_signer: false,
        is_writable: false,
    });
    let relay = Instruction {
        program_id: relay_id(),
        accounts,
        data: vec![],
    };
    RELAY.with(|r| *r.borrow_mut() = Some(fill));

    let buyer_kp = buyer.kp.insecure_clone();
    let result = env.send(&[ed25519, relay], &buyer_kp, &[]);
    expect_kiss(&result, KissError::FillNotTopLevel);

    // Nothing moved: no cover was created and the buyer's USDC is untouched.
    assert!(!env.exists(&cover_pda(&maker.key(), terms.nonce)));
    assert_eq!(env.balance(&buyer.usdc), 100 * USDC);
}
