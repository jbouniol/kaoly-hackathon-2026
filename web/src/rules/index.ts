import type { Action, Evidence, Facts } from '../contracts/events';
import type { Catalog, Job } from '../contracts/snapshot';
import { initialPolicy, type Policy } from '../contracts/policy';
import { getPart, type Proposal } from './common';
import { quoteVisa } from './governance';
import { coverage, type Coverage } from './coverage';
import { dispatchReview, duplicateReview } from './dispatch';
import { fluidAction } from './fluids';
import { priceParts, priceVisit } from './prices';
import { warrantyActions } from './warranty';

function pricingEvidence(parts: Facts['parts'], catalog: Catalog): Evidence[] {
  return [
    {
      kind: 'observed',
      sources: [
        { table: 'documents/grille_tarifaire_2026.md', id: '2026 rates' },
        { table: 'documents/conditions_contrats_2026.md', id: 'Coverage and returns' },
        ...parts
          .filter(({ ref }) => getPart(catalog, ref))
          .map(({ ref }) => ({
            table: 'stock/catalogue_pieces.csv',
            id: ref,
            field: 'prix_vente_ht',
          })),
      ],
    },
  ];
}

function quote(facts: Facts, catalog: Catalog, cover: Coverage, policy: Policy): Proposal {
  const items = facts.parts.filter((line) => line.state === 'needed');
  if (cover.tier === 'Premium') {
    return {
      kind: 'quote',
      queue: 'field',
      title: 'Verify quote scope',
      status: 'blocked',
      amountCents: null,
      basis: null,
      reasons: [
        cover.reason,
        'Parts are included in the Premium plan. Justify any out-of-contract work before pricing it.',
      ],
      evidence: pricingEvidence([], catalog),
    };
  }
  const uncertain = facts.parts.some(
    (line) =>
      line.state === 'unknown' ||
      (line.state === 'installed' && items.some((item) => item.ref === line.ref)),
  );
  const estimate =
    items.length && !uncertain
      ? priceParts(
          items.map((line) => ({ ...line, state: 'installed' })),
          catalog,
        )
      : { amountCents: null, reasons: ['Specify the items required and their quantity.'] };
  const { amountCents, reasons } = estimate;
  const visa = quoteVisa(amountCents, policy);
  return {
    kind: 'quote',
    queue: 'field',
    title: 'Prepare parts quote',
    status: amountCents === null ? 'blocked' : 'draft',
    amountCents,
    basis: amountCents === null ? null : 'HT',
    reasons: [
      ...reasons,
      'Pre-quote visit is complimentary. Any labor to be quoted separately.',
      ...(visa ? [visa] : []),
    ],
    evidence: pricingEvidence(items, catalog),
  };
}

function invoice(job: Job, facts: Facts, catalog: Catalog, cover: Coverage): Proposal {
  const planned = job.status !== 'en_cours';
  const { amountCents, reasons } = planned
    ? {
        amountCents: null,
        reasons: [
          cover.reason,
          'The schedule does not confirm that the visit has started. Verify the work order before calculating.',
        ],
      }
    : priceVisit(
        {
          branch: job.branch,
          date: job.date,
          type: job.type,
          status: 'terminee',
          coverage: cover,
          minutes: facts.minutes,
          parts: facts.parts,
        },
        catalog,
      );
  return {
    kind: 'invoice',
    queue: 'field',
    title: amountCents === null ? 'Complete work order before billing' : 'Draft invoice',
    status: amountCents === null ? 'blocked' : 'draft',
    amountCents,
    basis: amountCents === null ? null : 'HT',
    reasons: [
      ...reasons,
      facts.completed === true
        ? 'Completion declared. Report to be validated; no invoice issued.'
        : 'Provisional estimate. Completion and report to be confirmed.',
    ],
    evidence: pricingEvidence(
      facts.parts.filter((line) => line.state === 'installed'),
      catalog,
    ),
  };
}

export function evaluate(
  job: Job,
  facts: Facts,
  catalog: Catalog,
  caseId: string,
  policy: Policy = initialPolicy,
): Action[] {
  const declarations: Facts = {
    ...facts,
    parts: facts.parts.map((line) => ({ ...line, ref: line.ref.trim().toUpperCase() })),
  };
  const cover = coverage(job);
  const proposals = duplicateReview(job, catalog, cover);
  const duplicate = proposals.length > 0;
  if (!duplicate && !cover.blocked) {
    if (declarations.intent === 'quote')
      proposals.push(quote(declarations, catalog, cover, policy));
    else if (
      declarations.intent === 'report' ||
      declarations.minutes !== null ||
      declarations.completed ||
      declarations.parts.some((p) => p.state === 'installed')
    ) {
      proposals.push(invoice(job, declarations, catalog, cover));
    }
    const dispatch = dispatchReview(job, declarations, catalog);
    if (dispatch) proposals.push(dispatch);
    if (job.status === 'en_cours') proposals.push(...warrantyActions(job, declarations, catalog));
  }
  if (cover.blocked) {
    proposals.push({
      queue: 'contracts',
      kind: 'coverage',
      status: 'blocked',
      title: 'Verify unit contract',
      reasons: [cover.reason],
      amountCents: null,
      basis: null,
      evidence: [],
    });
  }
  const fluid = cover.blocked ? null : fluidAction(job, declarations, cover);
  if (fluid && (!duplicate || fluid.status === 'blocked')) proposals.push(fluid);
  if (!proposals.some((item) => item.queue === 'field' && item.status === 'pending')) {
    proposals.push({
      queue: 'field',
      kind: 'review',
      status: 'pending',
      title: 'Verify work order',
      reasons: [cover.reason, 'Check the note and supporting documents with the technician.'],
      amountCents: null,
      basis: null,
      evidence: [],
    });
  }
  return proposals.map((item) => ({
    ...item,
    id: `${caseId}:${item.kind}`,
    caseId,
    version: 1,
    evidence: [
      { kind: 'observed', sources: job.sources },
      ...item.evidence,
      { kind: 'declared', sources: [{ table: 'facts', id: caseId }] },
    ],
  }));
}
