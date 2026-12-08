'use client';

import { askFor, DEFAULT_POLICY, premiumFor, touchProbability, triggerFor } from '@kiss/pricing';
import {
  associatedTokenAddress,
  type ConfigAccount,
  confirmSignature,
  coverPda,
  decodeTokenAccount,
  FEEDS,
  fetchConfig,
  fillInstructions,
  findKissError,
  formatUsdc,
  parseUsdc,
  type QuoteRequest,
  type QuoteResponse,
  toFixedPoint,
  type VerifiedQuote,
  verifyQuote,
} from '@kiss/sdk';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, Transaction } from '@solana/web3.js';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Availability, buyingAvailability, type ProgramState } from '@/lib/availability';
import {
  CLUSTER,
  DEPLOYMENT,
  explorerUrl,
  MAKER_PAYOUT_CAP_USDC,
  MAKER_URLS,
  READOUT_SIGMA,
} from '@/lib/config';
import {
  loadMakerHealth,
  loadPositions,
  loadPrices,
  MARKETS,
  type Market,
  type Position,
  type Spot,
} from '@/lib/data';
import { confidence, distance, hostOf, percent, price, short, usdc } from '@/lib/format';
import { useChainNow, usePoll, useUsdcBalance } from '@/lib/hooks';
import { payoutChoices } from '@/lib/payout';
import { type PriceReference, priceReference } from '@/lib/price-reference';
import { type CoverRecipe, coverRecipes } from '@/lib/recipes';
import { readConnection } from '@/lib/rpc';
import { choseTerms, type Terms, WINDOWS, type WindowKey } from '@/lib/terms';
import { KissLoader, KissMark } from './Brand';
import styles from './CoverTicket.module.css';
import { ArrowIcon, CheckIcon, CopyIcon, ExternalIcon } from './Icons';
import { Ladder } from './Ladder';
import { LatestTouch } from './LatestTouch';
import { Segmented } from './Segmented';
import { ServiceStatus } from './ServiceStatus';

type Mode = 'position' | 'manual';

interface Offer {
  url: string;
  name: string;
  result: 'ok' | 'refused' | 'unavailable' | 'invalid';
  detail: string;
  verified?: VerifiedQuote & { ok: true };
  sigma?: number;
  /** The chain time the offer arrived, for its validity bar. */
  received: number;
}

type Purchase =
  | { state: 'idle' }
  | { state: 'checking' | 'signing' | 'confirming'; maker: string }
  | { state: 'done'; signature: string; cover: string; premium: bigint; payout: bigint }
  | { state: 'failed'; message: string };

const REFUSALS: Record<string, string> = {
  unsupported_feed: 'has no live price for this market',
  barrier_crossed: 'the trigger is already crossed',
  too_close: 'the trigger is too close to spot',
  window_out_of_range: 'the window is outside its range',
  payout_too_large: 'the payout is above its limit',
  prob_too_high: 'the chance of touching is too high to quote',
  wide_confidence: 'the price is too uncertain right now',
  clock_lag: 'the cluster clock is running behind, so it isn’t quoting',
  insufficient_capital: 'it lacks the capital for this payout',
};

const BUY_STEPS = {
  checking: { progress: 0.2, text: 'Checking your USDC balance' },
  signing: { progress: 0.45, text: 'Approve the transaction in your wallet' },
  confirming: { progress: 0.75, text: `Confirming on ${CLUSTER}` },
} as const;

/** Rounds a trigger to cents on the side that keeps the buffer. */
function roundTrigger(value: number, direction: 'down' | 'up'): string {
  const cents = direction === 'down' ? Math.ceil(value * 100) : Math.floor(value * 100);
  return (cents / 100).toFixed(2);
}

function explainFailure(error: unknown, logs: readonly string[] = []): string {
  const message = (error as Error)?.message ?? String(error);
  if (/reject|declin|denied|cancel/i.test(message))
    return 'You declined in your wallet. Nothing was sent.';
  const kiss = findKissError((error as { error?: unknown })?.error ?? error, [
    ...logs,
    ...((error as { logs?: string[] })?.logs ?? []),
    message,
  ]);
  switch (kiss?.name) {
    case 'QuoteExpired':
      return 'The offer expired before the transaction landed. Ask for quotes again.';
    case 'InsufficientFree':
      return 'The maker no longer has the capital for this offer. Ask again for fresh quotes.';
    case 'Paused':
      return 'Fills are paused by the admin. Existing covers are unaffected.';
    case 'MissingEd25519Instruction':
    case 'InvalidEd25519Instruction':
      return 'Your wallet changed the transaction around the signed offer, so Kiss refused it. Try another wallet.';
    case 'WindowTooShort':
      return 'The window closes too soon after the start delay. Choose a longer window.';
    default:
      if (kiss) return `The program refused the fill: ${kiss.message}.`;
  }
  if (/insufficient (funds|lamports)|0x1\b/i.test(message)) {
    return 'The wallet does not hold enough USDC or SOL for this cover.';
  }
  if (/expired before it was confirmed/.test(message)) {
    return 'The network never confirmed the transaction, so nothing was charged. Ask for quotes again.';
  }
  if (/\b429\b|too many requests/i.test(message)) {
    return `The ${CLUSTER} RPC is busy. Nothing was charged; try again in a few seconds.`;
  }
  return `The transaction failed: ${message}`;
}

