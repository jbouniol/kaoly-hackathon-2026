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
        { table: 'documents/grille_tarifaire_2026.md', id: 'Tarifs 2026' },
        { table: 'documents/conditions_contrats_2026.md', id: 'Couverture et retours' },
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
      title: 'Vérifier le périmètre du devis',
      status: 'blocked',
      amountCents: null,
      basis: null,
      reasons: [
        cover.reason,
        'Pièces incluses dans la formule Premium. Justifier toute prestation hors contrat avant de la chiffrer.',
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
      : { amountCents: null, reasons: ['Préciser les articles à prévoir et leur quantité.'] };
  const { amountCents, reasons } = estimate;
  const visa = quoteVisa(amountCents, policy);
  return {
    kind: 'quote',
    queue: 'field',
    title: 'Préparer le devis des pièces',
    status: amountCents === null ? 'blocked' : 'draft',
    amountCents,
    basis: amountCents === null ? null : 'HT',
    reasons: [
      ...reasons,
      'Visite avant devis offerte. Main-d’œuvre éventuelle à chiffrer séparément.',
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
          'Le planning ne confirme pas le début de l’intervention. Vérifier le bon avant tout calcul.',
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
    title: amountCents === null ? 'Compléter le bon avant facturation' : 'Brouillon de facturation',
    status: amountCents === null ? 'blocked' : 'draft',
    amountCents,
    basis: amountCents === null ? null : 'HT',
    reasons: [
      ...reasons,
      facts.completed === true
        ? 'Fin déclarée. Rapport à valider, aucune facture émise.'
        : 'Estimation provisoire. Fin et rapport à confirmer.',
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
      title: 'Vérifier le contrat de la machine',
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
      title: 'Vérifier le bon d’intervention',
      reasons: [cover.reason, 'Contrôler la note et les justificatifs avec le technicien.'],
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
