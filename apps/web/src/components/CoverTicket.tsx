'use client';

import {
  askFor,
  DEFAULT_POLICY,
  premiumFor,
  READOUT_WINDOWS,
  touchProbability,
  triggerFor,
} from '@kiss/pricing';
import {
  associatedTokenAddress,
  type ConfigAccount,
  coverPda,
  FEEDS,
  fetchConfig,
  fetchCovers,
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
import { Transaction } from '@solana/web3.js';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CLUSTER,
  COVER_CLUSTER_LABEL,
  DEPLOYMENT,
  explorerUrl,
  MAKER_URLS,
  READOUT_SIGMA,
} from '@/lib/config';
import { coverPrice, feedName } from '@/lib/covers';
import {
  loadMakerHealth,
  loadPositions,
  loadPrices,
  MARKETS,
  type Market,
  type Position,
} from '@/lib/data';
import { confidence, distance, percent, price, short, usdc, utc } from '@/lib/format';
import { useChainNow, usePoll } from '@/lib/hooks';
import styles from './CoverTicket.module.css';
import { Ladder } from './Ladder';
import { Segmented } from './Segmented';

type Mode = 'position' | 'manual';
type WindowKey = '1 h' | '24 h' | '3 d' | '7 d';
const WINDOWS: Record<WindowKey, number> = {
  '1 h': 3_600,
  '24 h': 86_400,
  '3 d': 259_200,
  '7 d': 604_800,
};
const PAYOUT_PRESETS = ['25', '100', '250'];

interface Offer {
  url: string;
  name: string;
  result: 'ok' | 'refused' | 'unavailable' | 'invalid';
  detail: string;
  verified?: VerifiedQuote & { ok: true };
  sigma?: number;
}

type Purchase =
  | { state: 'idle' }
  | { state: 'checking' | 'signing' | 'confirming'; maker: string }
  | { state: 'done'; signature: string; cover: string; premium: bigint; payout: bigint }
  | { state: 'failed'; message: string };

const REFUSALS: Record<string, string> = {
  unsupported_feed: 'does not quote this market',
  barrier_crossed: 'the trigger is already crossed',
  too_close: 'the trigger is too close to spot',
  window_out_of_range: 'the window is outside its range',
  payout_too_large: 'the payout is above its limit',
  prob_too_high: 'the chance of touching is too high to quote',
  wide_confidence: 'the price is too uncertain right now',
  clock_lag: 'the cluster clock is running behind, so it isn’t quoting',
  insufficient_capital: 'it lacks the capital for this payout',
};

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
      return 'The offer expired before the transaction landed. Ask for offers again.';
    case 'InsufficientFree':
      return 'The maker no longer has the capital for this offer. Ask again for fresh offers.';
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
  return `The transaction failed: ${message}`;
}

