import type { Evidence, Facts } from '../contracts/events';
import type { Job } from '../contracts/snapshot';
import { addMonths, RATES, shortDate, TIER_LABELS, type Proposal } from './common';
import type { Coverage } from './coverage';

// R290 and R744 are not fluorinated and fall outside this obligation.
const fluorinatedGwp = new Map([
  ['R404A', 3922],
  ['R134A', 1430],
  ['R452A', 2140],
  ['R449A', 1397],
]);
const decimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 });

export function inspectionMonths(co2Grams: number): 6 | 12 | null {
  if (co2Grams > 50_000_000) return 6;
  return co2Grams > 5_000_000 ? 12 : null;
}

export function fluidAction(job: Job, facts: Facts, coverage: Coverage): Proposal | null {
  const { asset } = job;
  const gas = asset.gas?.trim().toUpperCase();
  if (gas === 'R290' || gas === 'R744') return null;
  if (!gas && asset.chargeGrams === null && facts.chargeGrams === null && !facts.leakTestDone)
    return null;

  const evidence: Evidence[] = [
    {
      kind: 'observed',
      sources: [{ table: 'documents/memo_fluides_frigorigenes_2026.md', id: 'Leak test' }],
    },
  ];

  const reasons: string[] = [];
  const base = { queue: 'field', amountCents: null, basis: null, evidence, reasons } as const;
  function blocked(title: string, reason: string): Proposal {
    return {
      ...base,
      kind: 'fluid_review',
      status: 'blocked',
      title,
      reasons: [...reasons, reason],
    };
  }

  const gwp = gas && fluorinatedGwp.get(gas);
  if (!gwp) return blocked('Identify refrigerant', 'Check the refrigerant on the rating plate.');
  const grams = asset.chargeGrams ?? facts.chargeGrams;
  if (grams === null || grams < 0) {
    return blocked(
      'Read charge from rating plate',
      `${asset.gas} charge is unknown. Cannot determine whether a leak test is required.`,
    );
  }
  if (facts.chargeGrams !== null && facts.chargeGrams !== grams) {
    return blocked(
      'Verify charge on rating plate',
      'The declared charge differs from the asset register.',
    );
  }

  const co2Grams = grams * gwp;
  const months = inspectionMonths(co2Grams);
  if (!months && !facts.leakTestDone) return null;
  reasons.push(
    `${decimal.format(grams / 1000)} kg of ${asset.gas} × ${gwp} ÷ 1,000 = ${decimal.format(co2Grams / 1_000_000)} t CO₂ eq.`,
  );
  if (months) {
    reasons.push(`Mandatory leak test every ${months} months.`);
    const last = asset.lastCheck;
    if (!last || last > job.date || (asset.installed && last < asset.installed)) {
      const missing =
        'Last leak test date is missing or inconsistent. Check the certificate and the register.';
      if (!facts.leakTestDone) return blocked('Request proof of last leak test', missing);
      reasons.push(missing);
    } else {
      const due = addMonths(last, months);
      if (due > job.date && !facts.leakTestDone) return null;
      reasons.push(`Last leak test on ${shortDate(last)}. Due on ${shortDate(due)}.`);
    }
  }

  if (facts.leakTestDone) {
    reasons.push('Leak test declared. Validate the record before entering it in the register.');
    return {
      ...base,
      kind: 'fluid_register',
      title: 'Verify declared leak test',
      status: 'pending',
    };
  }
  if (coverage.blocked) return blocked('Verify leak test coverage', coverage.reason);
  reasons.push(coverage.reason);
  if (coverage.tier) {
    evidence.push({
      kind: 'observed',
      sources: [{ table: 'documents/conditions_contrats_2026.md', id: 'Leak test' }],
    });
    reasons.push(
      `Leak test included in the ${TIER_LABELS[coverage.tier]} plan, at no extra charge.`,
    );
    return {
      ...base,
      kind: 'fluid_included',
      title: 'Schedule included leak test',
      status: 'pending',
      amountCents: 0,
      basis: 'HT',
    };
  }
  evidence.push({
    kind: 'observed',
    sources: [{ table: 'documents/grille_tarifaire_2026.md', id: 'Leak test' }],
  });
  reasons.push('Separate offer from the repair visit. No leak test recorded.');
  return {
    ...base,
    kind: 'fluid_offer',
    title: 'Offer a separate leak test',
    status: 'draft',
    amountCents: RATES[job.branch].leakTest,
    basis: 'HT',
  };
}
