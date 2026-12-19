import type { Evidence } from '@/contracts/events';

const labels = {
  observed: 'Source',
  declared: 'Declared',
  inferred: 'To verify',
  scenario: 'Scenario',
};
export function EvidenceLabel({ kind }: { kind: Evidence['kind'] }) {
  return (
    <span className={`bs-label ${kind === 'inferred' ? 'text-copper' : 'text-muted'}`}>
      {labels[kind]}
    </span>
  );
}
