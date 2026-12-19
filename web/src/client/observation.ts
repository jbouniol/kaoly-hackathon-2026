import { stateSchema, type Confirmed, type WorkspaceState } from '@/contracts/http';
import type { Action, AuditEvent, Candidate, Review } from '@/contracts/events';
import { initialPolicy, policySchema, type Policy } from '@/contracts/policy';
import { candidateAction, isReplayEligible, quoteVisa } from '@/rules/governance';

export function blankState(): WorkspaceState {
  return { cases: [], events: [], actions: [], usage: [], policy: initialPolicy };
}

export function deserialize(raw: string | null): WorkspaceState {
  if (!raw) return blankState();
  const parsed = stateSchema.parse(JSON.parse(raw));
  return { ...parsed, policy: { ...parsed.policy, mode: 'shadow' } };
}

export function insertCase(state: WorkspaceState, { record, event }: Confirmed): WorkspaceState {
  if (state.cases.some((item) => item.id === record.id)) return state;
  return { ...state, cases: [record, ...state.cases], events: [event, ...state.events] };
}

export function projectActions(state: WorkspaceState, candidates: Candidate[]) {
  const merged = new Map<string, Action>();
  for (const item of state.cases) {
    for (const action of item.actions) {
      const visa =
        action.kind === 'quote' && action.status === 'draft'
          ? quoteVisa(action.amountCents, state.policy)
          : null;
      merged.set(
        action.id,
        visa && !action.reasons.includes(visa)
          ? { ...action, reasons: [...action.reasons, visa] }
          : action,
      );
    }
  }
  for (const candidate of candidates)
    merged.set(candidate.id, candidateAction(candidate, state.policy));
  for (const action of state.actions) merged.set(action.id, action);
  return Array.from(merged.values());
}

function eventBase() {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), role: 'Opérations' };
}

export function localReview(
  state: WorkspaceState,
  candidates: Candidate[],
  review: Review,
): WorkspaceState {
  const current = projectActions(state, candidates).find((item) => item.id === review.actionId);
  if (
    !current ||
    current.version !== review.expectedVersion ||
    review.policyVersion !== state.policy.version
  )
    throw new Error('Ce dossier a changé. Relisez-le avant de valider.');
  if (!['draft', 'pending', 'blocked'].includes(current.status))
    throw new Error('Cette décision est déjà enregistrée.');
  if (current.status === 'blocked' && review.decision === 'approve')
    throw new Error('Ce dossier nécessite une vérification préalable.');
  const statuses = { hold: 'blocked', reject: 'rejected', approve: 'approved' } as const;
  const labels = {
    hold: 'Vérification demandée',
    reject: 'Proposition rejetée',
    approve: 'Proposition approuvée',
  };
  const candidate = candidates.find((item) => item.id === current.id);
  const updated = { ...current, status: statuses[review.decision], version: current.version + 1 };
  const event: AuditEvent = {
    ...eventBase(),
    caseId: current.caseId,
    actionId: current.id,
    label: labels[review.decision],
    decision: review.decision,
    reason: review.reason,
    amountCents: current.amountCents,
    replayEligible: candidate ? isReplayEligible(candidate) : false,
    sources: current.evidence.flatMap((e) => e.sources),
  };
  return {
    ...state,
    events: [event, ...state.events],
    actions: [updated, ...state.actions.filter((a) => a.id !== updated.id)],
  };
}

export function localPolicy(state: WorkspaceState, policy: Policy): WorkspaceState {
  const next = policySchema.parse(policy);
  if (next.mode !== 'shadow')
    throw new Error('La synchronisation est requise avant toute action partagée.');
  if (next.version !== state.policy.version) throw new Error('Le seuil a changé. Réessayez.');
  const event: AuditEvent = {
    ...eventBase(),
    caseId: 'policy',
    label: 'Seuils de simulation modifiés',
    reason: `Relance : ${next.autoCents / 100} € · Finance : ${next.financeCents / 100} € · Devis : ${next.quoteCents / 100} €`,
    sources: [],
  };
  return {
    ...state,
    policy: { ...next, version: next.version + 1 },
    events: [event, ...state.events],
  };
}

export function exportEvents(events: AuditEvent[], snapshotId: string, scope: string) {
  const contents = JSON.stringify(
    { snapshotId, scope, exportedAt: new Date().toISOString(), events },
    null,
    2,
  );
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `brevane-journal-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
