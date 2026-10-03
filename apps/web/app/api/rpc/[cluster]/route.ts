// POST /api/rpc/<cluster>: the same relay as /api/rpc. The cluster in the path is for extension
// wallets, which pick the chain to send on from the connection's URL (src/lib/config.ts).
export { POST } from '../route';
