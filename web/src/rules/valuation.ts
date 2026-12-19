import type { BillingVisit, Catalog, Metric } from '../contracts/snapshot';
import { coverage } from './coverage';
import { billingWindow, priceVisit } from './prices';

/** Raw non-direct visits are candidates for investigation, never booked receivables. */
export function valueVisits(visits: BillingVisit[], catalog: Catalog, asOf: string) {
  const exclusions = {
    duplicate: 0,
    linked: 0,
    proposed: 0,
    ambiguous: 0,
    future: 0,
    unavailable: 0,
    invalid: 0,
    unproven: 0,
    notBillable: 0,
  };
  const aggregateRanges = {
    open: { count: 0, lowerCents: 0, upperCents: 0 },
    closed: { count: 0, lowerCents: 0, upperCents: 0 },
  };
  const counts = new Map<string, number>();
  for (const visit of visits) counts.set(visit.id, (counts.get(visit.id) ?? 0) + 1);
  const valuedCases = visits.flatMap((visit) => {
    const { id, branch, date, match, sources, reportDate } = visit;
    // A conflicting duplicate must not be resolved by the input order.
    if (counts.get(id) !== 1) {
      exclusions.duplicate++;
      return [];
    }
    if (match === 'linked') {
      exclusions.linked++;
      return [];
    }
    const window = billingWindow(date, reportDate, asOf);
    if (window !== 'closed' && window !== 'open') {
      exclusions[window]++;
      return [];
    }
    const cover = coverage({
      ...visit,
      asset: { id: visit.assetId ?? '', contractId: visit.contractId },
    });
    // Closed visits get a counterfactual visit-day tariff only, never an invoice action.
    const { amountCents } = priceVisit(
      {
        branch,
        date,
        type: visit.type,
        status: visit.status,
        minutes: visit.minutes,
        coverage: cover,
        parts: visit.parts.map((line) => ({ ...line, state: 'installed' })),
      },
      catalog,
    );
    if (amountCents === null) {
      exclusions.unproven++;
      return [];
    }
    if (match !== 'unmatched') exclusions[match]++;
    else if (!amountCents) {
      exclusions.notBillable++;
      return [];
    } else {
      aggregateRanges[window].count++;
      aggregateRanges[window].upperCents += amountCents;
    }
    return [{ id, branch, date, window, match, amountCents, basis: 'HT', sources }];
  });

  const metrics: Metric[] = (['open', 'closed'] as const).map((window) => {
    const { count, upperCents } = aggregateRanges[window];
    const limit = window === 'open' ? 'avant J+42, à vérifier' : 'dès J+42, forclos par prudence';
    const examples = valuedCases
      .filter((v) => v.window === window && v.match === 'unmatched')
      .slice(0, 2);
    return {
      key: `billing_${window}`,
      value: upperCents,
      unit: 'centimes HT',
      from: '2024-12-01',
      to: asOf,
      numerator: count,
      denominator: visits.length,
      evidenceKind: 'scenario',
      formula: `Plafond théorique ${limit}. Somme des tarifs 2026 des bons à montant positif sans rapprochement, rapport disponible et couverture vérifiable. Décompte sur les bons sans lien direct. Aucun encaissement présumé.`,
      sources: [
        ...examples.flatMap((v) => v.sources),
        { table: 'documents/grille_tarifaire_2026.md', id: 'Tarifs 2026' },
        { table: 'documents/conditions_contrats_2026.md', id: 'Facturation' },
      ],
    };
  });
  return { valuedCases, aggregateRanges, exclusions, metrics };
}