export function CoverTicket({ initial = {} }: { initial?: Terms }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const walletKey = wallet.publicKey?.toBase58();
  const now = useChainNow();

  const prices = usePoll(loadPrices, 2_000, 'prices');
  // Positions are public: read the connected wallet's, or any wallet a visitor names.
  const [lookup, setLookup] = useState<string | undefined>(initial.wallet);
  const [hl, setHl] = useState('');
  const positionsOf = lookup ?? walletKey;
  const positions = usePoll(
    positionsOf ? () => loadPositions(positionsOf, hl || undefined) : null,
    30_000,
    `positions:${positionsOf}:${hl}`,
  );
  const config = usePoll<ConfigAccount | null>(
    () => fetchConfig(readConnection, DEPLOYMENT.programId),
    60_000,
    'config',
  );
  const health = usePoll(() => loadMakerHealth(MAKER_URLS), 30_000, 'makers');
  const balance = useUsdcBalance(wallet.publicKey);

  // Terms from a link win over the position the wallet holds: the visitor chose them. A link
  // that only names a wallet to read still lets that wallet's first position fill the ticket.
  const linked = useRef(choseTerms(initial));
  const [mode, setMode] = useState<Mode>('manual');
  const [positionAddress, setPositionAddress] = useState<string>();
  const [market, setMarket] = useState<Market>(initial.market ?? 'SOL');
  const [direction, setDirection] = useState<'down' | 'up'>(initial.direction ?? 'down');
  const [triggerInput, setTriggerInput] = useState(initial.trigger ?? '');
  const [windowKey, setWindowKey] = useState<WindowKey>(initial.windowKey ?? '24 h');
  const [payoutInput, setPayoutInput] = useState(initial.payout ?? '100');
  const [offers, setOffers] = useState<Offer[]>();
  const [asking, setAsking] = useState<{ answered: number; total: number } | null>(null);
  const [purchase, setPurchase] = useState<Purchase>({ state: 'idle' });
  const buying = useRef(false);
  const autoAsk = useRef(false);

  const position = positions.data?.positions.find((p) => p.address === positionAddress);
  const spot = prices.data?.[market];
  const sigma = READOUT_SIGMA[market];
  const windowSecs = WINDOWS[windowKey];

  // Switch to the trader's position as soon as one is known, unless a link chose the terms. Only
  // a position with a liquidation price can prefill a trigger; one without stays unselected.
  useEffect(() => {
    const first = positions.data?.positions.find((p) => p.liquidation !== null);
    if (first && positionAddress === undefined && !linked.current) {
      setMode('position');
      setPositionAddress(first.address);
    }
  }, [positions.data, positionAddress]);

  // A position fixes the market, the direction and a trigger just before its liquidation price.
  // Only the position's own terms retrigger this: polling returns a new object every 30 s, and
  // reacting to that would overwrite a trigger the visitor had since edited.
  const liquidation =
    position && position.liquidation !== null ? Number(position.liquidation) / 1e6 : undefined;
  const positionSide = position?.side;
  const positionMarket = position?.market;
  useEffect(() => {
    if (mode !== 'position' || liquidation === undefined || !positionSide || !positionMarket)
      return;
    const { barrier, direction: d } = triggerFor(liquidation, positionSide);
    setMarket(positionMarket);
    setDirection(d);
    setTriggerInput(roundTrigger(barrier, d));
  }, [mode, positionAddress, liquidation, positionSide, positionMarket]);

  // A manual cover starts 5% away from spot on the chosen side.
  useEffect(() => {
    if (mode === 'manual' && triggerInput === '' && spot) {
      setTriggerInput(roundTrigger(spot.price * (direction === 'down' ? 0.95 : 1.05), direction));
    }
  }, [mode, triggerInput, spot, direction]);

  const trigger = Number(triggerInput);
  const triggerValid =
    triggerInput !== '' &&
    Number.isFinite(trigger) &&
    trigger > 0 &&
    /^\d+(\.\d{1,2})?$/.test(triggerInput);
  const crossed =
    spot && triggerValid
      ? direction === 'down'
        ? spot.price <= trigger
        : spot.price >= trigger
      : false;
  let payoutUnits: bigint | undefined;
  try {
    payoutUnits = parseUsdc(payoutInput);
  } catch {
    payoutUnits = undefined;
  }
  const payout = payoutChoices(config.data?.maxPayout, MAKER_PAYOUT_CAP_USDC);
  const priceRefFor = (o: Offer): PriceReference | undefined => {
    if (!o.verified || !spot) return undefined;
    const q = o.verified.quote;
    return priceReference({
      spot: spot.price,
      barrier: Number(q.barrier) * 10 ** q.expo,
      sigma: o.sigma ?? sigma,
      seconds: Math.max(1, q.windowEnd - now),
      direction: q.direction,
      payout: q.payout,
      premium: q.premium,
    });
  };
  const payoutError =
    payoutUnits === undefined
      ? 'Enter an amount in USDC, up to six decimals.'
      : payoutUnits < 1_000_000n
        ? 'The smallest payout is 1 USDC.'
        : payout.max !== undefined && payoutUnits > payout.max
          ? `The largest payout here is ${usdc(payout.max)} USDC.`
          : undefined;

  const chanceAt = (secs: number) =>
    spot && triggerValid && !crossed
      ? touchProbability(spot.price, trigger, sigma, secs, direction)
      : undefined;
  const chance = chanceAt(windowSecs);
  const indicativeFor = (p: number | undefined) =>
    p !== undefined && payoutUnits && !payoutError
      ? premiumFor(payoutUnits, askFor(p, DEFAULT_POLICY))
      : undefined;

  // Anything that changes the request retires the offers: the effect runs on exactly the inputs a
  // quote is signed over, though it reads none of them. `terms` also retires answers still in
  // flight, so an offer never shows beside terms it wasn't signed for.
  const terms = useRef(0);
  useEffect(() => {
    terms.current += 1;
    setOffers(undefined);
    setAsking(null);
    setPurchase((p) => (p.state === 'failed' ? { state: 'idle' } : p));
  }, [market, direction, triggerInput, windowKey, payoutInput, walletKey]);

  // Makers by URL (for refusals and timeouts) and by key (for signed offers), from their /health.
  const names = useMemo(() => {
    const out = new Map<string, string>();
    for (const h of health.data ?? []) {
      if (!h.name) continue;
      out.set(h.url, `Maker ${h.name}`);
      if (h.maker) out.set(h.maker, `Maker ${h.name}`);
    }
    return out;
  }, [health.data]);

  // Quotes are verified, and premiums paid, against this build's mint: one that differs from the
  // deployment's own Config would fail every fill, so nothing is offered for sale.
  // A read that failed is "unreachable", never "missing": only a read that found no Config is.
  const programState: ProgramState =
    config.data === undefined
      ? config.error
        ? 'unreachable'
        : 'loading'
      : config.data === null
        ? 'missing'
        : !config.data.usdcMint.equals(DEPLOYMENT.usdcMint)
          ? 'misconfigured'
          : config.data.paused
            ? 'paused'
            : 'ready';
  const startDelay = config.data?.startDelaySecs;
  const availability = buyingAvailability(
    health.data,
    programState,
    health.loading,
    FEEDS[`${market}/USD`],
  );
  const recipes = coverRecipes({
    market,
    side: direction === 'down' ? 'long' : 'short',
    spot: spot?.price ?? 0,
    liquidation,
    payout: payoutError ? '100' : payoutInput,
  });

  const canAsk =
    availability.canBuy &&
    Boolean(spot) &&
    triggerValid &&
    !crossed &&
    !payoutError &&
    MAKER_URLS.length > 0;

  const ask = useCallback(async () => {
    if (buying.current) return;
    if (!wallet.publicKey) {
      window.dispatchEvent(new Event('kiss:connect'));
      return;
    }
    if (!canAsk || payoutUnits === undefined) return;
    setAsking({ answered: 0, total: MAKER_URLS.length });
    setOffers(undefined);
    setPurchase({ state: 'idle' });
    const asked = ++terms.current;
    const request: QuoteRequest = {
      buyer: wallet.publicKey.toBase58(),
      feedId: FEEDS[`${market}/USD`],
      direction,
      barrier: toFixedPoint(triggerInput, -8).toString(),
      expo: -8,
      windowEnd: now + windowSecs,
      payout: payoutUnits.toString(),
    };
    const quoteFrom = async (url: string): Promise<Offer> => {
      const fallbackName = names.get(url) ?? hostOf(url);
      try {
        const res = await fetch(`${url}/quote`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(1_500),
        });
        const body = (await res.json()) as QuoteResponse & { error?: string; reason?: string };
        if (res.status === 409) {
          return {
            url,
            name: fallbackName,
            result: 'refused',
            detail: REFUSALS[body.reason ?? ''] ?? body.reason ?? 'no offer',
            received: now,
          };
        }
        if (!res.ok) {
          return {
            url,
            name: fallbackName,
            result: 'unavailable',
            detail: res.status === 503 ? 'its price is stale' : `HTTP ${res.status}`,
            received: now,
          };
        }
        const verified = await verifyQuote(body, request, DEPLOYMENT, now);
        const name = names.get(body.maker) ?? `Maker ${short(body.maker)}`;
        if (!verified.ok)
          return {
            url,
            name,
            result: 'invalid',
            detail: `rejected: ${verified.reason}`,
            received: now,
          };
        return {
          url,
          name,
          result: 'ok',
          detail: '',
          verified,
          sigma: body.model?.sigma,
          received: now,
        };
      } catch {
        return {
          url,
          name: fallbackName,
          result: 'unavailable',
          detail: 'did not answer in time',
          received: now,
        };
      }
    };
    const results = await Promise.all(
      MAKER_URLS.map(async (url) => {
        const offer = await quoteFrom(url);
        if (asked === terms.current) setAsking((a) => (a ? { ...a, answered: a.answered + 1 } : a));
        return offer;
      }),
    );
    if (asked !== terms.current) return;
    setAsking(null);
    results.sort((a, b) => {
      if (a.verified && b.verified)
        return a.verified.quote.premium < b.verified.quote.premium ? -1 : 1;
      return a.verified ? -1 : b.verified ? 1 : 0;
    });
    setOffers(results);
  }, [
    wallet.publicKey,
    canAsk,
    payoutUnits,
    market,
    direction,
    triggerInput,
    now,
    windowSecs,
    names,
  ]);

  // A recipe fills the ticket, then asks once the new terms have landed in state.
  const applyRecipe = (recipe: CoverRecipe) => {
    linked.current = true;
    setMode(liquidation === undefined ? 'manual' : 'position');
    setMarket(recipe.market);
    setDirection(recipe.direction);
    setTriggerInput(recipe.trigger.toFixed(2));
    setWindowKey(recipe.windowKey);
    setPayoutInput(recipe.payout);
    setPurchase({ state: 'idle' });
    autoAsk.current = true;
  };

  useEffect(() => {
    if (!autoAsk.current || !walletKey || !canAsk) return;
    autoAsk.current = false;
    void ask();
  }, [ask, canAsk, walletKey]);

  const buy = useCallback(
    async (offer: Offer) => {
      const verified = offer.verified;
      if (buying.current || !verified || !wallet.publicKey || !wallet.sendTransaction) return;
      buying.current = true;
      const { quote, message, signature } = verified;
      try {
        setPurchase({ state: 'checking', maker: offer.name });
        const ata = associatedTokenAddress(wallet.publicKey, DEPLOYMENT.usdcMint);
        const info = await connection.getAccountInfo(ata, 'confirmed');
        const held = info ? decodeTokenAccount(info.data).amount : 0n;
        if (held < quote.premium) {
          setPurchase({
            state: 'failed',
            message: `This wallet holds ${usdc(held)} USDC on ${CLUSTER}; the premium is ${usdc(quote.premium)}.`,
          });
          return;
        }
        setPurchase({ state: 'signing', maker: offer.name });
        const { blockhash, lastValidBlockHeight } =
          await connection.getLatestBlockhash('confirmed');
        const tx = new Transaction({
          feePayer: wallet.publicKey,
          blockhash,
          lastValidBlockHeight,
        }).add(
          ...fillInstructions({
            deployment: DEPLOYMENT,
            buyer: wallet.publicKey,
            message,
            signature,
          }),
        );
        const sent = await wallet.sendTransaction(tx, connection);
        setPurchase({ state: 'confirming', maker: offer.name });
        // Confirmed by polling the signature's status over HTTP, never by a WebSocket: a blocked
        // or throttled socket left web3.js waiting out the blockhash and reporting "expired"
        // for a fill that had landed.
        try {
          await confirmSignature(connection, sent, lastValidBlockHeight);
        } catch (e) {
          if ((e as { error?: unknown }).error) {
            const status = await connection
              .getTransaction(sent, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
              .catch(() => null);
            throw Object.assign(e as Error, { logs: status?.meta?.logMessages ?? [] });
          }
          throw e;
        }
        const cover = coverPda(DEPLOYMENT.programId, quote.maker, quote.nonce).toBase58();
        setPurchase({
          state: 'done',
          signature: sent,
          cover,
          premium: quote.premium,
          payout: quote.payout,
        });
        setOffers(undefined);
        balance.refresh();
      } catch (e) {
        setPurchase({ state: 'failed', message: explainFailure(e) });
      } finally {
        buying.current = false;
      }
    },
    [connection, wallet, balance.refresh],
  );

  // A cover a visitor can watch resolve: a 0.15% move inside ten minutes touches more often than
  // not, and the keeper proves it within seconds. Test clusters only; it's test money.
  const demo = () => {
    if (!spot) return;
    linked.current = true;
    setMode('manual');
    setDirection('down');
    setTriggerInput(roundTrigger(spot.price * 0.9985, 'down'));
    setWindowKey('10 m');
    setPayoutInput('10');
  };

  const pickMarket = (m: Market) => {
    if (m === market && mode === 'manual') return;
    linked.current = true;
    setMode('manual');
    setMarket(m);
    setTriggerInput('');
  };

  return (
    <div className={`frame page ${styles.page}`}>
      <ProgramNotice state={programState} error={config.error} />
      <ServiceStatus availability={availability} />
      <div className={styles.top}>
        <MarketTabs
          value={market}
          prices={prices.data}
          now={now}
          locked={mode === 'position' && Boolean(position)}
          onChange={pickMarket}
        />
        <LatestTouch />
      </div>

      <div className={styles.desk}>
        <section className={`card ${styles.ticket}`} aria-labelledby="ticket-title">
          <header className={styles.readout}>
            <h1 id="ticket-title" className={styles.sentence}>
              {chance !== undefined && spot ? (
                <>
                  <span className={styles.figure}>{percent(chance)}</span> chance {market} touches{' '}
                  <span className="mono">${price(trigger)}</span> in the next {windowKey}
                </>
              ) : crossed ? (
                <>
                  The trigger is already crossed: {market} is at ${price(spot?.price ?? 0)}.
                </>
              ) : (
                <>Set a kiss at your liquidation price.</>
              )}
            </h1>
            <p className="source">
              Model: σ {Math.round(sigma * 100)}%, no drift. A chance, not a forecast.
            </p>
          </header>

          {spot && triggerValid ? (
            <fieldset className={styles.recipes}>
              <legend className="visually-hidden">Quick covers</legend>
              {recipes.map((recipe) => (
                <button
                  key={recipe.id}
                  type="button"
                  className={styles.recipe}
                  onClick={() => applyRecipe(recipe)}
                >
                  <b>{recipe.label}</b>
                  <span className="mono">{recipe.detail}</span>
                </button>
              ))}
              <span className={styles.recipeNote}>
                Uses {liquidation ? 'your liquidation price' : 'this trigger'} · you approve the
                quote
              </span>
            </fieldset>
          ) : null}

          {CLUSTER !== 'mainnet' ? (
            <button type="button" className={styles.demo} disabled={!spot} onClick={demo}>
              <KissMark size={18} />
              <span>
                <b>Watch one pay out:</b> a 0.15% dip inside 10 minutes usually touches, and the
                keeper proves it while you watch
              </span>
              <ArrowIcon />
            </button>
          ) : null}

          <div className={styles.block}>
            <Segmented
              name="source"
              legend="What to cover"
              showLegend
              value={mode}
              options={[
                { value: 'position', label: 'My position' },
                { value: 'manual', label: 'A trigger I choose' },
              ]}
              onChange={(m) => {
                setMode(m);
                // An explicit choice wins over the first position the poll finds; choosing the
                // position mode again lets it fill from the first one.
                linked.current = m === 'manual';
                if (m === 'manual') setTriggerInput('');
              }}
            />
            {mode === 'position' ? (
              <PositionPicker
                connected={Boolean(walletKey)}
                viewing={lookup}
                loading={positions.loading}
                error={positions.error}
                positions={positions.data?.positions}
                degraded={positions.data?.degraded ?? []}
                hyperliquid={hl}
                onHyperliquid={setHl}
                selected={positionAddress}
                onSelect={setPositionAddress}
                onLookup={(wallet) => {
                  setLookup(wallet);
                  setPositionAddress(undefined);
                  linked.current = false;
                }}
              />
            ) : (
              <Segmented
                name="side"
                legend="Side"
                value={direction}
                options={[
                  { value: 'down', label: 'Long: cover a fall' },
                  { value: 'up', label: 'Short: cover a rise' },
                ]}
                onChange={(d) => {
                  setDirection(d);
                  setTriggerInput('');
                }}
              />
            )}
          </div>

          <div className={styles.block}>
            <label className="label" htmlFor="trigger">
              Trigger price
            </label>
            <div className={styles.inputRow}>
              <span className={styles.prefix}>$</span>
              <input
                id="trigger"
                className="input"
                inputMode="decimal"
                autoComplete="off"
                value={triggerInput}
                aria-invalid={Boolean(triggerInput) && (!triggerValid || crossed)}
                aria-describedby="trigger-hint"
                onChange={(e) => {
                  if (mode === 'manual') linked.current = true;
                  setTriggerInput(e.target.value.trim());
                }}
              />
              {spot && triggerValid ? (
                <span className={styles.suffix} data-crossed={crossed || undefined}>
                  {distance(spot.price, trigger)}
                </span>
              ) : null}
            </div>
            <p id="trigger-hint" className="hint">
              {!triggerValid && triggerInput
                ? 'A price in dollars, up to two decimals.'
                : crossed
                  ? `Already crossed: pick a rung ${direction === 'down' ? 'below' : 'above'} spot.`
                  : triggerValid
                    ? `Pays if Pyth ${market}/USD prints ${direction === 'down' ? 'at or below' : 'at or above'} it inside the window.`
                    : 'Pick a rung on the ladder, or type a price.'}
              {mode === 'position' && position
                ? ` Set 0.5% before ${lookup ? 'this position’s' : 'your'} liquidation price, because the venue liquidates on its own oracle, not Pyth.`
                : ''}
            </p>
          </div>

          <WindowTiles
            value={windowKey}
            onChange={setWindowKey}
            chanceAt={chanceAt}
            indicativeFor={indicativeFor}
            startDelay={startDelay}
          />

          <div className={styles.block}>
            <label className="label" htmlFor="payout">
              Payout if touched
            </label>
            <div className={styles.inputRow}>
              <input
                id="payout"
                className="input"
                inputMode="decimal"
                autoComplete="off"
                value={payoutInput}
                aria-invalid={Boolean(payoutError)}
                aria-describedby={payoutError ? 'payout-hint' : undefined}
                onChange={(e) => setPayoutInput(e.target.value.trim())}
              />
              <span className={styles.suffix}>USDC</span>
            </div>
            <div className={styles.presets}>
              {mode === 'position' && position ? (
                // What a liquidation would take: Jupiter's collateral is USD at 6 decimals, USDC's scale.
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setPayoutInput(formatUsdc(BigInt(position.collateralUsd)))}
                >
                  {lookup ? 'Its' : 'My'} collateral, {usdc(BigInt(position.collateralUsd))}
                </button>
              ) : null}
              {payout.presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={payoutInput === p.replace(/,/g, '')}
                  onClick={() => setPayoutInput(p.replace(/,/g, ''))}
                >
                  {p}
                </button>
              ))}
            </div>
            {payout.note ? <p className="hint">{payout.note}</p> : null}
            {payoutError ? (
              <p id="payout-hint" className="hint">
                {payoutError}
              </p>
            ) : null}
          </div>

          <div className={styles.action}>
            <ActionZone
              connected={Boolean(walletKey)}
              canAsk={canAsk}
              availability={availability}
              priceRefFor={priceRefFor}
              loadingProgram={programState === 'loading'}
              asking={asking}
              offers={offers}
              purchase={purchase}
              now={now}
              indicative={indicativeFor(chance)}
              payout={payoutUnits && !payoutError ? payoutUnits : undefined}
              onAsk={() => void ask()}
              onBuy={(o) => void buy(o)}
              onReset={() => setPurchase({ state: 'idle' })}
            />
            {walletKey ? (
              <WalletStrip
                wallet={walletKey}
                balance={balance.data}
                needed={indicativeFor(chance)}
                onFunded={balance.refresh}
              />
            ) : null}
            {triggerValid && !crossed && !payoutError ? (
              <ShareTerms
                query={new URLSearchParams({
                  market,
                  side: direction,
                  trigger: triggerInput,
                  window: windowKey.replace(' ', ''),
                  payout: payoutInput,
                }).toString()}
              />
            ) : null}
          </div>
        </section>

        <section className={`card ${styles.ladderCard}`} aria-labelledby="ladder-title">
          <h2 id="ladder-title" className="visually-hidden">
            Price ladder
          </h2>
          {prices.error && !spot ? (
            <p className="notice" data-tone="warn">
              <strong>No live price.</strong> {prices.error} Kiss retries every few seconds.
            </p>
          ) : null}
          <Ladder
            symbol={`${market}/USD`}
            spot={spot?.price}
            trigger={triggerValid ? trigger : undefined}
            direction={direction}
            directionLocked={mode === 'position'}
            liquidation={position ? Number(position.liquidation) / 1e6 : undefined}
            entry={position ? Number(position.entry) / 1e6 : undefined}
            sigma={sigma}
            windowSecs={windowSecs}
            windowLabel={windowKey}
            onPick={(p, d) => {
              linked.current = true;
              setDirection(d);
              setTriggerInput(p.toFixed(2));
            }}
          />
          <p className={`source ${styles.ladderNote}`}>
            Chances: model, σ {Math.round(sigma * 100)}%, no drift, from the live Pyth price. Pick a
            rung, or use the arrow keys, to move the trigger.
          </p>
        </section>
      </div>
    </div>
  );
}

