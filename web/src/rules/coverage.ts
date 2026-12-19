import type { Job } from '../contracts/snapshot';
import { addMonths, SCHEDULE_START, shortDate } from './common';

export type Coverage = {
  tier: NonNullable<Job['contract']>['tier'] | null;
  blocked: boolean;
  reason: string;
};

function review(reason: string): Coverage {
  return { tier: null, blocked: true, reason };
}

export function coverage({
  asset,
  clientRef,
  contract,
  date,
  sources,
}: Pick<Job, 'clientRef' | 'contract' | 'date'> & {
  asset: Pick<Job['asset'], 'id' | 'contractId'>;
  sources?: Job['sources'];
}): Coverage {
  if (sources?.some((s) => s.table === 'parc/parc_equipements.csv' && s.field === 'client_ref')) {
    return review('Le parc et le bon désignent deux clients différents pour cette machine.');
  }
  if (!/^EQ-\d+$/.test(asset.id) || !clientRef.trim()) {
    return review('Identifier la machine et son client dans le parc.');
  }
  if (!contract && asset.contractId === null) {
    return {
      tier: null,
      blocked: false,
      reason: 'Hors contrat : aucun contrat rattaché à cette machine.',
    };
  }
  if (!contract || !asset.contractId || contract.id !== asset.contractId) {
    return review('Vérifier le contrat rattaché à cette machine dans le parc.');
  }
  if (contract.clientRef !== clientRef) {
    return review('Le contrat de cette machine désigne un autre client.');
  }

  // Status is observed at export; historical coverage includes both boundary days.
  const { start, end, tier, status } = contract;
  if ((end && end < start) || (!end && status !== 'actif')) {
    return review('Vérifier les dates du contrat avant de facturer.');
  }
  if (date >= SCHEDULE_START && end && date <= end && status !== 'actif') {
    return review(
      `Contrat signalé ${status} malgré une fin au ${shortDate(end)}. Vérifier la couverture.`,
    );
  }
  if (date < start) {
    return {
      tier: null,
      blocked: false,
      reason: `Hors contrat : ${tier} débute le ${shortDate(start)}.`,
    };
  }
  if (end && date > end) {
    if (status === 'actif')
      return review(
        `Contrat indiqué actif malgré une fin au ${shortDate(end)}. Vérifier le renouvellement.`,
      );
    const outcome = status === 'résilié' ? 'résilié' : 'échu';
    return {
      tier: null,
      blocked: false,
      reason: `${tier} ${outcome} le ${shortDate(end)}. Intervention hors contrat.`,
    };
  }

  let reason = `${tier} couvre cette machine le ${shortDate(date)}.`;
  if (start >= '2023-01-01' && status === 'actif') {
    const deadline = end
      ? `au plus tard le ${shortDate(addMonths(end, -1))}`
      : 'un mois avant l’échéance';
    reason += ` Reconduction expresse : envoyer la proposition ${deadline}.`;
  }
  return { tier, blocked: false, reason };
}
