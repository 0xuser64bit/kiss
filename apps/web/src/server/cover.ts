// A cover read on the server, for its social card and its page's title.
import { type CoverAccount, fetchCover } from '@kiss/sdk';
import { PublicKey } from '@solana/web3.js';
import { DEPLOYMENT } from '@/lib/config';
import { chain } from './chain';

/** The cover at `address`, or null when there is none, the address is malformed or the read fails. */
export async function readCover(address: string): Promise<CoverAccount | null> {
  try {
    return await fetchCover(chain, DEPLOYMENT.programId, new PublicKey(address));
  } catch {
    return null;
  }
}
