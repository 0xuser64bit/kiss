import { describe, expect, it } from 'vitest';
import { coverRecipes, type RecipeInput } from '../src/lib/recipes.ts';

const at = <T>(xs: readonly T[], i: number): T => {
  const value = xs[i];
  if (value === undefined) throw new Error(`missing recipe ${i}`);
  return value;
};

const input: RecipeInput = {
  market: 'SOL',
  side: 'long',
  spot: 200,
  liquidation: 182,
  payout: '100',
};

describe('coverRecipes', () => {
  it('sets a liquidation-linked trigger for every recipe', () => {
    const recipes = coverRecipes(input);
    expect(recipes).toHaveLength(3);
    for (const recipe of recipes) {
      expect(recipe.trigger).toBeCloseTo(182.91, 2);
      expect(recipe.direction).toBe('down');
      expect(recipe.payout).toBe('100');
    }
  });

  it('maps the recipes to the windows traders actually buy', () => {
    const recipes = coverRecipes(input);
    expect(recipes.map((r) => r.windowKey)).toEqual(['24 h', '3 d', '7 d']);
  });

  it('falls back to a trigger 5% from spot with no position', () => {
    const recipes = coverRecipes({ ...input, liquidation: undefined });
    expect(at(recipes, 0).trigger).toBeCloseTo(190, 2);
    expect(at(recipes, 0).direction).toBe('down');
  });

  it('puts a short cover above spot', () => {
    const recipes = coverRecipes({ ...input, side: 'short' });
    expect(at(recipes, 0).direction).toBe('up');
    expect(at(recipes, 0).trigger).toBeCloseTo(181.09, 2);
  });

  it('builds a ticket link from a recipe', () => {
    const recipe = at(coverRecipes(input), 0);
    const query = new URLSearchParams({
      market: recipe.market,
      side: recipe.direction,
      trigger: recipe.trigger.toFixed(2),
      window: recipe.windowKey.replace(' ', ''),
      payout: recipe.payout,
    }).toString();
    expect(query).toContain('market=SOL');
    expect(query).toContain('window=24h');
  });
});
