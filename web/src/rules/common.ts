import type { Action } from '../contracts/events';
import type { Catalog, Part } from '../contracts/snapshot';

export type Proposal = Omit<Action, 'id' | 'caseId' | 'version'>;

export const SCHEDULE_START = '2026-12-01';
export const RULES_VERSION = '2026.1';
export const CAPEX_LIMIT = 1_000_000;

// 2026 rates, in cents before VAT. A leak test is never part of a repair subtotal.
export const RATES = {
  Gennevilliers: { travel: 7900, hour: 9200, leakTest: 14500 },
  Vénissieux: { travel: 6900, hour: 8600, leakTest: 13500 },
} as const;

// These ISO dates represent Paris civil days, not instants. Clamp month ends.
export function addMonths(date: string, months: number): string {
  const target = new Date(date);
  const day = target.getUTCDate();
  target.setUTCMonth(target.getUTCMonth() + months + 1, 0);
  target.setUTCDate(Math.min(day, target.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

export function daysBetween(earlier: string, later: string): number {
  return (Date.parse(later) - Date.parse(earlier)) / 86_400_000;
}

export function shortDate(date: string): string {
  return date.split('-').reverse().join('/');
}

const currency = { style: 'currency', currency: 'EUR' } as const;
const exactEuros = new Intl.NumberFormat('fr-FR', { ...currency, maximumFractionDigits: 0 });
const withCents = new Intl.NumberFormat('fr-FR', currency);
export function euros(cents: number): string {
  return (cents % 100 ? withCents : exactEuros).format(cents / 100);
}

export function getPart(catalog: Catalog, ref: string): Part | undefined {
  return Object.hasOwn(catalog.parts, ref) ? catalog.parts[ref] : undefined;
}
