import type { Part } from '../contracts/snapshot';

/** Scenario only: one unit per van, net of stock already aboard. No warehouse transfer is assumed. */
export function planKit(parts: readonly Part[], budgetCents: number) {
  if (!Number.isSafeInteger(budgetCents) || budgetCents < 0) throw new RangeError('Invalid budget');
  const vans = new Set(parts.flatMap((part) => Object.keys(part.vans)));
  let totalUses = 0;
  let baselineUses = 0;
  const ranked = parts.flatMap(({ ref, label, uses, buyCents, vans: inventory }) => {
    totalUses += uses;
    const onboard = Object.values(inventory);
    if (onboard.some((line) => line.target > 0)) {
      baselineUses += uses;
      return [];
    }
    const quantity = vans.size - onboard.filter((line) => line.qty > 0).length;
    if (uses <= 0 || buyCents <= 0 || !quantity) return [];
    return [{ ref, label, uses, quantity, buyCents, costCents: quantity * buyCents }];
  });
  // Greedy ranking by documented lines per euro, not a forecast of avoided visits.
  ranked.sort(
    (a, b) =>
      b.uses * a.costCents - a.uses * b.costCents ||
      b.uses - a.uses ||
      a.ref.localeCompare(b.ref, 'en'),
  );
  let costCents = 0;
  let addedUses = 0;
  const items = ranked.filter((item) => {
    if (costCents + item.costCents > budgetCents) return false;
    costCents += item.costCents;
    addedUses += item.uses;
    return true;
  });
  return { budgetCents, costCents, vanCount: vans.size, totalUses, baselineUses, addedUses, items };
}