export function CoverTicket() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const walletKey = wallet.publicKey?.toBase58();
  const now = useChainNow();

  const prices = usePoll(loadPrices, 2_000, 'prices');
  const positions = usePoll(
    walletKey ? () => loadPositions(walletKey) : null,
    30_000,
    `positions:${walletKey}`,
  );
  const config = usePoll<ConfigAccount | null>(
    () => fetchConfig(connection, DEPLOYMENT.programId),
    60_000,
    'config',
  );
  const health = usePoll(() => loadMakerHealth(MAKER_URLS), 30_000, 'makers');

  const [mode, setMode] = useState<Mode>('manual');
  const [positionAddress, setPositionAddress] = useState<string>();
  const [market, setMarket] = useState<Market>('SOL');
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [triggerInput, setTriggerInput] = useState('');
  const [windowKey, setWindowKey] = useState<WindowKey>('24 h');
  const [payoutInput, setPayoutInput] = useState('100');
  const [offers, setOffers] = useState<Offer[]>();
  const [asking, setAsking] = useState(false);
  const [purchase, setPurchase] = useState<Purchase>({ state: 'idle' });

  const coverable = useMemo(
    () =>
      (positions.data ?? []).filter((p): p is Position & { market: Market } => p.market !== 'ETH'),
    [positions.data],
  );
  const position = coverable.find((p) => p.address === positionAddress);
  const spot = prices.data?.[market];
  const sigma = READOUT_SIGMA[market];
  const windowSecs = WINDOWS[windowKey];

  // Switch to the trader's position as soon as one is known.
  useEffect(() => {
    if (coverable.length > 0 && positionAddress === undefined) {
      setMode('position');
      setPositionAddress(coverable[0]?.address);
    }
  }, [coverable, positionAddress]);

  // A position fixes the market, the direction and a trigger just before its liquidation price.
  useEffect(() => {
    if (mode !== 'position' || !position) return;
    const side = position.side;
    const liquidation = Number(position.liquidation) / 1e6;
    const { barrier, direction: d } = triggerFor(liquidation, side);
    setMarket(position.market);
    setDirection(d);
    setTriggerInput(roundTrigger(barrier, d));
  }, [mode, position]);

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
  const maxPayout = config.data?.maxPayout;
  const payoutError =
    payoutUnits === undefined
      ? 'Enter an amount in USDC, up to six decimals.'
      : payoutUnits < 1_000_000n
        ? 'The smallest payout is 1 USDC.'
        : maxPayout !== undefined && payoutUnits > maxPayout
          ? `The largest payout is ${usdc(maxPayout)} USDC.`
          : undefined;

  const chance =
    spot && triggerValid && !crossed
      ? touchProbability(spot.price, trigger, sigma, windowSecs, direction)
      : undefined;

  // Anything that changes the request retires the offers: the effect runs on exactly the inputs a
  // quote is signed over, though it reads none of them. `terms` also retires answers still in
  // flight, so an offer never shows beside terms it wasn't signed for.
  const terms = useRef(0);
  useEffect(() => {
    terms.current += 1;
    setOffers(undefined);
    setPurchase((p) => (p.state === 'done' ? p : { state: 'idle' }));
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
  const programState: 'loading' | 'missing' | 'misconfigured' | 'paused' | 'ready' =
    config.data === undefined && !config.error
      ? 'loading'
      : !config.data
        ? 'missing'
        : !config.data.usdcMint.equals(DEPLOYMENT.usdcMint)
          ? 'misconfigured'
          : config.data.paused
            ? 'paused'
            : 'ready';
  const startDelay = config.data?.startDelaySecs;

  const canAsk =
    programState === 'ready' &&
    Boolean(spot) &&
    triggerValid &&
    !crossed &&
    !payoutError &&
    MAKER_URLS.length > 0;

  const ask = useCallback(async () => {
    if (!wallet.publicKey) {
      window.dispatchEvent(new Event('kiss:connect'));
      return;
    }
    if (!canAsk || payoutUnits === undefined) return;
    setAsking(true);
    setPurchase({ state: 'idle' });
    const asked = terms.current;
    const request: QuoteRequest = {
      buyer: wallet.publicKey.toBase58(),
      feedId: FEEDS[`${market}/USD`],
      direction,
      barrier: toFixedPoint(triggerInput, -8).toString(),
      expo: -8,
      windowEnd: now + windowSecs,
      payout: payoutUnits.toString(),
    };
    const results = await Promise.all(
      MAKER_URLS.map(async (url): Promise<Offer> => {
        const fallbackName = names.get(url) ?? new URL(url).host;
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
            };
          }
          if (!res.ok) {
            return {
              url,
              name: fallbackName,
              result: 'unavailable',
              detail: res.status === 503 ? 'its price is stale' : `HTTP ${res.status}`,
            };
          }
          const verified = await verifyQuote(body, request, DEPLOYMENT, now);
          const name = names.get(body.maker) ?? `Maker ${short(body.maker)}`;
          if (!verified.ok)
            return { url, name, result: 'invalid', detail: `rejected: ${verified.reason}` };
          return { url, name, result: 'ok', detail: '', verified, sigma: body.model?.sigma };
        } catch {
          return {
            url,
            name: fallbackName,
            result: 'unavailable',
            detail: 'did not answer in time',
          };
        }
      }),
    );
    setAsking(false);
    if (asked !== terms.current) return;
    results.sort((a, b) => {
      if (a.verified && b.verified)
        return a.verified.quote.premium < b.verified.quote.premium ? -1 : 1;
      return a.verified ? -1 : b.verified ? 1 : 0;
    });
    setOffers(results);
    if (window.matchMedia('(max-width: 900px)').matches) {
      document
        .querySelector('[data-trigger]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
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

  const buy = useCallback(
    async (offer: Offer) => {
      const verified = offer.verified;
      if (!verified || !wallet.publicKey || !wallet.sendTransaction) return;
      const { quote, message, signature } = verified;
      try {
        setPurchase({ state: 'checking', maker: offer.name });
        const ata = associatedTokenAddress(wallet.publicKey, DEPLOYMENT.usdcMint);
        const balance = await connection
          .getTokenAccountBalance(ata, 'confirmed')
          .then((r) => BigInt(r.value.amount))
          .catch(() => 0n);
        if (balance < quote.premium) {
          setPurchase({
            state: 'failed',
            message: `This wallet holds ${usdc(balance)} USDC on ${COVER_CLUSTER_LABEL}; the premium is ${usdc(quote.premium)}.`,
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
        const result = await connection.confirmTransaction(
          { signature: sent, blockhash, lastValidBlockHeight },
          'confirmed',
        );
        if (result.value.err) {
          const status = await connection.getTransaction(sent, {
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed',
          });
          throw Object.assign(new Error(JSON.stringify(result.value.err)), {
            error: result.value.err,
            logs: status?.meta?.logMessages ?? [],
          });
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
      } catch (e) {
        setPurchase({ state: 'failed', message: explainFailure(e) });
      }
    },
    [connection, wallet],
  );

  const offersView = offers ? (
    <Offers offers={offers} now={now} purchase={purchase} onBuy={buy} onAskAgain={ask} />
  ) : null;

  return (
    <div className={styles.page}>
      <ProgramNotice state={programState} error={config.error} />
      <div className={styles.grid}>
        <section className={styles.ticket} aria-labelledby="ticket-title">
          <div className={styles.readout}>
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
              Model: σ {Math.round(sigma * 100)}%, no drift. A model, not a prediction.
            </p>
          </div>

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
                if (m === 'manual') setTriggerInput('');
              }}
            />
            {mode === 'position' ? (
              <PositionPicker
                connected={Boolean(walletKey)}
                loading={positions.loading}
                error={positions.error}
                positions={positions.data}
                selected={positionAddress}
                onSelect={setPositionAddress}
              />
            ) : (
              <div className={styles.manual}>
                <Segmented
                  name="market"
                  legend="Market"
                  value={market}
                  options={MARKETS.map((m) => ({ value: m, label: `${m}/USD` }))}
                  onChange={(m) => {
                    setMarket(m);
                    setTriggerInput('');
                  }}
                />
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
              </div>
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
                onChange={(e) => setTriggerInput(e.target.value.trim())}
              />
            </div>
            <p id="trigger-hint" className="hint">
              {!triggerValid && triggerInput
                ? 'A price in dollars, up to two decimals.'
                : crossed
                  ? `Already crossed: pick a rung ${direction === 'down' ? 'below' : 'above'} spot.`
                  : spot && triggerValid
                    ? `${distance(spot.price, trigger)} from spot. Pays if Pyth ${market}/USD prints ${direction === 'down' ? 'at or below' : 'at or above'} it.`
                    : 'Pick a rung on the ladder, or type a price.'}
              {mode === 'position' && position
                ? ' Set 0.5% before your liquidation price, because Jupiter liquidates on its own oracle.'
                : ''}
            </p>
          </div>

          <div className={styles.block}>
            <Segmented
              name="window"
              legend="Window"
              showLegend
              value={windowKey}
              options={(Object.keys(WINDOWS) as WindowKey[]).map((w) => ({ value: w, label: w }))}
              onChange={setWindowKey}
            />
            <p className="hint">
              {startDelay === undefined
                ? 'Starts a few seconds after your transaction lands.'
                : startDelay === 0
                  ? 'Starts when your transaction lands.'
                  : `Starts ${startDelay} second${startDelay === 1 ? '' : 's'} after your transaction lands.`}{' '}
              A touch before that never counts.
            </p>
          </div>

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
                aria-describedby="payout-hint"
                onChange={(e) => setPayoutInput(e.target.value.trim())}
              />
              <span className={styles.suffix}>USDC</span>
            </div>
            <div className={styles.presets}>
              {mode === 'position' && position ? (
                // What a liquidation would take: Jupiter's collateral is USD at 6 decimals, USDC's scale.
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => setPayoutInput(formatUsdc(BigInt(position.collateralUsd)))}
                >
                  my collateral, {usdc(BigInt(position.collateralUsd))}
                </button>
              ) : null}
              {PAYOUT_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => setPayoutInput(p)}
                >
                  {p}
                </button>
              ))}
            </div>
            <p id="payout-hint" className="hint">
              {payoutError ??
                'Escrowed in full when you buy: premium from you, the rest from the maker.'}
            </p>
          </div>

          <HorizonTable
            spot={spot?.price}
            trigger={triggerValid && !crossed ? trigger : undefined}
            direction={direction}
            sigma={sigma}
            payout={payoutUnits && !payoutError ? payoutUnits : undefined}
            active={windowKey}
          />

          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void ask()}
              disabled={asking || (Boolean(walletKey) && !canAsk)}
            >
              {!walletKey
                ? 'Connect a wallet to get offers'
                : asking
                  ? 'Asking makers…'
                  : offers
                    ? 'Ask again'
                    : 'Get offers'}
            </button>
            <p className="hint">
              {MAKER_URLS.length === 0
                ? 'No makers are configured for this deployment.'
                : `Asks ${MAKER_URLS.length} makers; each offer is a signed quote, checked here before you see it.`}
            </p>
          </div>
          <PurchaseStatus purchase={purchase} />
          {CLUSTER !== 'mainnet' && walletKey ? <Faucet wallet={walletKey} /> : null}
        </section>

        <section className={styles.ladderColumn} aria-labelledby="ladder-title">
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
              setDirection(d);
              setTriggerInput(p.toFixed(2));
            }}
            offers={offersView}
          />
          {spot ? (
            <p className="source">
              Spot: Pyth {market}/USD, {spot.source === 'hermes' ? 'Hermes' : 'on-chain push feed'},{' '}
              {Math.max(0, now - spot.publishTime)}s old, ± {confidence(spot.conf)}.
            </p>
          ) : null}
          <LatestProof />
        </section>
      </div>
    </div>
  );
}

