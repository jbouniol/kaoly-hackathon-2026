import type { Metric } from '@/contracts/snapshot';
import type { Usage } from '@/contracts/http';
import { EUR_PER_USD, estimateCostUsd } from '@/rules/pricing';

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
export type Scenario = typeof initialScenario;

export function contribution(
  expiredCents: number,
  delayedCents: number,
  scenario: Scenario,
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

/** Simulated net year-one contribution divided by total year-one service fees. */
export function roiMultiple(netCents: number, totalFeeCents: number): number | null {
  if (!Number.isFinite(netCents) || !Number.isFinite(totalFeeCents) || totalFeeCents <= 0) {
    return null;
  }
  return Math.round((netCents / totalFeeCents) * 100) / 100;
}

/**
 * Honest linear payback in months to recover setupCents once monthly margin before fixed fees
 * exceeds the recurring monthlyCents subscription. Returns null if it never breaks even.
 */
export function paybackMonths(
  netCents: number,
  setupCents: number,
  monthlyCents: number,
): number | null {
  if (
    !Number.isFinite(netCents) ||
    !Number.isFinite(setupCents) ||
    !Number.isFinite(monthlyCents)
  ) {
    return null;
  }
  if (setupCents < 0 || monthlyCents < 0) return null;
  const monthlyGrossMargin = (netCents + setupCents + 12 * monthlyCents) / 12;
  if (monthlyGrossMargin <= monthlyCents) return null;
  if (setupCents === 0) return 0;
  const months = setupCents / (monthlyGrossMargin - monthlyCents);
  const rounded = Math.round(months * 10) / 10;
  return Math.min(60, Math.max(0.1, rounded));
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
  for (const row of usage) {
    if (unique.has(row.id)) continue;
    const estimated =
      row.costUsd !== null
        ? row.costUsd
        : estimateCostUsd({
            model: row.model,
            inputTokens: row.inputTokens,
            outputTokens: row.outputTokens,
            cachedTokens: row.cachedTokens,
            seconds: row.seconds,
          });
    unique.set(
      row.id,
      row.costUsd === null && estimated !== null ? { ...row, costUsd: estimated } : row,
    );
  }
  const rows = [...unique.values()];
  let rawUsd = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let savedSum = 0;
  let savedCount = 0;
  let latencySum = 0;
  let latencyCount = 0;

  for (const row of rows) {
    if (row.costUsd !== null && Number.isFinite(row.costUsd)) rawUsd += row.costUsd;
    if (row.inputTokens !== null && Number.isFinite(row.inputTokens)) {
      totalInputTokens += row.inputTokens;
    }
    if (row.outputTokens !== null && Number.isFinite(row.outputTokens)) {
      totalOutputTokens += row.outputTokens;
    }
    if (row.savedPct != null && Number.isFinite(row.savedPct)) {
      savedSum += row.savedPct;
      savedCount += 1;
    }
    if (row.latencyMs != null && Number.isFinite(row.latencyMs)) {
      latencySum += row.latencyMs;
      latencyCount += 1;
    }
  }

  const usd = Number(rawUsd.toFixed(6));
  const eur = Number((usd * EUR_PER_USD).toFixed(6));
  const avgSavedPct = savedCount > 0 ? Math.round((savedSum / savedCount) * 10) / 10 : null;
  const avgLatencyMs = latencyCount > 0 ? Math.round(latencySum / latencyCount) : null;

  return { rows, usd, eur, totalInputTokens, totalOutputTokens, avgSavedPct, avgLatencyMs };
}
