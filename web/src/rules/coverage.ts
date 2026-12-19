import type { Job } from '../contracts/snapshot';
import { addMonths, SCHEDULE_START, shortDate, TIER_LABELS } from './common';

export type Coverage = {
  tier: NonNullable<Job['contract']>['tier'] | null;
  blocked: boolean;
  reason: string;
};

const CONTRACT_STATUS_LABELS = {
  actif: 'active',
  'échu non renouvelé': 'expired, not renewed',
  résilié: 'terminated',
} as const;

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
    return review(
      'The asset register and the work order list two different customers for this unit.',
    );
  }
  if (!/^EQ-\d+$/.test(asset.id) || !clientRef.trim()) {
    return review('Identify the unit and its customer in the asset register.');
  }
  if (!contract && asset.contractId === null) {
    return {
      tier: null,
      blocked: false,
      reason: 'Out of contract: no contract is linked to this unit.',
    };
  }
  if (!contract || !asset.contractId || contract.id !== asset.contractId) {
    return review('Verify the contract linked to this unit in the asset register.');
  }
  if (contract.clientRef !== clientRef) {
    return review('The contract for this unit names a different customer.');
  }

  // Status is observed at export; historical coverage includes both boundary days.
  const { start, end, tier, status } = contract;
  const tierLabel = TIER_LABELS[tier];
  if ((end && end < start) || (!end && status !== 'actif')) {
    return review('Verify the contract dates before billing.');
  }
  if (date >= SCHEDULE_START && end && date <= end && status !== 'actif') {
    return review(
      `Contract marked ${CONTRACT_STATUS_LABELS[status]} despite an end date of ${shortDate(end)}. Verify coverage.`,
    );
  }
  if (date < start) {
    return {
      tier: null,
      blocked: false,
      reason: `Out of contract: ${tierLabel} starts on ${shortDate(start)}.`,
    };
  }
  if (end && date > end) {
    if (status === 'actif')
      return review(
        `Contract marked active despite an end date of ${shortDate(end)}. Verify renewal.`,
      );
    const outcome = status === 'résilié' ? 'terminated' : 'expired';
    return {
      tier: null,
      blocked: false,
      reason: `${tierLabel} ${outcome} on ${shortDate(end)}. Out-of-contract visit.`,
    };
  }

  let reason = `${tierLabel} covers this unit on ${shortDate(date)}.`;
  if (start >= '2023-01-01' && status === 'actif') {
    const deadline = end
      ? `no later than ${shortDate(addMonths(end, -1))}`
      : 'one month before expiry';
    reason += ` Express renewal: send the proposal ${deadline}.`;
  }
  return { tier, blocked: false, reason };
}
