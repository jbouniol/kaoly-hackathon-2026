import type { Evidence } from '@/contracts/events';

const labels = {
  observed: 'Source',
  declared: 'Déclaré',
  inferred: 'À vérifier',
  scenario: 'Simulation',
};
export function EvidenceLabel({ kind }: { kind: Evidence['kind'] }) {
  return (
    <span className={`bs-label ${kind === 'inferred' ? 'text-copper' : 'text-muted'}`}>
      {labels[kind]}
    </span>
  );
}
