import type { Evidence, Facts } from '../contracts/events';
import type { Catalog, Job } from '../contracts/snapshot';
import {
  addMonths,
  daysBetween,
  euros,
  getPart,
  shortDate,
  vatLabel,
  type Proposal,
} from './common';

const consumables = new Set(['FLUID', 'FILTR', 'JOINT', 'SONDE', 'THERM', 'CONTA', 'CONDO']);
const laborCents = 6500;
const claimWindowDays = 60;
const warranties = new Map<string, { months: number; step: string }>([
  ['Polarys', { months: 24, step: 'Prepare the claim on the manufacturer portal.' }],
  ['Glacéo', { months: 24, step: 'Attach a photo of the rating plate to the PDF form.' }],
  ['Vulcane', { months: 24, step: 'Prepare the PDF form and return of the defective part.' }],
  [
    'Frigonord',
    { months: 12, step: 'Prepare the email to the distributor with the serial number.' },
  ],
  [
    'Thermaline',
    { months: 12, step: 'Prepare the email to the distributor with the serial number.' },
  ],
  [
    'Inoxa',
    {
      months: 12,
      step: 'Restore access to the Inoxa distributor portal before submitting any claim.',
    },
  ],
  ['Kalda', { months: 12, step: 'Prepare the PDF form to send by email.' }],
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
          { table: 'documents/garanties_fabricants.md', id: asset.brand || 'Parts warranty' },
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
      title: `Warranty · ${part?.label ?? 'Part to identify'}`,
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
        'Conflicting declarations: verify installation and quantity before submitting a claim.',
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
        'A claim has already been submitted for this part on a linked work order. Justify a new replacement.',
      );
    } else if (!part) reasons.push('Identify the installed part in the catalog.');
    else if (!asset.id || !rule || !expiry || !asset.installed || asset.installed > job.date) {
      reasons.push('Verify the unit, manufacturer, and commissioning date.');
    } else if (part.brand !== asset.brand) {
      reasons.push('Confirm that this part is covered by the unit manufacturer.');
    } else if (line.quantity !== 1 || part.buyCents <= 0) {
      reasons.push('Justify the quantity and purchase price per replaced part.');
    } else {
      reasons.push(
        `${asset.brand}: ${rule.months}-month warranty since ${shortDate(asset.installed)}.`,
        `Replacement declared on ${shortDate(job.date)} (D+${elapsed}). Claim deadline up to D+${claimWindowDays} inclusive.`,
        rule.step,
      );
      if (asset.brand !== 'Inoxa') {
        proposal.status = 'draft';
        proposal.amountCents = part.buyCents + laborCents;
        proposal.basis = 'HT';
        reasons.push(
          `Estimated credit: ${euros(part.buyCents)} purchase + ${euros(laborCents)} labor ${vatLabel('HT')}. No claim submitted.`,
        );
      }
    }
    proposals.push(proposal);
  }
  return proposals;
}
