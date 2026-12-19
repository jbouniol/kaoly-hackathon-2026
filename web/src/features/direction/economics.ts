import type { Metric } from '@/contracts/snapshot';
import type { Usage } from '@/contracts/http';

// All euro amounts are integer cents, including intermediate margin contributions.
export const offer = { setup: 950_000, monthly: 390_000, percent: 5, cap: 4_000_000 };
export const fixedFee = offer.setup + 12 * offer.monthly;
export const recoveryTarget = 100_000_000;
export const initialScenario = {
  renewal: 55,
  renewalMargin: 80,
  conversion: 10,
  quoteMargin: 30,
  eligibleCents: 0,
  kitBudgetCents: 0,
};

export function contribution(
  expiredCents: number,
  delayedCents: number,
  scenario: typeof initialScenario,
  kitCostCents: number,
) {
  const { renewal, renewalMargin, conversion, quoteMargin, eligibleCents } = scenario;
  const renewals = Math.round((expiredCents * renewal * renewalMargin) / 10_000);
  const quotes = Math.round((delayedCents * conversion * quoteMargin) / 10_000);
  const variable = Math.min(offer.cap, Math.round((eligibleCents * offer.percent) / 100));
  const gross = renewals + quotes;
  const net = gross - fixedFee - variable - kitCostCents;
  return { renewals, quotes, gross, variable, net, gap: recoveryTarget - net };
}

export function workingCapital(stock: Metric, daily: Metric, requestedDays: number) {
  if (stock.to !== daily.to || stock.value < 0 || daily.value <= 0) return null;
  const duration = stock.value / daily.value;
  const max = Math.floor(duration);
  const days = Math.max(0, Math.min(Math.floor(requestedDays), max));
  const release = days * daily.value;
  return { duration, days, max, release, remaining: stock.value - release };
}

export function processingCost(usage: Usage[]) {
  const unique = new Map<string, Usage>();
  for (const row of usage) if (!unique.has(row.id)) unique.set(row.id, row);
  const rows = [...unique.values()];
  const usd =
    !rows.length || rows.some((row) => row.costUsd === null)
      ? null
      : rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  return { rows, usd };
}
