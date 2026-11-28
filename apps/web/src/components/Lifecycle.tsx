import { KissMark } from './Brand';
import { CheckIcon } from './Icons';
import styles from './Lifecycle.module.css';

const STEPS = [
  {
    title: 'Set the line',
    body: 'Pick a trigger, a window and a payout. Kiss reads your Jupiter or Phoenix Perps position from mainnet and suggests 0.5% before its liquidation price; choose any price if you prefer.',
    diagram: 'line',
  },
  {
    title: 'Makers quote',
    body: 'Makers race to answer with signed quotes. Your browser verifies every signature and every term before it shows the premium.',
    diagram: 'quotes',
  },
  {
    title: 'Escrow first',
    body: 'The program verifies the winning quote, takes your premium and locks the maker’s collateral. The whole payout is in the vault before the cover exists.',
    diagram: 'escrow',
  },
  {
    title: 'Touched, or not',
    body: 'A valid signed Pyth price inside the window, posted by the grace deadline, pays the buyer in the same instruction. No touch: after the grace period, the escrow returns to the maker. Each cover reaches exactly one terminal state.',
    diagram: 'outcome',
  },
] as const;

/** The four moments of a cover, drawn as one continuous instrument strip. */
export function Lifecycle() {
  return (
    <ol className={styles.lifecycle}>
      {STEPS.map((step, i) => (
        <li key={step.title} className={styles.step}>
          <span className={styles.number} aria-hidden="true">
            {String(i + 1).padStart(2, '0')}
          </span>
          <div className={styles.diagram} data-kind={step.diagram} aria-hidden="true">
            {step.diagram === 'line' ? <LineDiagram /> : null}
            {step.diagram === 'quotes' ? <QuoteDiagram /> : null}
            {step.diagram === 'escrow' ? <EscrowDiagram /> : null}
            {step.diagram === 'outcome' ? <OutcomeDiagram /> : null}
          </div>
          <div className={styles.copy}>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function LineDiagram() {
  return (
    <div className={styles.line}>
      <span className={styles.lineSpot}>
        <span className="live-dot" /> Spot
      </span>
      <span className={styles.lineTrigger}>
        <KissMark size={12} /> Trigger
      </span>
      <span className={styles.lineLiquidation}>Liquidation</span>
      <span className={styles.lineBracket} />
      <span className={styles.lineWindow}>window</span>
    </div>
  );
}

function QuoteDiagram() {
  return (
    <div className={styles.quotes}>
      <div className={styles.quoteSlip}>
        <span>MAKER A</span>
        <b>signed premium</b>
      </div>
      <div className={styles.quoteSlip} data-best>
        <span>MAKER B</span>
        <b>signed premium</b>
        <em>best</em>
      </div>
      <span className={styles.quoteCheck}>
        <CheckIcon /> signature + terms checked
      </span>
    </div>
  );
}

function EscrowDiagram() {
  return (
    <div className={styles.escrow}>
      <span>buyer premium</span>
      <b className={styles.escrowOp}>+</b>
      <span>maker collateral</span>
      <b className={styles.escrowOp}>=</b>
      <div className={styles.escrowVault}>
        <span>vault</span>
        <strong>whole payout</strong>
      </div>
      <span className={`status ${styles.armed}`} data-status="armed">
        Armed
      </span>
    </div>
  );
}

function OutcomeDiagram() {
  return (
    <div className={styles.outcomes}>
      <div className={styles.outcome}>
        <span className={styles.touch}>
          <KissMark size={14} />
        </span>
        <span>signed Pyth price</span>
        <span className="status" data-status="tripped">
          Tripped
        </span>
        <span className={styles.outcomePaid}>paid</span>
      </div>
      <div className={styles.outcome}>
        <span className={styles.noTouch} />
        <span>window + grace</span>
        <span className="status" data-status="expired">
          Expired
        </span>
        <span className={styles.outcomeReturned}>returned</span>
      </div>
      <span className={styles.oneTransition}>one transition · never both</span>
    </div>
  );
}
