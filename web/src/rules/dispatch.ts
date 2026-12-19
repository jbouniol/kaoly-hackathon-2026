import type { Evidence, Facts } from '../contracts/events';
import type { Catalog, Job, Part } from '../contracts/snapshot';
import { getPart, shortDate, type Proposal } from './common';
import type { Coverage } from './coverage';

function stockLine(part: Part): string {
  return `${part.label} : ${part.stock.Vénissieux} à Lyon, ${part.stock.Gennevilliers} à Paris.`;
}

/** priorReturns contains only resolved returns on the same asset with documented installations. */
export function duplicateReview(job: Job, catalog: Catalog, coverage: Coverage): Proposal[] {
  const { parentVisit, expectedPart, priorReturns } = job;
  if (job.type !== 'revisite' || !expectedPart || !parentVisit) return [];
  const prior = priorReturns.find(
    (item) =>
      item.id !== parentVisit.id &&
      item.outcome === 'resolu' &&
      item.date >= parentVisit.date &&
      item.date < job.date &&
      item.partRefs.includes(expectedPart),
  );
  if (!prior) return [];
  const part = getPart(catalog, expectedPart);
  const sameSymptom =
    parentVisit.symptom.trim() && prior.symptom.trim() === parentVisit.symptom.trim();
  const evidence: Evidence[] = [
    { kind: 'inferred', sources: [...parentVisit.sources, ...prior.sources] },
  ];
  const title = part?.family === 'REGUL' ? 'Carte déjà remplacée ?' : 'Pièce déjà remplacée ?';
  return [
    {
      kind: 'duplicate_review',
      title: `${title} Vérifier avant de repartir.`,
      queue: 'field',
      status: 'pending',
      basis: null,
      amountCents: null,
      evidence,
      reasons: [
        `Diagnostic du ${shortDate(parentVisit.date)} puis retour résolu le ${shortDate(prior.date)} : même machine et même pièce${sameSymptom ? ', même symptôme' : ''}.`,
        'Rapprochement probable. Vérifier les deux bons avec le dispatch avant le départ. Aucune annulation.',
        coverage.reason,
      ],
    },
    {
      kind: 'transfer',
      title: 'Suspendre le transfert de la pièce',
      queue: 'parts',
      status: 'blocked',
      basis: null,
      amountCents: null,
      evidence,
      reasons: [
        part ? stockLine(part) : 'Référence à vérifier au magasin.',
        'Pose déjà documentée. Ne pas transférer ni refacturer sans vérifier le retour.',
      ],
    },
  ];
}

export function dispatchReview(job: Job, facts: Facts, catalog: Catalog): Proposal | null {
  const needs = facts.parts.filter((line) => line.state === 'needed');
  const refs = new Set(needs.map((line) => line.ref));
  if (job.expectedPart) refs.add(job.expectedPart);
  const eta = facts.intent === 'eta';
  if (!refs.size && !eta && facts.intent !== 'part') return null;
  const reasons: string[] = [];
  const evidence: Evidence[] = [];
  let blocked = false;
  for (const ref of refs) {
    const part = getPart(catalog, ref);
    if (!part) {
      blocked = true;
      reasons.push('Référence à préciser avec le magasin.');
      continue;
    }
    if (ref !== job.expectedPart)
      evidence.push({
        kind: 'observed',
        sources: [{ table: 'stock/stock_magasins.csv', id: ref }],
      });
    reasons.push(stockLine(part));
    const requested = needs
      .filter((line) => line.ref === ref)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (part.stock[job.branch] < (requested || 1)) {
      blocked = true;
      reasons.push('Quantité locale insuffisante. Vérifier le véhicule ou l’approvisionnement.');
    }
  }
  if (!refs.size && !eta) {
    blocked = true;
    reasons.push('Préciser la pièce et la quantité demandées.');
  }
  if (job.roster !== 'travail') {
    blocked = true;
    reasons.push('Disponibilité du technicien à confirmer au planning.');
  }
  if (job.status === 'en_attente_piece') {
    blocked = true;
    reasons.push('Livraison en attente. Le stock ne prouve pas la réception.');
  }
  if (eta) {
    const state = job.status === 'en_cours' ? 'Intervention en cours' : 'Créneau prévu';
    reasons.push(
      `${state} : ${shortDate(job.date)}, ${job.slot}. Pas d’heure d’arrivée confirmée.`,
    );
  } else {
    reasons.push(
      `Priorité ${job.priority}. Confirmer la livraison et vérifier les autres créneaux avec le dispatch. Aucune réservation.`,
    );
  }
  return {
    queue: eta ? 'field' : 'parts',
    kind: eta ? 'eta' : 'stock',
    title: eta ? 'Vérifier le créneau prévu' : 'Vérifier la disponibilité des pièces',
    status: blocked ? 'blocked' : 'pending',
    amountCents: null,
    basis: null,
    evidence,
    reasons,
  };
}
