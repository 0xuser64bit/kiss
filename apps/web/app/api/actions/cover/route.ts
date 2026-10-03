// A cover as a Solana Action (a Blink). /cover links map here through /actions.json, so a ticket
// link shared on X, or opened in dial.to or a Blink-aware wallet, becomes a button that buys it.
//   GET  ?market&side&trigger&window       the cover, the model's chance, payout buttons
//   POST ?…&payout {account}               the fill transaction from the makers' best signed quote
// The transaction is the web app's own (packages/sdk fillInstructions): the Ed25519 check of the
// signed quote, then fill_quote, so the program verifies the maker's signature on-chain.
import { askFor, DEFAULT_POLICY, premiumFor } from '@kiss/pricing';
import {
  associatedTokenAddress,
  coverPda,
  FEEDS,
  fetchChainTime,
  fetchConfig,
  fillInstructions,
  parseUsdc,
  type QuoteRequest,
  type QuoteResponse,
  toFixedPoint,
  verifyQuote,
} from '@kiss/sdk';
import { PublicKey, Transaction } from '@solana/web3.js';
import { CLUSTER, COVER_CLUSTER_LABEL, DEPLOYMENT, MAKER_URLS } from '@/lib/config';
import { percent, price, usdc } from '@/lib/format';
import { ACTION_HEADERS, actionJson, blinkCover } from '@/server/blink';
import { chain } from '@/server/chain';
import { logUpstreamError, WEB_TRUST_PROXY } from '@/server/env';
import { latestPrices } from '@/server/price';
import { throttle } from '@/server/throttle';

// Each POST asks every maker for a signed quote: per client a burst of 5 then one every 5 s.
const limits = throttle({
  perClient: { burst: 5, perSecond: 0.2 },
  global: { burst: 20, perSecond: 2 },
  maxInFlight: 8,
  trustProxy: WEB_TRUST_PROXY,
});
const PAYOUTS = ['10', '25', '100'];
const MONEY = CLUSTER === 'mainnet' ? 'USDC' : 'test USDC';

