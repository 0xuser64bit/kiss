// The Hermes path (PROTOCOL.md §7): post the exact signed update that crossed, through the Pyth
// receiver in the flavour the program checks, then prove against the posted account in the same
// flow, and close the update account to reclaim its rent.
//
// Needs PYTH_API_KEY. Unverified on a live cluster until the owner provides the key (STATUS O-1);
// the receiver SDK's own API and program ids were checked against its source (RESEARCH.md §2).

import { createRequire } from 'node:module';
import type { Deployment } from '@kiss/sdk';
import type * as Receiver from '@pythnetwork/pyth-solana-receiver';
import type {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js';
import { proofInstructions } from './chain.ts';
import type { Watched } from './plan.ts';

// The package's ESM build deep-imports jito-ts without file extensions, which Node's ESM loader
// rejects; its CommonJS build resolves (with the jito-ts web3.js override in pnpm-workspace.yaml).
const {
  PRO_COMPATIBLE_PUSH_ORACLE_PROGRAM_ID,
  PRO_COMPATIBLE_RECEIVER_PROGRAM_ID,
  PRO_COMPATIBLE_WORMHOLE_PROGRAM_ID,
  PythSolanaReceiver,
} = createRequire(import.meta.url)('@pythnetwork/pyth-solana-receiver') as typeof Receiver;
type PythSolanaReceiver = Receiver.PythSolanaReceiver;

export function receiverFor(connection: Connection, keypair: Keypair): PythSolanaReceiver {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if ('version' in tx) tx.sign([keypair]);
    else tx.partialSign(keypair);
    return tx;
  };
  return new PythSolanaReceiver({
    connection,
    wallet: {
      publicKey: keypair.publicKey,
      payer: keypair,
      signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
      signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) =>
        txs.map(sign),
    } as ConstructorParameters<typeof PythSolanaReceiver>[0]['wallet'],
    receiverProgramId: PRO_COMPATIBLE_RECEIVER_PROGRAM_ID,
    wormholeProgramId: PRO_COMPATIBLE_WORMHOLE_PROGRAM_ID,
    pushOracleProgramId: PRO_COMPATIBLE_PUSH_ORACLE_PROGRAM_ID,
  });
}

/** Posts `updateData` (Hermes base64) and proves `covers` of `feedId` with it. */
export async function postAndProve(
  receiver: PythSolanaReceiver,
  connection: Connection,
  deployment: Deployment,
  keypair: Keypair,
  updateData: string[],
  feedId: string,
  covers: readonly Watched[],
  priorityMicroLamports: number,
): Promise<string[]> {
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates(updateData);
  await builder.addPriceConsumerInstructions(
    async (getPriceUpdateAccount: (id: string) => PublicKey) => {
      const account = getPriceUpdateAccount(feedId);
      const ixs = await proofInstructions(
        connection,
        deployment,
        keypair.publicKey,
        account,
        covers,
      );
      return ixs.map((instruction) => ({ instruction, signers: [] }));
    },
  );
  const txs = await builder.buildVersionedTransactions({
    computeUnitPriceMicroLamports: priorityMicroLamports,
  });
  return receiver.provider.sendAll(txs, { preflightCommitment: 'confirmed' });
}
