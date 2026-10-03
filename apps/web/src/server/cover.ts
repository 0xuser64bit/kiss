// A cover read on the server, for its social card and its page's title.
import { type CoverAccount, fetchCover } from '@kiss/sdk';
import { Connection, PublicKey } from '@solana/web3.js';
import { DEPLOYMENT, PUBLIC_RPC_URL } from '@/lib/config';
import { SOLANA_RPC_URL } from './env';

const connection = new Connection(SOLANA_RPC_URL ?? PUBLIC_RPC_URL, 'confirmed');

/** The cover at `address`, or null when there is none, the address is malformed or the read fails. */
export async function readCover(address: string): Promise<CoverAccount | null> {
  try {
    return await fetchCover(connection, DEPLOYMENT.programId, new PublicKey(address));
  } catch {
    return null;
  }
}
