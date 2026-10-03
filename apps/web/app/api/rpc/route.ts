// POST /api/rpc: the browser's JSON-RPC relayed to the cover cluster's keyed RPC (SOLANA_RPC_URL),
// so a provider key never reaches a browser (src/server/relay.ts). Off (404) without the key.
import { DEPLOYMENT } from '@/lib/config';
import { logUpstreamError, SOLANA_RPC_URL, WEB_TRUST_PROXY } from '@/server/env';
import { rpcRelay } from '@/server/relay';
import { throttle } from '@/server/throttle';

// A page polls about once a second: a client gets bursts of 40, then 8 a second. Everyone together
// gets 40 a second, which is dozens of open pages and still bounds what a script can cost the key.
export const POST = rpcRelay({
  url: SOLANA_RPC_URL,
  scans: DEPLOYMENT.programId.toBase58(),
  limits: throttle({
    perClient: { burst: 40, perSecond: 8 },
    global: { burst: 200, perSecond: 40 },
    maxInFlight: 64,
    trustProxy: WEB_TRUST_PROXY,
  }),
  log: (e) => logUpstreamError('rpc', e),
});
