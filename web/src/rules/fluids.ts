import type { Evidence, Facts } from '../contracts/events';
import type { Job } from '../contracts/snapshot';
import { addMonths, RATES, shortDate, type Proposal } from './common';
import type { Coverage } from './coverage';

// R290 and R744 are not fluorinated and fall outside this obligation.
const fluorinatedGwp = new Map([
  ['R404A', 3922],
  ['R134A', 1430],
  ['R452A', 2140],
  ['R449A', 1397],
]);
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });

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
      sources: [
        { table: 'documents/memo_fluides_frigorigenes_2026.md', id: 'Contrôle d’étanchéité' },
      ],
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
  if (!gwp)
    return blocked('Identifier le fluide', 'Vérifier le fluide sur la plaque signalétique.');
  const grams = asset.chargeGrams ?? facts.chargeGrams;
  if (grams === null || grams < 0) {
    return blocked(
      'Relever la charge sur la plaque',
      `Charge de ${asset.gas} inconnue. Impossible de déterminer si le contrôle est obligatoire.`,
    );
  }
  if (facts.chargeGrams !== null && facts.chargeGrams !== grams) {
    return blocked(
      'Vérifier la charge sur la plaque',
      'La charge déclarée diffère de celle du parc.',
    );
  }

  const co2Grams = grams * gwp;
  const months = inspectionMonths(co2Grams);
  if (!months && !facts.leakTestDone) return null;
  reasons.push(
    `${decimal.format(grams / 1000)} kg de ${asset.gas} × ${gwp} ÷ 1 000 = ${decimal.format(co2Grams / 1_000_000)} t éq. CO₂.`,
  );
  if (months) {
    reasons.push(`Contrôle obligatoire tous les ${months} mois.`);
    const last = asset.lastCheck;
    if (!last || last > job.date || (asset.installed && last < asset.installed)) {
      const missing =
        'Date du dernier contrôle absente ou incohérente. Vérifier le justificatif et le registre.';
      if (!facts.leakTestDone)
        return blocked('Demander le justificatif du dernier contrôle', missing);
      reasons.push(missing);
    } else {
      const due = addMonths(last, months);
      if (due > job.date && !facts.leakTestDone) return null;
      reasons.push(`Dernier contrôle le ${shortDate(last)}. Échéance le ${shortDate(due)}.`);
    }
  }

  if (facts.leakTestDone) {
    reasons.push('Contrôle déclaré. Valider la fiche avant toute inscription au registre.');
    return {
      ...base,
      kind: 'fluid_register',
      title: 'Vérifier le contrôle déclaré',
      status: 'pending',
    };
  }
  if (coverage.blocked) return blocked('Vérifier la prise en charge du contrôle', coverage.reason);
  reasons.push(coverage.reason);
  if (coverage.tier) {
    evidence.push({
      kind: 'observed',
      sources: [{ table: 'documents/conditions_contrats_2026.md', id: 'Contrôle d’étanchéité' }],
    });
    reasons.push(`Contrôle inclus dans la formule ${coverage.tier}, sans supplément.`);
    return {
      ...base,
      kind: 'fluid_included',
      title: 'Planifier le contrôle inclus',
      status: 'pending',
      amountCents: 0,
      basis: 'HT',
    };
  }
  evidence.push({
    kind: 'observed',
    sources: [{ table: 'documents/grille_tarifaire_2026.md', id: 'Contrôle d’étanchéité' }],
  });
  reasons.push('Offre distincte du dépannage. Aucun contrôle enregistré.');
  return {
    ...base,
    kind: 'fluid_offer',
    title: 'Proposer un contrôle d’étanchéité séparé',
    status: 'draft',
    amountCents: RATES[job.branch].leakTest,
    basis: 'HT',
  };
}
