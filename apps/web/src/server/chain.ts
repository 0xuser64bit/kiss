// The server's connection to the cover cluster: SOLANA_RPC_URL (which may hold a provider key and
// never reaches a browser), else the public RPC.
import { Connection } from '@solana/web3.js';
import { PUBLIC_RPC_URL } from '@/lib/config';
import { SOLANA_RPC_URL } from './env';

export const chain = new Connection(SOLANA_RPC_URL ?? PUBLIC_RPC_URL, 'confirmed');
