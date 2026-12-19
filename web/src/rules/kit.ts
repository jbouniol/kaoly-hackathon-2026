import type { Part } from '../contracts/snapshot';

type RankedPart = {
  ref: string;
  label: string;
  uses: number;
  quantity: number;
  buyCents: number;
  costCents: number;
};

type KitIndex = {
  vanCount: number;
  totalUses: number;
  baselineUses: number;
  ranked: RankedPart[];
};

// Cache pre-sorted non-kit parts per catalog snapshot array so slider updates never re-sort.
const indexCache = new WeakMap<readonly Part[], KitIndex>();

function getKitIndex(parts: readonly Part[]): KitIndex {
  const cached = indexCache.get(parts);
  if (cached) return cached;

  const vans = new Set(parts.flatMap((part) => Object.keys(part.vans)));
  let totalUses = 0;
  let baselineUses = 0;
  const ranked: RankedPart[] = [];

  for (const { ref, label, uses, buyCents, vans: inventory } of parts) {
    totalUses += uses;
    const onboard = Object.values(inventory);
    if (onboard.some((line) => line.target > 0)) {
      baselineUses += uses;
      continue;
    }
    const quantity = vans.size - onboard.filter((line) => line.qty > 0).length;
    if (uses <= 0 || buyCents <= 0 || !quantity) continue;
    ranked.push({ ref, label, uses, quantity, buyCents, costCents: quantity * buyCents });
  }

  // Greedy ranking by documented lines per euro, not a forecast of avoided visits.
  ranked.sort(
    (a, b) =>
      b.uses * a.costCents - a.uses * b.costCents ||
      b.uses - a.uses ||
      a.ref.localeCompare(b.ref, 'en'),
  );

  const index: KitIndex = { vanCount: vans.size, totalUses, baselineUses, ranked };
  indexCache.set(parts, index);
  return index;
}

/** Scenario only: one unit per van, net of stock already aboard. No warehouse transfer is assumed. */
export function planKit(parts: readonly Part[], budgetCents: number) {
  if (!Number.isSafeInteger(budgetCents) || budgetCents < 0) throw new RangeError('Invalid budget');
  const { vanCount, totalUses, baselineUses, ranked } = getKitIndex(parts);
  let costCents = 0;
  let addedUses = 0;
  const items = ranked.filter((item) => {
    if (costCents + item.costCents > budgetCents) return false;
    costCents += item.costCents;
    addedUses += item.uses;
    return true;
  });
  return { budgetCents, costCents, vanCount, totalUses, baselineUses, addedUses, items };
}
