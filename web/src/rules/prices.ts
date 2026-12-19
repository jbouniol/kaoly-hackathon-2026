import type { Facts } from '../contracts/events';
import type { Branch, Catalog, Job } from '../contracts/snapshot';
import { daysBetween, euros, getPart, RATES, shortDate, vatLabel } from './common';
import type { Coverage } from './coverage';

export type PriceInput = {
  branch: Branch;
  date: string;
  type: Job['type'] | 'controle_etancheite' | 'visite_devis' | 'installation';
  status: 'terminee' | 'client_absent' | 'annulee';
  coverage: Coverage;
  minutes: number | null;
  parts: Facts['parts'];
  onCall?: boolean;
  reportDate?: string | null;
  asOf?: string;
};

export function priceParts(
  parts: Facts['parts'],
  catalog: Catalog,
): { amountCents: number | null; reasons: string[] } {
  const reasons: string[] = [];
  const needed = new Set(parts.filter((p) => p.state === 'needed').map((p) => p.ref));
  const installed = new Set<string>();
  if (needed.size) reasons.push('Parts to order are not billed.');
  let amountCents = 0;
  for (const { ref, state, quantity } of parts) {
    if (state === 'needed') continue;
    if (state !== 'installed')
      return { amountCents: null, reasons: ['Confirm whether the part was installed.'] };
    if (needed.has(ref) || installed.has(ref))
      return {
        amountCents: null,
        reasons: ['Same part declared multiple times: verify installation and quantity.'],
      };
    installed.add(ref);
    const part = getPart(catalog, ref);
    if (!part || part.sellCents <= 0)
      return {
        amountCents: null,
        reasons: ['Verify the part number and selling price.'],
      };
    // Fluids are sold by weight. Use grams before rounding each line to cents.
    const scale = part.family === 'FLUID' ? 1000 : 1;
    const units = Math.round(quantity * scale);
    if (units <= 0 || units / scale !== quantity)
      return {
        amountCents: null,
        reasons: [
          scale === 1
            ? 'Enter a whole number of parts.'
            : 'Verify the refrigerant weight to the nearest gram.',
        ],
      };
    const line = Math.round((units * part.sellCents) / scale);
    amountCents += line;
    reasons.push(
      `${part.label}: ${quantity.toLocaleString('en-GB')} × ${euros(part.sellCents)} = ${euros(line)} ${vatLabel('HT')}.`,
    );
  }
  return { amountCents, reasons };
}

export function billingWindow(date: string, reportDate: string | null | undefined, asOf: string) {
  if (date > asOf) return 'future';
  if (!reportDate || reportDate > asOf) return 'unavailable';
  if (reportDate < date) return 'invalid';
  return daysBetween(date, asOf) >= 42 ? 'closed' : 'open';
}

export function priceVisit(
  input: PriceInput,
  catalog: Catalog,
): {
  amountCents: number | null;
  reasons: string[];
  blocked: boolean;
} {
  const { branch, date, type, status, coverage, minutes, parts, onCall, reportDate, asOf } = input;
  const reasons: string[] = [];
  function result(amountCents: number | null, reason?: string) {
    if (reason) reasons.push(reason);
    return { amountCents, reasons, blocked: amountCents === null };
  }

  if (status === 'annulee') return result(0, 'Visit cancelled: nothing to bill.');
  if (type === 'visite_devis' && status === 'terminee')
    return result(0, 'Pre-quote visit is complimentary.');
  reasons.push(coverage.reason);
  if (coverage.blocked) return result(null);

  // Without a cutoff this is a visit-day valuation, not evidence of a receivable.
  if (asOf !== undefined) {
    const window = billingWindow(date, reportDate, asOf);
    if (window === 'future') return result(null, 'The visit is in the future.');
    if (window === 'unavailable')
      return result(null, `Report unavailable as of ${shortDate(asOf)}.`);
    if (window === 'invalid')
      return result(null, 'The report predates the visit. Verify the dates.');
    if (window === 'closed')
      return result(
        null,
        `D+${daysBetween(date, asOf)}: six-week cutoff reached. Confirm closure with accounting.`,
      );
    const monthEnd = new Date(date);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    const deadline = monthEnd.toISOString().slice(0, 10);
    if (asOf >= deadline)
      reasons.push(`Month-end deadline: ${shortDate(deadline)}. Check billing.`);
  }

  const { tier } = coverage;
  const rates = RATES[branch];
  const isReturn = type === 'revisite';
  if (status === 'client_absent') {
    if (parts.some((part) => part.state !== 'needed'))
      return result(null, 'Customer absent: verify the declared installation.');
    if (tier) return result(0, 'Customer absent under contract: nothing to bill.');
    if (isReturn || type === 'visite_devis')
      return result(
        null,
        'Customer absent on a visit with no travel charge: verify the work order.',
      );
    return result(
      rates.travel,
      `Customer absent: travel only, ${euros(rates.travel)} ${vatLabel('HT')}.`,
    );
  }
  if (type === 'installation') return result(null, 'Installation: verify the signed quote.');
  if (type === 'controle_etancheite') {
    return tier
      ? result(0, 'Leak test included.')
      : result(rates.leakTest, `Leak test flat fee: ${euros(rates.leakTest)} ${vatLabel('HT')}.`);
  }
  if (type === 'preventive') {
    return tier
      ? result(0, 'Preventive visit included. Check annual allowance.')
      : result(null, 'Out-of-contract preventive visit: verify the quote.');
  }

  let total = 0;
  if (isReturn) reasons.push('Return visit: travel not re-billed.');
  else if (tier) reasons.push('Travel included.');
  else {
    total += rates.travel;
    reasons.push(`Travel: ${euros(rates.travel)} ${vatLabel('HT')}.`);
  }
  if (!tier || (tier === 'Essentiel' && !isReturn)) {
    if (minutes === null || minutes <= 0 || !Number.isInteger(minutes))
      return result(null, 'Specify duration on site.');
    const billedMinutes = Math.max(60, Math.ceil(minutes / 30) * 30);
    const saturday = new Date(date).getUTCDay() === 6;
    const surcharge = saturday || onCall ? ` + 50% (${saturday ? 'Saturday' : 'on-call'})` : '';
    const labor = (billedMinutes / 60) * rates.hour * (saturday || onCall ? 1.5 : 1);
    total += labor;
    reasons.push(
      `Labor: ${minutes} min on site, ${billedMinutes} min billed at ${euros(rates.hour)}/h${surcharge} = ${euros(labor)} ${vatLabel('HT')}.`,
    );
  } else {
    reasons.push('Labor included.');
  }

  const priced = priceParts(parts, catalog);
  if (priced.amountCents !== null && tier === 'Premium') return result(0, 'Parts included.');
  reasons.push(...priced.reasons);
  return result(priced.amountCents === null ? null : total + priced.amountCents);
}