/** The markets as tickers: the live Pyth price on each, the selected one marked. */
function MarketTabs(props: {
  value: Market;
  prices: Record<Market, Spot | undefined> | undefined;
  now: number;
  locked: boolean;
  onChange: (m: Market) => void;
}) {
  return (
    <fieldset className={styles.markets}>
      <legend className="visually-hidden">Market</legend>
      {MARKETS.map((m) => {
        const s = props.prices?.[m];
        return (
          <label key={m} className={styles.market}>
            <input
              type="radio"
              name="market"
              value={m}
              checked={props.value === m}
              onChange={() => props.onChange(m)}
            />
            <span className={styles.marketName}>{m}/USD</span>
            <span className={`mono ${styles.marketPrice}`}>
              {s ? (
                `$${price(s.price)}`
              ) : (
                <span className="skeleton" style={{ width: 96, height: 22 }} />
              )}
            </span>
            <span className={styles.marketMeta}>
              {s
                ? `Pyth ${s.source === 'hermes' ? 'Hermes' : 'push feed'} · ${Math.max(0, props.now - s.publishTime)}s · ± ${confidence(s.conf)}`
                : 'Pyth'}
            </span>
          </label>
        );
      })}
      {props.locked ? <span className={styles.marketsNote}>Set by the position</span> : null}
    </fieldset>
  );
}

