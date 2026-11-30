// The three windows a trader actually buys, with the trigger already set just before liquidation.
// One click fills the ticket; the wallet still approves the signed quote it can see.
import { triggerFor } from '@kiss/pricing';
import type { WindowKey } from './terms.ts';

export interface RecipeInput {
  market: 'SOL' | 'ETH' | 'BTC';
  side: 'long' | 'short';
  spot: number;
  liquidation?: number;
  payout: string;
}

export interface CoverRecipe {
  id: 'overnight' | 'weekend' | 'week';
  label: string;
  detail: string;
  market: RecipeInput['market'];
  direction: 'down' | 'up';
  trigger: number;
  windowKey: WindowKey;
  payout: string;
}

const WINDOWS: ReadonlyArray<{
  id: CoverRecipe['id'];
  label: string;
  detail: string;
  windowKey: WindowKey;
}> = [
  { id: 'overnight', label: 'Overnight', detail: '24 h', windowKey: '24 h' },
  { id: 'weekend', label: 'Weekend', detail: '3 d', windowKey: '3 d' },
  { id: 'week', label: 'A week out', detail: '7 d', windowKey: '7 d' },
];

export function coverRecipes(input: RecipeInput): CoverRecipe[] {
  const derived =
    input.liquidation === undefined
      ? {
          barrier: input.spot * (input.side === 'long' ? 0.95 : 1.05),
          direction: input.side === 'long' ? ('down' as const) : ('up' as const),
        }
      : triggerFor(input.liquidation, input.side);
  const trigger = Number(derived.barrier.toFixed(2));
  return WINDOWS.map((w) => ({
    ...w,
    market: input.market,
    direction: derived.direction,
    trigger,
    payout: input.payout,
  }));
}
