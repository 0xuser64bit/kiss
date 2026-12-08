// The maker's RFQ API (PROTOCOL.md §8): GET /health and POST /quote over node:http.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  type Deployment,
  encodeQuote,
  FEED_EXPO,
  formatUsdc,
  MIN_PAYOUT,
  normalizeFeedId,
  type PriceTick,
  type QuoteRequest,
  toBase64,
} from '@kiss/sdk';
import { type Ed25519Signer, forwardedClient, type Logger, rateLimiter } from '@kiss/sdk/node';
import { PublicKey } from '@solana/web3.js';
import { type CoverRequest, type Policy, priceCover } from './policy.ts';

const API_VERSION = '1';
const MAX_BODY_BYTES = 4_096;
const I64_MAX = (1n << 63n) - 1n;
const U64_MAX = (1n << 64n) - 1n;

export interface MakerDeps {
  name: string;
  signer: Ed25519Signer;
  deployment: Deployment;
  policy: Policy;
  ttlSecs: number;
  /** Latest price per normalized feed id. */
  price: (feedId: string) => PriceTick | undefined;
  /** σ for a cover of `tSeconds` on a feed; undefined for a feed this maker doesn't quote. */
  sigma: (feedId: string, tSeconds: number) => number | undefined;
  /** The maker's last-read free balance, or undefined before the first read. */
  free: () => bigint | undefined;
  /**
   * True when the free balance, start delay and clock offset come from a chain read too old to
   * trust (a failed or stalled RPC). The maker fails closed: /health 503 and quotes refuse, so it
   * never promises collateral it may not have or opens a window on a stale clock (ADR 0018 spirit).
   */
  chainStale?: () => boolean;
  priceSource: string;
  /**
   * The age of the last Hermes update in ms, when this maker streams Hermes: null before the
   * first update. Absent (with `priceSource: 'push-feed'`) when the maker runs keyless.
   */
  hermesAgeMs?: () => number | null;
  feeds: readonly string[];
  allowedOrigins: readonly string[];
  rateLimit: { burst: number; perSecond: number };
  trustProxy: boolean;
  log: Logger;
  /** The cluster's clock, unix seconds: quotes expire and windows open by it. */
  chainNow?: () => number;
  machineNow?: () => number;
  nonce?: () => bigint;
}

class BadRequest extends Error {}

function randomNonce(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return new DataView(bytes.buffer).getBigUint64(0, true);
}