/** The window, as four tiles that each carry the model's chance and premium for that window. */
function WindowTiles(props: {
  value: WindowKey;
  onChange: (w: WindowKey) => void;
  chanceAt: (secs: number) => number | undefined;
  indicativeFor: (p: number | undefined) => bigint | undefined;
  startDelay: number | undefined;
}) {
  return (
    <fieldset className={styles.windows}>
      <legend className="label">Window</legend>
      <div className={styles.tiles}>
        {(Object.keys(WINDOWS) as WindowKey[]).map((w) => {
          const p = props.chanceAt(WINDOWS[w]);
          const premium = props.indicativeFor(p);
          return (
            <label key={w} className={styles.tile}>
              <input
                type="radio"
                name="window"
                value={w}
                checked={props.value === w}
                onChange={() => props.onChange(w)}
              />
              <span className={styles.tileWindow}>{w}</span>
              <span className={`mono ${styles.tileChance}`}>
                {p === undefined ? '–' : p < 1e-4 ? '< 0.01%' : percent(p)}
              </span>
              <span className={`mono ${styles.tilePremium}`}>
                {premium === undefined ? '–' : `≈ ${usdc(premium)}`}
              </span>
            </label>
          );
        })}
      </div>
      <p className="hint">
        {props.startDelay === undefined
          ? 'Starts a few seconds after your transaction lands'
          : props.startDelay === 0
            ? 'Starts when your transaction lands'
            : `Starts ${props.startDelay} s after your transaction lands`}
        ; a price from before that never counts.
      </p>
    </fieldset>
  );
}

