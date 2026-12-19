import type { Evidence, Facts } from '../contracts/events';
import type { Catalog, Job, Part } from '../contracts/snapshot';
import { getPart, shortDate, type Proposal } from './common';
import type { Coverage } from './coverage';

function stockLine(part: Part): string {
  return `${part.label}: ${part.stock.Vénissieux} in Lyon, ${part.stock.Gennevilliers} in Paris.`;
}

/** priorReturns contains only resolved returns on the same asset with documented installations. */
export function findPriorReturn(job: Job) {
  const { parentVisit, expectedPart, priorReturns } = job;
  if (job.type !== 'revisite' || !expectedPart || !parentVisit) return undefined;
  return priorReturns.find(
    (item) =>
      item.id !== parentVisit.id &&
      item.outcome === 'resolu' &&
      item.date >= parentVisit.date &&
      item.date < job.date &&
      item.partRefs.includes(expectedPart),
  );
}

export function duplicateReview(job: Job, catalog: Catalog, coverage: Coverage): Proposal[] {
  const { parentVisit, expectedPart } = job;
  const prior = findPriorReturn(job);
  if (!prior || !expectedPart || !parentVisit) return [];
  const part = getPart(catalog, expectedPart);
  const sameSymptom =
    parentVisit.symptom.trim() && prior.symptom.trim() === parentVisit.symptom.trim();
  const evidence: Evidence[] = [
    { kind: 'inferred', sources: [...parentVisit.sources, ...prior.sources] },
  ];
  const title =
    part?.family === 'REGUL' ? 'Control board already replaced?' : 'Part already replaced?';
  return [
    {
      kind: 'duplicate_review',
      title: `${title} Check before returning.`,
      queue: 'field',
      status: 'pending',
      basis: null,
      amountCents: null,
      evidence,
      reasons: [
        `Diagnosis on ${shortDate(parentVisit.date)} followed by a resolved return visit on ${shortDate(prior.date)}: same unit and same part${sameSymptom ? ', same symptom' : ''}.`,
        'Probable match. Check both work orders with dispatch before departure. Nothing cancelled.',
        coverage.reason,
      ],
    },
    {
      kind: 'transfer',
      title: 'Hold part transfer',
      queue: 'parts',
      status: 'blocked',
      basis: null,
      amountCents: null,
      evidence,
      reasons: [
        part ? stockLine(part) : 'Part number to verify with the warehouse.',
        'Installation already documented. Do not transfer or re-bill without checking the return visit.',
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
      reasons.push('Confirm the part number with the warehouse.');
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
      reasons.push('Insufficient local stock. Check the van or incoming supply.');
    }
  }
  if (!refs.size && !eta) {
    blocked = true;
    reasons.push('Specify the requested part and quantity.');
  }
  if (job.roster !== 'travail') {
    blocked = true;
    reasons.push('Confirm technician availability on the schedule.');
  }
  if (job.status === 'en_attente_piece') {
    blocked = true;
    reasons.push('Delivery pending. Stock on hand does not confirm receipt.');
  }
  if (eta) {
    const state = job.status === 'en_cours' ? 'Visit in progress' : 'Scheduled slot';
    reasons.push(`${state}: ${shortDate(job.date)}, ${job.slot}. No confirmed arrival time.`);
  } else {
    reasons.push(
      `Priority ${job.priority}. Confirm delivery and check other slots with dispatch. Nothing reserved.`,
    );
  }
  return {
    queue: eta ? 'field' : 'parts',
    kind: eta ? 'eta' : 'stock',
    title: eta ? 'Check scheduled slot' : 'Check part availability',
    status: blocked ? 'blocked' : 'pending',
    amountCents: null,
    basis: null,
    evidence,
    reasons,
  };
}
