import type { Action } from '../contracts/events';
import type { Catalog, Part } from '../contracts/snapshot';

export type Proposal = Omit<Action, 'id' | 'caseId' | 'version'>;

export const SCHEDULE_START = '2026-12-01';
export const RULES_VERSION = '2026.1';
export const CAPEX_LIMIT = 1_000_000;

export const BASIS_LABELS = { HT: 'excl. VAT', TTC: 'incl. VAT' } as const;
export function vatLabel(basis: 'HT' | 'TTC'): string {
  return BASIS_LABELS[basis];
}

export const TIER_LABELS = {
  Essentiel: 'Essential',
  Confort: 'Comfort',
  Premium: 'Premium',
} as const;

export const ASSET_TYPE_LABELS: Record<string, string> = {
  'Armoire réfrigérée': 'Refrigerated cabinet',
  'Cellule de refroidissement': 'Blast chiller',
  'Chambre froide négative': 'Walk-in freezer',
  'Chambre froide positive': 'Walk-in cooler',
  'Four mixte': 'Combi oven',
  'Fourneau / plaque': 'Range / cooktop',
  'Groupe de condensation': 'Condensing unit',
  "Hotte d'extraction": 'Extraction hood',
  'Lave-vaisselle à capot': 'Hood dishwasher',
  'Machine à glaçons': 'Ice maker',
  'Saladette / table réfrigérée': 'Saladette / prep fridge',
  'Vitrine réfrigérée': 'Refrigerated display case',
};
export function assetTypeLabel(type: string): string {
  return Object.hasOwn(ASSET_TYPE_LABELS, type) ? ASSET_TYPE_LABELS[type] : type;
}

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
const exactEuros = new Intl.NumberFormat('en-GB', { ...currency, maximumFractionDigits: 0 });
const withCents = new Intl.NumberFormat('en-GB', currency);
export function euros(cents: number): string {
  return (cents % 100 ? withCents : exactEuros).format(cents / 100);
}

export function getPart(catalog: Catalog, ref: string): Part | undefined {
  return Object.hasOwn(catalog.parts, ref) ? catalog.parts[ref] : undefined;
}

export function normalizeText(text: string): string {
  return text.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');
}

export function formatKg(grams: number): string {
  return `${(grams / 1000).toLocaleString('en-GB')} kg`;
}

export const ACTION_STATUS_LABELS: Record<Action['status'], string> = {
  draft: 'Draft',
  pending: 'To approve',
  blocked: 'To verify',
  approved: 'Approved',
  rejected: 'Rejected',
  applied_internal: 'Internal task created',
};

export const DEMO_SCENARIOS = [
  { jobId: 'PLAN-2026-0001', label: 'Dylan · Probable duplicate' },
  { jobId: 'PLAN-2026-0157', label: 'Yasmine · R404A out of contract' },
] as const;

const PRIORITY_RANK: Record<string, number> = { P1: 0, P2: 1, P3: 2 };
const STATUS_RANK: Record<string, number> = { en_cours: 0, en_attente_piece: 1, planifiee: 2 };

export function sortJobs<
  T extends { date: string; slot: string; priority: string; status: string; clientName: string },
>(jobs: readonly T[]): T[] {
  return [...jobs].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const bySlot = a.slot.localeCompare(b.slot);
    if (bySlot !== 0) return bySlot;
    const byPriority = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
    if (byPriority !== 0) return byPriority;
    const byStatus = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
    if (byStatus !== 0) return byStatus;
    return a.clientName.localeCompare(b.clientName, 'fr', { sensitivity: 'base' });
  });
}