/**
 * Where the ticket acts: the summary and "Get quotes", then the quote race, the signed offers, the
 * purchase and its result, in one place below the terms.
 */
function ActionZone(props: {
  connected: boolean;
  canAsk: boolean;
  availability: Availability;
  priceRefFor: (offer: Offer) => PriceReference | undefined;
  loadingProgram: boolean;
  asking: { answered: number; total: number } | null;
  offers: Offer[] | undefined;
  purchase: Purchase;
  now: number;
  indicative: bigint | undefined;
  payout: bigint | undefined;
  onAsk: () => void;
  onBuy: (o: Offer) => void;
  onReset: () => void;
}) {
  const { purchase } = props;
  if (
    purchase.state === 'checking' ||
    purchase.state === 'signing' ||
    purchase.state === 'confirming'
  ) {
    const step = BUY_STEPS[purchase.state];
    return (
      <div className={styles.progress} role="status">
        <KissLoader progress={step.progress} size={64} label={step.text} />
        <div>
          <p className={styles.progressTitle}>{step.text}…</p>
          <p className="hint">Buying from {purchase.maker}. Nothing moves unless you approve.</p>
        </div>
      </div>
    );
  }
  if (purchase.state === 'done') {
    return (
      <div className={styles.armed} role="status">
        <KissLoader progress={1} size={64} label="Cover armed" />
        <div className={styles.armedBody}>
          <p className={styles.progressTitle}>Cover armed.</p>
          <p>
            <span className="mono">{usdc(purchase.payout)}</span> USDC is escrowed on-chain for you;
            you paid <span className="mono">{usdc(purchase.premium)}</span> USDC.
          </p>
          <div className={styles.armedActions}>
            <Link className="btn btn-primary" href={`/covers/${purchase.cover}`}>
              Watch your cover
              <ArrowIcon />
            </Link>
            <a
              className="btn btn-quiet"
              href={explorerUrl('tx', purchase.signature)}
              target="_blank"
              rel="noreferrer"
            >
              Transaction
              <ExternalIcon />
            </a>
            <button type="button" className="btn btn-quiet" onClick={props.onReset}>
              New cover
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (props.asking) {
    const { answered, total } = props.asking;
    return (
      <div className={styles.progress} role="status">
        <KissLoader progress={total ? answered / total : undefined} size={64} label="Asking" />
        <div>
          <p className={styles.progressTitle}>Asking {total} makers…</p>
          <p className="hint">
            {answered} of {total} answered. Each quote is signed, and checked here before you see
            it.
          </p>
        </div>
      </div>
    );
  }

  const failed =
    purchase.state === 'failed' ? (
      <p className="notice" data-tone="warn" role="alert">
        <strong>Not bought.</strong> {purchase.message}
      </p>
    ) : null;

  if (props.offers) {
    return (
      <>
        {failed}
        <Offers
          offers={props.offers}
          now={props.now}
          priceRefFor={props.priceRefFor}
          onBuy={props.onBuy}
          onAskAgain={props.onAsk}
        />
      </>
    );
  }

  return (
    <>
      {failed}
      <dl className={styles.summary}>
        <div>
          <dt>You pay, about</dt>
          <dd className="mono">
            {props.indicative === undefined ? '–' : `${usdc(props.indicative)}`}
          </dd>
        </div>
        <div>
          <dt>Paid to you if touched</dt>
          <dd className="mono">{props.payout === undefined ? '–' : usdc(props.payout)}</dd>
        </div>
        <div>
          <dt>Escrowed at purchase</dt>
          <dd>In full</dd>
        </div>
      </dl>
      <button
        type="button"
        className={`btn btn-primary btn-lg ${styles.cta}`}
        onClick={props.onAsk}
        disabled={props.connected && !props.canAsk}
      >
        {!props.connected
          ? 'Connect a wallet to get quotes'
          : props.loadingProgram
            ? `Reading Kiss on ${CLUSTER}…`
            : !props.availability.canBuy
              ? props.availability.label
              : 'Get signed quotes'}
      </button>
      <p className="hint">
        {!props.availability.canBuy && props.connected
          ? props.availability.detail
          : MAKER_URLS.length === 0
            ? 'No makers are configured for this deployment.'
            : `Asks ${MAKER_URLS.length} makers at once. The premium above is the model's; makers' signed quotes are the real prices.`}
      </p>
    </>
  );
}

function Offers(props: {
  offers: Offer[];
  now: number;
  priceRefFor: (offer: Offer) => PriceReference | undefined;
  onBuy: (offer: Offer) => void;
  onAskAgain: () => void;
}) {
  const firstLive = props.offers.findIndex(
    (o) => o.verified && o.verified.quote.validUntil >= props.now,
  );
  return (
    <div className={styles.offers} aria-live="polite">
      <div className={styles.offersHead}>
        <p className="label">
          Signed quotes <span className="hint">checked here, and again on-chain</span>
        </p>
        <button type="button" className="btn btn-quiet btn-sm" onClick={props.onAskAgain}>
          Ask again
        </button>
      </div>
      <ul>
        {props.offers.map((o, i) => {
          if (!o.verified) {
            return (
              <li key={o.url} className={styles.offer} data-empty>
                <span className={styles.offerName}>{o.name}</span>
                <span className={styles.offerNote}>No offer: {o.detail}.</span>
              </li>
            );
          }
          const { quote } = o.verified;
          const left = quote.validUntil - props.now;
          const ttl = Math.max(1, quote.validUntil - o.received);
          const expired = left < 0;
          const best = i === firstLive;
          const ref = props.priceRefFor(o);
          return (
            <li key={o.url} className={styles.offer} data-best={best || undefined}>
              <span className={styles.offerName}>
                {o.name}
                {best ? <em>Best</em> : null}
              </span>
              <span className={styles.offerPremium}>
                <b className="mono">{usdc(quote.premium)}</b> USDC
              </span>
              <span className={styles.offerNote}>
                {o.sigma ? `σ ${Math.round(o.sigma * 100)}% · ` : ''}
                {expired ? 'expired' : `valid ${left}s`}
              </span>
              {ref ? (
                <span className={styles.offerReference}>
                  Reference: model chance {percent(ref.fair)}, default ask{' '}
                  {usdc(ref.defaultPremium)} USDC — {ref.label}.
                </span>
              ) : null}
              <span className={styles.validity} aria-hidden="true">
                <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / ttl))})` }} />
              </span>
              <button
                type="button"
                className={best ? 'btn btn-primary' : 'btn'}
                disabled={expired}
                onClick={() => props.onBuy(o)}
              >
                Buy for {usdc(quote.premium)}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProgramNotice({ state, error }: { state: string; error: string | undefined }) {
  if (state === 'missing') {
    return (
      <p className="notice" data-tone="warn">
        <strong>Kiss isn’t live on {CLUSTER} yet.</strong> The program has no configuration there,
        so there is nothing to buy. The risk readout below still works.
      </p>
    );
  }
  if (state === 'misconfigured') {
    return (
      <p className="notice" data-tone="warn">
        <strong>This app is set up for a different USDC mint than Kiss uses on {CLUSTER}.</strong>{' '}
        Buying is off until the deployment is fixed (NEXT_PUBLIC_USDC_MINT). Nothing was sent.
      </p>
    );
  }
  if (state === 'paused') {
    return (
      <p className="notice" data-tone="warn">
        <strong>New covers are paused.</strong> Existing covers, proofs, settlement and maker
        withdrawals work as usual.
      </p>
    );
  }
  if (state === 'unreachable') {
    return (
      <p className="notice" data-tone="warn">
        <strong>Can’t read Kiss on {CLUSTER} yet.</strong> {error}
      </p>
    );
  }
  return null;
}

function PositionPicker(props: {
  connected: boolean;
  /** Another wallet whose positions are shown, read-only. */
  viewing: string | undefined;
  loading: boolean;
  error: string | undefined;
  positions: Position[] | undefined;
  /** Venues whose read failed; their positions are absent, not none. */
  degraded: string[];
  hyperliquid: string;
  onHyperliquid: (address: string) => void;
  selected: string | undefined;
  onSelect: (address: string) => void;
  onLookup: (wallet: string | undefined) => void;
}) {
  return (
    <>
      <PositionList
        connected={props.connected}
        viewing={props.viewing}
        loading={props.loading}
        error={props.error}
        positions={props.positions}
        selected={props.selected}
        onSelect={props.onSelect}
      />
      {props.degraded.length > 0 ? (
        <p className={styles.unbound}>
          {props.degraded.includes('phoenix')
            ? 'Phoenix positions are unavailable right now; Jupiter’s are shown.'
            : 'Some venue’s positions are unavailable right now.'}
        </p>
      ) : null}
      <WalletLookup viewing={props.viewing} onLookup={props.onLookup} />
      <div className={styles.hyperliquid}>
        <label className="label" htmlFor="hl-address">
          Hyperliquid address (optional)
        </label>
        <input
          id="hl-address"
          className="input"
          placeholder="0x…"
          value={props.hyperliquid}
          onChange={(e) => props.onHyperliquid(e.target.value.trim())}
        />
        <p className="hint">
          Add a Hyperliquid account to its positions here. The cover is still bought and paid by
          your connected Solana wallet.
        </p>
      </div>
    </>
  );
}

/**
 * Any wallet's perp positions, read-only: the cover is still bought, and paid, to the connected
 * wallet. It lets a trader cover a position held elsewhere, and anyone see how a real one reads.
 */
function WalletLookup(props: {
  viewing: string | undefined;
  onLookup: (wallet: string | undefined) => void;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  if (props.viewing) {
    return (
      <p className={styles.lookupNote}>
        <span>
          Positions of <span className="mono">{short(props.viewing, 4)}</span>, read from mainnet.
          The cover is bought by, and pays, your connected wallet.
        </span>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => props.onLookup(undefined)}
        >
          Back to my wallet
        </button>
      </p>
    );
  }
  return (
    <form
      className={styles.lookup}
      onSubmit={(e) => {
        e.preventDefault();
        try {
          props.onLookup(new PublicKey(value.trim()).toBase58());
          setValue('');
          setError(undefined);
        } catch {
          setError('That isn’t a Solana address.');
        }
      }}
    >
      <label className="visually-hidden" htmlFor="lookup-wallet">
        Any wallet’s address
      </label>
      <input
        id="lookup-wallet"
        className="input"
        placeholder="Or read any wallet’s positions"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="submit" className="btn btn-sm" disabled={!value.trim()}>
        Read
      </button>
      {error ? (
        <p className="hint" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function PositionList(props: {
  connected: boolean;
  viewing: string | undefined;
  loading: boolean;
  error: string | undefined;
  positions: Position[] | undefined;
  selected: string | undefined;
  onSelect: (address: string) => void;
}) {
  if (!props.connected && !props.viewing) {
    return (
      <div className={styles.empty}>
        <p>
          Kiss reads your Jupiter and Phoenix Perps positions from mainnet and sets the trigger just
          before liquidation. Read-only; it never touches them.
        </p>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => window.dispatchEvent(new Event('kiss:connect'))}
        >
          Connect a wallet
        </button>
      </div>
    );
  }
  if (props.loading && !props.positions) {
    return (
      <div className={styles.positions} aria-busy="true">
        <span className="skeleton" style={{ height: 58 }} />
      </div>
    );
  }
  if (props.error)
    return <p className={styles.empty}>{props.error} Choose a trigger yourself in the meantime.</p>;
  const coverable = props.positions?.filter((p) => p.liquidation !== null) ?? [];
  const unbound = props.positions?.filter((p) => p.liquidation === null) ?? [];
  if (!coverable.length && !unbound.length) {
    return (
      <p className={styles.empty}>
        No open Jupiter or Phoenix Perps positions for {props.viewing ? 'that' : 'this'} wallet on
        mainnet. Choose a trigger yourself.
      </p>
    );
  }
  return (
    <fieldset className={styles.positions}>
      <legend className="visually-hidden">Your positions</legend>
      {coverable.map((p) => (
        <label key={`${p.venue}:${p.address}`} className={styles.position}>
          <input
            type="radio"
            name="position"
            value={p.address}
            checked={props.selected === p.address}
            onChange={() => props.onSelect(p.address)}
          />
          <span className={styles.positionName}>
            {p.market} {p.side} ·{' '}
            {p.leverage !== null ? `${p.leverage.toFixed(1)}x` : `${p.size} ${p.market}`}
          </span>
          <span className="mono">
            entry ${price(Number(p.entry) / 1e6)} · liquidation $
            {price(Number(p.liquidation) / 1e6)}
          </span>
          <span className="source">Mainnet position, {VENUE_LABEL[p.venue]}</span>
        </label>
      ))}
      {unbound.length > 0 ? (
        <p className={styles.unbound}>
          {unbound.map((p) => (
            <span key={`${p.venue}:${p.address}`}>
              {p.market} {p.side} {p.size} on {VENUE_LABEL[p.venue]}: no liquidation price within
              the venue’s bounds — too safe to liquidate, so no trigger to set.
            </span>
          ))}
        </p>
      ) : null}
    </fieldset>
  );
}

const VENUE_LABEL = {
  jupiter: 'Jupiter Perps',
  phoenix: 'Phoenix Perps',
  hyperliquid: 'Hyperliquid',
} as const;

/**
 * The terms as a link: it opens this ticket filled in, and a Blink-aware wallet reads it through
 * /actions.json as a Solana Action that buys the cover (app/api/actions/cover).
 */
function ShareTerms({ query }: { query: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className={styles.share}>
      <span>Share these terms: the link opens this ticket, and unfurls as a Blink.</span>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${window.location.origin}/cover?${query}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 1_600);
          } catch {
            // Clipboard access can be refused; the address bar has the ticket's own link.
          }
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? 'Link copied' : 'Copy link'}
      </button>
    </p>
  );
}

const FAUCET_REPLIES: Record<number, string> = {
  409: 'This wallet already holds enough test USDC and SOL.',
  429: 'The faucet is busy; try again in a minute.',
};

/** The connected wallet's USDC, and test USDC with a little SOL where the server runs a faucet. */
function WalletStrip(props: {
  wallet: string;
  balance: bigint | undefined;
  needed: bigint | undefined;
  onFunded: () => void;
}) {
  const faucet = usePoll(
    CLUSTER === 'mainnet'
      ? null
      : () =>
          fetch('/api/faucet', { cache: 'no-store' }).then((r) =>
            r.ok ? (r.json() as Promise<{ usdc: string; sol: string }>) : null,
          ),
    3_600_000,
    'faucet',
  );
  const [state, setState] = useState<{ busy: boolean; note?: string; ok?: boolean }>({
    busy: false,
  });
  const grant = faucet.data;
  const low =
    props.balance !== undefined && props.needed !== undefined && props.balance < props.needed;
  const empty = props.balance === 0n;
  return (
    <div className={styles.wallet} data-attention={grant && (empty || low) ? true : undefined}>
      <p>
        Wallet balance{' '}
        <b className="mono">{props.balance === undefined ? '…' : usdc(props.balance)}</b> USDC
        {CLUSTER === 'mainnet' ? '' : ` (test, ${CLUSTER})`}
        {state.note ? <span className={styles.walletNote}> {state.note}</span> : null}
      </p>
      {grant ? (
        <button
          type="button"
          className={empty || low ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
          disabled={state.busy}
          onClick={async () => {
            setState({ busy: true });
            const res = await fetch('/api/faucet', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ wallet: props.wallet }),
            }).catch(() => null);
            setState({
              busy: false,
              ok: Boolean(res?.ok),
              note: res?.ok
                ? 'Sent to this wallet.'
                : (FAUCET_REPLIES[res?.status ?? 0] ?? 'The faucet failed; try again later.'),
            });
            if (res?.ok) props.onFunded();
          }}
        >
          {state.busy
            ? 'Sending…'
            : `Get ${usdc(parseUsdc(grant.usdc))} test USDC${Number(grant.sol) > 0 ? ` + ${grant.sol} SOL` : ''}`}
        </button>
      ) : null}
    </div>
  );
}
