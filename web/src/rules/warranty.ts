import type { Evidence, Facts } from '../contracts/events';
import type { Catalog, Job } from '../contracts/snapshot';
import { addMonths, daysBetween, euros, getPart, shortDate, type Proposal } from './common';

const consumables = new Set(['FLUID', 'FILTR', 'JOINT', 'SONDE', 'THERM', 'CONTA', 'CONDO']);
const laborCents = 6500;
const claimWindowDays = 60;
const warranties = new Map<string, { months: number; step: string }>([
  ['Polarys', { months: 24, step: 'Préparer la demande sur le portail fabricant.' }],
  ['Glacéo', { months: 24, step: 'Joindre la photo de la plaque signalétique au formulaire PDF.' }],
  [
    'Vulcane',
    { months: 24, step: 'Préparer le formulaire PDF et le retour de la pièce défectueuse.' },
  ],
  [
    'Frigonord',
    { months: 12, step: 'Préparer le courriel au distributeur avec le numéro de série.' },
  ],
  [
    'Thermaline',
    { months: 12, step: 'Préparer le courriel au distributeur avec le numéro de série.' },
  ],
  [
    'Inoxa',
    { months: 12, step: 'Rétablir l’accès au portail distributeur Inoxa avant tout dépôt.' },
  ],
  ['Kalda', { months: 12, step: 'Préparer le formulaire PDF à transmettre par courriel.' }],
]);

export function warrantyActions(
  job: Job,
  facts: Facts,
  catalog: Catalog,
  asOf: string = job.date,
): Proposal[] {
  const elapsed = daysBetween(job.date, asOf);
  if (!Number.isInteger(elapsed) || elapsed < 0 || elapsed > claimWindowDays) return [];

  const { asset } = job;
  const rule = warranties.get(asset.brand);
  const expiry = asset.installed && rule ? addMonths(asset.installed, rule.months) : null;
  if (expiry && job.date > expiry) return [];

  const proposals: Proposal[] = [];
  const seen = new Set<string>();
  for (const line of facts.parts) {
    if (line.state !== 'installed') continue;
    const ref = line.ref.trim().toUpperCase();
    if (seen.has(ref)) continue;
    seen.add(ref);
    const part = getPart(catalog, ref);
    if (part && consumables.has(part.family)) continue;
    if (catalog.claims.some((claim) => claim.visitId === job.id && claim.ref === ref)) continue;

    const evidence: Evidence[] = [
      {
        kind: 'observed',
        sources: [
          { table: 'documents/garanties_fabricants.md', id: asset.brand || 'Garantie pièces' },
        ],
      },
    ];
    if (part)
      evidence.push({
        kind: 'observed',
        sources: [{ table: 'stock/catalogue_pieces.csv', id: ref, field: 'prix_achat_ht' }],
      });
    const proposal: Proposal = {
      kind: `warranty:${ref}`,
      queue: 'parts',
      title: `Garantie · ${part?.label ?? 'Pièce à identifier'}`,
      status: 'blocked',
      amountCents: null,
      basis: null,
      evidence,
      reasons: [],
    };
    const reasons = proposal.reasons;
    const relatedClaim = catalog.claims.find(
      (claim) =>
        claim.assetId === asset.id &&
        claim.ref === ref &&
        (claim.visitId === job.parentVisitId ||
          job.priorReturns.some((visit) => visit.id === claim.visitId)),
    );
    const conflict = facts.parts.some(
      (other) =>
        other.ref.trim().toUpperCase() === ref &&
        (other.state !== line.state || other.quantity !== line.quantity),
    );
    if (conflict) {
      reasons.push(
        'Déclarations contradictoires : vérifier la pose et la quantité avant une demande.',
      );
    } else if (relatedClaim) {
      evidence.push({
        kind: 'observed',
        sources: [
          {
            table: 'stock/garanties_constructeur.csv',
            id: relatedClaim.visitId,
            field: 'intervention_id',
          },
        ],
      });
      reasons.push(
        'Demande déjà déposée pour cette pièce sur un bon lié. Justifier un nouveau remplacement.',
      );
    } else if (!part) reasons.push('Identifier la pièce posée dans le catalogue.');
    else if (!asset.id || !rule || !expiry || !asset.installed || asset.installed > job.date) {
      reasons.push('Vérifier la machine, le fabricant et la date de mise en service.');
    } else if (part.brand !== asset.brand) {
      reasons.push('Confirmer la prise en charge de cette pièce par le fabricant de la machine.');
    } else if (line.quantity !== 1 || part.buyCents <= 0) {
      reasons.push('Justifier la quantité et le prix d’achat par pièce remplacée.');
    } else {
      reasons.push(
        `${asset.brand} : ${rule.months} mois de garantie depuis le ${shortDate(asset.installed)}.`,
        `Remplacement déclaré le ${shortDate(job.date)} (J+${elapsed}). Dépôt jusqu’à J+${claimWindowDays} inclus.`,
        rule.step,
      );
      if (asset.brand !== 'Inoxa') {
        proposal.status = 'draft';
        proposal.amountCents = part.buyCents + laborCents;
        proposal.basis = 'HT';
        reasons.push(
          `Avoir estimé : ${euros(part.buyCents)} d’achat + ${euros(laborCents)} de main-d’œuvre HT. Aucun dépôt effectué.`,
        );
      }
    }
    proposals.push(proposal);
  }
  return proposals;
}