export function OPTIONS() {
  return new Response(null, { headers: ACTION_HEADERS });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  let cover: ReturnType<typeof blinkCover>;
  try {
    cover = blinkCover(url.searchParams, await latestPrices());
  } catch (e) {
    logUpstreamError('actions.cover', e);
    return actionJson({ message: 'The price service is unavailable; try again shortly.' }, 503);
  }
  const icon = `${url.origin}/api/actions/cover/icon?${url.searchParams}`;
  if ('error' in cover) {
    return actionJson({
      type: 'action',
      icon,
      title: 'Kiss: liquidation cover for Solana perps',
      description: cover.error,
      label: 'Unavailable',
      disabled: true,
    });
  }
  const side = cover.direction === 'down' ? 'at or below' : 'at or above';
  const about = (payout: string) =>
    usdc(premiumFor(parseUsdc(payout), askFor(cover.chance, DEFAULT_POLICY)));
  return actionJson({
    type: 'action',
    icon,
    title: `Cover ${cover.market}/USD ${side} $${price(Number(cover.trigger))} for ${cover.windowKey}`,
    description:
      `${percent(cover.chance)} chance that Pyth ${cover.market}/USD touches $${price(Number(cover.trigger))} in the next ${cover.windowKey} ` +
      `(model: σ ${Math.round(cover.sigma * 100)}%, no drift; spot $${price(cover.spot)}). ` +
      'Pick a payout: competing makers sign quotes, you buy the cheapest in one transaction, and the whole payout is escrowed on-chain. ' +
      `If Pyth touches the trigger, anyone can prove it and you are paid in that instruction. ${COVER_CLUSTER_LABEL === 'mainnet' ? '' : `On ${COVER_CLUSTER_LABEL}, in test USDC.`}`,
    label: 'Get covered',
    links: {
      actions: [
        ...PAYOUTS.map((p) => ({
          type: 'transaction',
          label: `${p} USDC for ≈ ${about(p)}`,
          href: `/api/actions/cover?${cover.query}&payout=${p}`,
        })),
        {
          type: 'transaction',
          label: 'Cover',
          href: `/api/actions/cover?${cover.query}&payout={payout}`,
          parameters: [
            {
              type: 'number',
              name: 'payout',
              label: `Payout in ${MONEY}`,
              required: true,
              min: 1,
              max: 1_000,
            },
          ],
        },
      ],
    },
  });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  let buyer: PublicKey;
  try {
    buyer = new PublicKey(((await request.json()) as { account?: string }).account ?? '');
  } catch {
    return actionJson({ message: 'The request needs the wallet’s account.' }, 400);
  }
  const release = limits.acquire(request.headers);
  if (!release)
    return actionJson({ message: 'Too many requests; try again in a few seconds.' }, 429);
  try {
    // The quote lives about 10 s from here, and the wallet still has to show it: read in parallel.
    const [prices, config, now] = await Promise.all([
      latestPrices(),
      fetchConfig(chain, DEPLOYMENT.programId),
      fetchChainTime(chain),
    ]);
    const cover = blinkCover(url.searchParams, prices);
    if ('error' in cover) return actionJson({ message: cover.error }, 422);
    let payout: bigint;
    try {
      payout = parseUsdc(cover.payout ?? '');
    } catch {
      return actionJson({ message: 'Choose a payout in USDC, up to six decimals.' }, 422);
    }
    if (!config || config.paused) {
      return actionJson({ message: `New covers are paused on ${COVER_CLUSTER_LABEL}.` }, 422);
    }
    if (payout < 1_000_000n || payout > config.maxPayout) {
      return actionJson(
        { message: `The payout must be 1 to ${usdc(config.maxPayout)} ${MONEY}.` },
        422,
      );
    }

    // The quote race, as the ticket runs it: every maker, each signed message decoded and checked
    // against the request, the cheapest signed premium wins. JSON premiums are never used.
    const quoteRequest: QuoteRequest = {
      buyer: buyer.toBase58(),
      feedId: FEEDS[`${cover.market}/USD`],
      direction: cover.direction,
      barrier: toFixedPoint(cover.trigger, -8).toString(),
      expo: -8,
      windowEnd: now + cover.windowSecs,
      payout: payout.toString(),
    };
    const answers = await Promise.all(
      MAKER_URLS.map(async (maker) => {
        try {
          const res = await fetch(`${maker}/quote`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(quoteRequest),
            signal: AbortSignal.timeout(3_000),
          });
          const body = (await res.json()) as QuoteResponse & { reason?: string };
          if (!res.ok) return { ok: false as const, reason: body.reason ?? `HTTP ${res.status}` };
          return await verifyQuote(body, quoteRequest, DEPLOYMENT, now);
        } catch {
          return { ok: false as const, reason: 'no answer' };
        }
      }),
    );
    const offers = answers
      .filter((a) => a.ok)
      .sort((a, b) => (a.quote.premium < b.quote.premium ? -1 : 1));
    const best = offers[0];
    if (!best) {
      const why = [...new Set(answers.map((a) => (a.ok ? '' : a.reason.replaceAll('_', ' '))))];
      return actionJson({ message: `No maker offered this cover: ${why.join('; ')}.` }, 422);
    }

    // What the wallet must hold: the premium, and SOL for the cover's rent and the fee.
    const ata = associatedTokenAddress(buyer, DEPLOYMENT.usdcMint);
    const [token, lamports, { blockhash, lastValidBlockHeight }] = await Promise.all([
      chain.getTokenAccountBalance(ata, 'confirmed').catch(() => null),
      chain.getBalance(buyer, 'confirmed'),
      chain.getLatestBlockhash('confirmed'),
    ]);
    const held = BigInt(token?.value.amount ?? '0');
    if (held < best.quote.premium) {
      return actionJson(
        {
          message: `The premium is ${usdc(best.quote.premium)} ${MONEY} and this wallet holds ${usdc(held)}. ${CLUSTER === 'mainnet' ? '' : `Get test USDC free at ${url.origin}/cover.`}`,
        },
        422,
      );
    }
    if (lamports < 3_000_000) {
      return actionJson(
        {
          message: `This wallet needs about 0.003 SOL on ${COVER_CLUSTER_LABEL} for the cover’s rent and the fee.`,
        },
        422,
      );
    }

    const tx = new Transaction({ feePayer: buyer, blockhash, lastValidBlockHeight }).add(
      ...fillInstructions({
        deployment: DEPLOYMENT,
        buyer,
        message: best.message,
        signature: best.signature,
      }),
    );
    const address = coverPda(DEPLOYMENT.programId, best.quote.maker, best.quote.nonce).toBase58();
    return actionJson({
      type: 'transaction',
      transaction: tx
        .serialize({ requireAllSignatures: false, verifySignatures: false })
        .toString('base64'),
      message: `Pay ${usdc(best.quote.premium)} ${MONEY} for ${usdc(payout)} ${MONEY} if Pyth ${cover.market}/USD touches $${price(Number(cover.trigger))} in the next ${cover.windowKey}. The quote is signed for this wallet and valid for a few seconds.`,
      links: {
        next: {
          type: 'inline',
          action: {
            type: 'completed',
            icon: `${url.origin}/api/actions/cover/icon?${cover.query}`,
            title: 'Cover armed',
            description: `${usdc(payout)} ${MONEY} is escrowed for you. Watch it, and its proof if it touches: ${url.origin}/covers/${address}`,
            label: 'Armed',
          },
        },
      },
    });
  } catch (e) {
    logUpstreamError('actions.cover', e);
    return actionJson(
      { message: 'Something failed upstream; nothing was charged. Try again.' },
      502,
    );
  } finally {
    release();
  }
}