/** The newest cover a Pyth price tripped on this cluster: the product's claim, one click away. */
function LatestProof() {
  const { connection } = useConnection();
  const latest = usePoll(
    async () =>
      (await fetchCovers(connection, DEPLOYMENT.programId, { status: 'tripped' })).sort(
        (a, b) => b.cover.tripPublishTime - a.cover.tripPublishTime,
      )[0] ?? null,
    60_000,
    'latest-proof',
  );
  if (!latest.data) return null;
  const { address, cover: c } = latest.data;
  return (
    <p className="source">
      Latest touch on {COVER_CLUSTER_LABEL}: Pyth {feedName(c.feedId)} at $
      {price(coverPrice(c, c.tripPrice))}, published {utc(c.tripPublishTime, true)}; the buyer was
      paid {usdc(c.payout)} USDC. <Link href={`/covers/${address.toBase58()}`}>See the proof</Link>
    </p>
  );
}

function ProgramNotice({ state, error }: { state: string; error: string | undefined }) {
  if (state === 'missing') {
    return (
      <p className="notice" data-tone="warn">
        <strong>Kiss isn’t live on {COVER_CLUSTER_LABEL} yet.</strong> The program has no
        configuration there, so there is nothing to buy. The risk readout below still works.
      </p>
    );
  }
  if (state === 'misconfigured') {
    return (
      <p className="notice" data-tone="warn">
        <strong>
          This app is set up for a different USDC mint than Kiss uses on {COVER_CLUSTER_LABEL}.
        </strong>{' '}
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
  if (error) {
    return (
      <p className="notice" data-tone="warn">
        <strong>Can’t reach {COVER_CLUSTER_LABEL}.</strong> {error}
      </p>
    );
  }
  return null;
}

function PositionPicker(props: {
  connected: boolean;
  loading: boolean;
  error: string | undefined;
  positions: Position[] | undefined;
  selected: string | undefined;
  onSelect: (address: string) => void;
}) {
  if (!props.connected) {
    return (
      <p className={styles.empty}>
        <button
          type="button"
          className="btn"
          onClick={() => window.dispatchEvent(new Event('kiss:connect'))}
        >
          Connect a wallet
        </button>
        <span>
          Kiss reads your Jupiter Perps positions from mainnet. Read-only; it never touches them.
        </span>
      </p>
    );
  }
  if (props.loading && !props.positions) {
    return (
      <div className={styles.positions} aria-busy="true">
        <span className="skeleton" style={{ height: 52 }} />
      </div>
    );
  }
  if (props.error)
    return <p className={styles.empty}>{props.error} Choose a trigger yourself meanwhile.</p>;
  if (!props.positions?.length) {
    return (
      <p className={styles.empty}>
        No open Jupiter Perps positions for this wallet on mainnet. Choose a trigger yourself.
      </p>
    );
  }
  return (
    <fieldset className={styles.positions}>
      <legend className="visually-hidden">Your positions</legend>
      {props.positions.map((p) => {
        const covered = p.market !== 'ETH';
        return (
          <label key={p.address} className={styles.position} data-disabled={!covered || undefined}>
            <input
              type="radio"
              name="position"
              value={p.address}
              checked={props.selected === p.address}
              disabled={!covered}
              onChange={() => props.onSelect(p.address)}
            />
            <span className={styles.positionName}>
              {p.market} {p.side} · {p.leverage.toFixed(1)}x
            </span>
            <span className="mono">
              entry ${price(Number(p.entry) / 1e6)} · liquidation $
              {price(Number(p.liquidation) / 1e6)}
            </span>
            <span className="source">
              {covered ? 'mainnet position, Jupiter Perps' : 'ETH isn’t covered yet'}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function HorizonTable(props: {
  spot: number | undefined;
  trigger: number | undefined;
  direction: 'down' | 'up';
  sigma: number;
  payout: bigint | undefined;
  active: string;
}) {
  const { spot, trigger } = props;
  return (
    <div className={styles.block}>
      <table className={styles.horizons}>
        <caption className="label">
          Chance of touching the trigger, and an indicative premium
        </caption>
        <thead>
          <tr>
            <th scope="col">Window</th>
            <th scope="col">Chance</th>
            <th scope="col">Premium</th>
          </tr>
        </thead>
        <tbody>
          {READOUT_WINDOWS.map((w) => {
            const p =
              spot && trigger
                ? touchProbability(spot, trigger, props.sigma, w.seconds, props.direction)
                : undefined;
            const premium =
              p !== undefined && props.payout
                ? premiumFor(props.payout, askFor(p, DEFAULT_POLICY))
                : undefined;
            return (
              <tr key={w.label} aria-current={w.label === props.active ? 'true' : undefined}>
                <th scope="row">{w.label}</th>
                <td className="mono">{p === undefined ? '–' : percent(p)}</td>
                <td className="mono">{premium === undefined ? '–' : `${usdc(premium)} USDC`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="source">
        Model at the makers’ default markup (15% plus 0.2%). Makers’ signed offers are the real
        prices.
      </p>
    </div>
  );
}

function Offers(props: {
  offers: Offer[];
  now: number;
  purchase: Purchase;
  onBuy: (offer: Offer) => void;
  onAskAgain: () => void;
}) {
  const busy =
    props.purchase.state === 'checking' ||
    props.purchase.state === 'signing' ||
    props.purchase.state === 'confirming';
  const firstLive = props.offers.findIndex(
    (o) => o.verified && o.verified.quote.validUntil >= props.now,
  );
  return (
    <div className={styles.offers} aria-live="polite">
      <p className={styles.offersTitle}>Offers on this rung</p>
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
          const expired = left < 0;
          return (
            <li key={o.url} className={styles.offer} data-best={i === firstLive || undefined}>
              <span className={styles.offerName}>
                {o.name}
                {i === firstLive ? <em>best</em> : null}
              </span>
              <span className={styles.offerPremium}>
                <b className="mono">{usdc(quote.premium)}</b> USDC for {usdc(quote.payout)}
              </span>
              <span className={styles.offerNote}>
                {o.sigma ? `maker's σ ${Math.round(o.sigma * 100)}% · ` : ''}
                {expired ? 'expired' : `valid ${left}s`}
              </span>
              <button
                type="button"
                className={i === firstLive ? 'btn btn-primary' : 'btn'}
                disabled={expired || busy}
                onClick={() => props.onBuy(o)}
              >
                Buy for {usdc(quote.premium)}
              </button>
            </li>
          );
        })}
      </ul>
      {firstLive === -1 ? (
        <button type="button" className="btn" onClick={props.onAskAgain}>
          Ask again
        </button>
      ) : null}
      <p className="source">
        Premiums read from each maker’s signed quote; the signature is checked in your browser and
        again on-chain.
      </p>
    </div>
  );
}

function PurchaseStatus({ purchase }: { purchase: Purchase }) {
  if (purchase.state === 'idle') return null;
  if (purchase.state === 'failed') {
    return (
      <p className="notice" data-tone="warn" role="alert">
        <strong>Not bought.</strong> {purchase.message}
      </p>
    );
  }
  if (purchase.state === 'done') {
    return (
      <div className="notice" role="status">
        <p>
          <strong>Cover armed.</strong> {usdc(purchase.payout)} USDC is escrowed on-chain; you paid{' '}
          {usdc(purchase.premium)} USDC.{' '}
          <Link href={`/covers/${purchase.cover}`}>Open the cover</Link> ·{' '}
          <a href={explorerUrl('tx', purchase.signature)} target="_blank" rel="noreferrer">
            transaction
          </a>
        </p>
      </div>
    );
  }
  const text =
    purchase.state === 'checking'
      ? 'Checking your USDC balance…'
      : purchase.state === 'signing'
        ? `Approve the transaction in your wallet (offer from ${purchase.maker})…`
        : 'Confirming on-chain…';
  return (
    <p className="notice" role="status">
      {text}
    </p>
  );
}

const FAUCET_REPLIES: Record<number, string> = {
  409: ' This wallet already holds enough test USDC and SOL.',
  429: ' The faucet is busy; try again in a minute.',
};

/** Test USDC and a little SOL for the connected wallet, where the server runs a faucet. */
function Faucet({ wallet }: { wallet: string }) {
  const offer = usePoll(
    () =>
      fetch('/api/faucet', { cache: 'no-store' }).then((r) =>
        r.ok ? (r.json() as Promise<{ usdc: string; sol: string }>) : null,
      ),
    3_600_000,
    'faucet',
  );
  const [state, setState] = useState<{ busy: boolean; note?: string }>({ busy: false });
  const grant = offer.data;
  if (!grant) return null;
  const sol = Number(grant.sol);
  return (
    <p className="hint">
      Test cluster:{' '}
      <button
        type="button"
        className="btn btn-quiet"
        disabled={state.busy}
        onClick={async () => {
          setState({ busy: true });
          const res = await fetch('/api/faucet', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ wallet }),
          }).catch(() => null);
          setState({
            busy: false,
            note: res?.ok
              ? ' Sent to this wallet.'
              : (FAUCET_REPLIES[res?.status ?? 0] ?? ' The faucet failed; try again later.'),
          });
        }}
      >
        {state.busy
          ? 'Sending…'
          : `get ${usdc(parseUsdc(grant.usdc))} test USDC${sol > 0 ? ` and ${sol} SOL` : ''}`}
      </button>
      {state.note}
    </p>
  );
}