function parseRequest(body: unknown): QuoteRequest & { parsed: CoverRequest; buyerKey: PublicKey } {
  if (typeof body !== 'object' || body === null) throw new BadRequest('body must be a JSON object');
  const b = body as Record<string, unknown>;
  const str = (k: string) => {
    if (typeof b[k] !== 'string') throw new BadRequest(`${k} must be a string`);
    return b[k] as string;
  };
  const int = (k: string) => {
    if (!Number.isSafeInteger(b[k])) throw new BadRequest(`${k} must be an integer`);
    return b[k] as number;
  };
  const decimalInteger = (k: string) => {
    const v = str(k);
    if (!/^[1-9]\d{0,18}$/.test(v) || BigInt(v) > I64_MAX) {
      throw new BadRequest(`${k} must be a positive integer string`);
    }
    return BigInt(v);
  };
  // Payouts are u64 on chain (barriers are i64): allow the full u64 range here and let the
  // policy's maxPayout and the program's bounds refuse what this maker won't quote.
  const u64Integer = (k: string) => {
    const v = str(k);
    if (!/^[1-9]\d{0,19}$/.test(v) || BigInt(v) > U64_MAX) {
      throw new BadRequest(`${k} must be a positive integer string`);
    }
    return BigInt(v);
  };
  let buyerKey: PublicKey;
  try {
    buyerKey = new PublicKey(str('buyer'));
  } catch {
    throw new BadRequest('buyer must be a base58 public key');
  }
  let feedId: string;
  try {
    feedId = normalizeFeedId(str('feedId'));
  } catch {
    throw new BadRequest('feedId must be 32 bytes of hex');
  }
  const direction = str('direction');
  if (direction !== 'down' && direction !== 'up')
    throw new BadRequest('direction must be down or up');
  const barrier = decimalInteger('barrier');
  const expo = int('expo');
  if (expo !== FEED_EXPO) throw new BadRequest(`expo must be ${FEED_EXPO}`);
  const windowEnd = int('windowEnd');
  const payout = u64Integer('payout');
  if (payout < MIN_PAYOUT) throw new BadRequest('payout must be at least 1 USDC (1000000)');
  return {
    buyer: buyerKey.toBase58(),
    buyerKey,
    feedId,
    direction,
    barrier: barrier.toString(),
    expo,
    windowEnd,
    payout: payout.toString(),
    parsed: { direction, barrier, expo, windowEnd, payout },
  };
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BadRequest('body larger than 4 KB');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createMakerServer(deps: MakerDeps): Server {
  const machineNow = deps.machineNow ?? (() => Math.floor(Date.now() / 1000));
  const chainNow = deps.chainNow ?? machineNow;
  const nonce = deps.nonce ?? randomNonce;
  const allow = rateLimiter({ ...deps.rateLimit, maxClients: 50_000 });
  const maker = deps.signer.publicKey.toBase58();
  // Collateral promised by quotes signed but not yet filled, keyed by nonce with the quote's expiry.
  // A quote can fill within its TTL, so the free balance read from chain (which excludes only armed
  // covers) overstates what is available: without this, many concurrent quotes each pass the free
  // check and all can fill, overcommitting the maker (SECURITY.md, aggregate new-cover exposure).
  const reserved = new Map<bigint, { collateral: bigint; until: number }>();
  const reservedNow = (now: number) => {
    let total = 0n;
    for (const [n, r] of reserved) {
      if (r.until < now) reserved.delete(n);
      else total += r.collateral;
    }
    return total;
  };

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const health = () => {
    const maxAgeMs = deps.policy.maxPriceAgeSecs * 1000;
    // Freshness is per feed: a slow push feed (ETH/USD's keyless one is ~255 s, RESEARCH.md §1)
    // must not answer 503 for a maker whose other markets quote fine. `priceAgeMs` stays the worst
    // feed's age for older clients; `feedPrices` names each feed and `staleFeeds` lists the ones
    // over the limit, so a client gates the market, not the maker.
    const machineSecs = machineNow();
    const feedPrices = deps.feeds.map((id) => {
      const t = deps.price(id);
      const age = t ? machineSecs * 1000 - t.publishTime * 1000 : Number.POSITIVE_INFINITY;
      return {
        feedId: id,
        priceAgeMs: Number.isFinite(age) ? Math.max(0, age) : null,
        ok: age <= maxAgeMs,
      };
    });
    const staleFeeds = feedPrices.filter((f) => !f.ok).map((f) => f.feedId);
    // The worst feed's age, a missing tick counting as infinitely old (kept for older clients).
    const worstAgeMs = feedPrices.reduce(
      (max, f) => Math.max(max, f.priceAgeMs ?? Number.POSITIVE_INFINITY),
      0,
    );
    const free = deps.free();
    const clockLagSecs = Math.max(0, machineNow() - chainNow());
    const chainStale = deps.chainStale?.() ?? false;
    // Collateral promised to quotes that haven't filled yet: the maker's real headroom is
    // free − reserved, which is what a client should read before sizing a quote.
    const reservedCollateral = reservedNow(chainNow());
    // Up while at least one advertised feed is fresh: the maker can still quote the others.
    const ok =
      staleFeeds.length < deps.feeds.length &&
      free !== undefined &&
      !chainStale &&
      clockLagSecs <= deps.policy.startDelaySecs;
    return {
      status: ok ? 200 : 503,
      body: {
        ok,
        maker,
        name: deps.name,
        feeds: deps.feeds,
        free: free === undefined ? null : formatUsdc(free),
        reserved: formatUsdc(reservedCollateral),
        available:
          free === undefined
            ? null
            : formatUsdc(free > reservedCollateral ? free - reservedCollateral : 0n),
        ...(deps.chainStale ? { chainStale } : {}),
        priceAgeMs: Number.isFinite(worstAgeMs) ? worstAgeMs : null,
        feedPrices,
        staleFeeds,
        priceSource: deps.priceSource,
        ...(deps.hermesAgeMs ? { hermesAgeMs: deps.hermesAgeMs() } : {}),
        clockLagSecs,
        version: API_VERSION,
      },
    };
  };

  return createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    // `*` lets any site ask: the API holds no credentials, and every quote is signed for the
    // wallet that asked. A list keeps it to the web app's own origins.
    const origin = req.headers.origin;
    if (origin && (deps.allowedOrigins.includes('*') || deps.allowedOrigins.includes(origin))) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
    }
    const url = new URL(req.url ?? '/', 'http://maker');
    try {
      if (req.method === 'OPTIONS') {
        res.setHeader('access-control-allow-methods', 'GET, POST');
        res.setHeader('access-control-allow-headers', 'content-type');
        res.setHeader('access-control-max-age', '600');
        res.writeHead(204).end();
        return;
      }
      if (url.pathname === '/health' && req.method === 'GET') {
        const { status, body } = health();
        send(res, status, body);
        return;
      }
      if (url.pathname !== '/quote' || req.method !== 'POST') {
        send(res, 404, { error: 'not_found' });
        return;
      }
      const client =
        (deps.trustProxy ? forwardedClient(req.headers['x-forwarded-for']) : undefined) ??
        req.socket.remoteAddress ??
        'unknown';
      if (!allow(client)) {
        send(res, 429, { error: 'rate_limited' });
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        throw e instanceof BadRequest ? e : new BadRequest('body must be JSON');
      }
      const request = parseRequest(body);
      const t = chainNow();
      // Available = on-chain free minus collateral already promised to unfilled quotes.
      const free = deps.free() ?? 0n;
      const available = free > reservedNow(t) ? free - reservedNow(t) : 0n;
      const result = priceCover(
        request.parsed,
        deps.price(request.feedId),
        deps.sigma(request.feedId, request.parsed.windowEnd - t),
        available,
        deps.policy,
        { chain: t, machine: machineNow(), stale: deps.chainStale?.() ?? false },
      );
      if (!result.ok) {
        deps.log.info('refused', { reason: result.reason, feed: request.feedId });
        if (result.reason === 'stale_price') send(res, 503, { error: 'stale_price' });
        else send(res, 409, { error: 'no_quote', reason: result.reason });
        return;
      }
      const { priced } = result;
      const quote = {
        programId: deps.deployment.programId,
        usdcMint: deps.deployment.usdcMint,
        maker: deps.signer.publicKey,
        buyer: request.buyerKey,
        feedId: request.feedId,
        direction: request.parsed.direction,
        barrier: request.parsed.barrier,
        expo: request.parsed.expo,
        windowEnd: request.parsed.windowEnd,
        payout: request.parsed.payout,
        premium: priced.premium,
        validUntil: t + deps.ttlSecs,
        nonce: nonce(),
      };
      const message = encodeQuote(quote);
      const signature = deps.signer.sign(message);
      // Reserve the collateral this quote commits for its TTL: it can fill any time until then.
      reserved.set(quote.nonce, {
        collateral: quote.payout - quote.premium,
        until: quote.validUntil,
      });
      deps.log.info('quoted', {
        buyer: request.buyer,
        feed: request.feedId,
        direction: quote.direction,
        barrier: quote.barrier,
        windowEnd: quote.windowEnd,
        payout: quote.payout,
        premium: quote.premium,
        nonce: quote.nonce,
        fair: priced.fair,
        sigma: priced.sigma,
      });
      send(res, 200, {
        message: toBase64(message),
        signature: toBase64(signature),
        maker,
        premium: priced.premium.toString(),
        validUntil: quote.validUntil,
        model: {
          spot: priced.spot.toFixed(8),
          sigma: priced.sigma,
          tSeconds: priced.tSeconds,
          fair: priced.fair,
          ask: priced.ask,
        },
      });
    } catch (e) {
      if (e instanceof BadRequest) {
        send(res, 400, { error: 'bad_request', detail: e.message });
        return;
      }
      deps.log.error('internal', { message: (e as Error).message });
      send(res, 500, { error: 'internal' });
    }
  });
}
