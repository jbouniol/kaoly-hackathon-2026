import 'server-only';
import { randomUUID } from 'node:crypto';
import type { AuditEvent, Review } from '@/contracts/events';
import { stateSchema } from '@/contracts/http';
import type { Policy } from '@/contracts/policy';
import { canAutomate, candidateAction, isReplayEligible } from '@/rules/governance';
import { euros } from '@/rules/common';
import type { ApiContext } from './session';
import { candidates } from './snapshot';
import { ApiError, hash, rpc } from './store';

function eventBase() {
  return { id: randomUUID(), at: new Date().toISOString(), role: 'Opérations' };
}

export async function decide(ctx: ApiContext, review: Review) {
  const { state } = ctx;
  const candidate = candidates.find((c) => c.id === review.actionId);
  const action =
    state.actions.find((a) => a.id === review.actionId) ??
    (candidate
      ? candidateAction(candidate, state.policy)
      : state.cases.flatMap((record) => record.actions).find((a) => a.id === review.actionId));
  if (!action) throw new ApiError(404, 'action_not_found', 'Cette action est introuvable.');
  if (state.policy.mode === 'live_internal' && !ctx.meta.capabilities.liveInternal) {
    throw new ApiError(503, 'live_disabled', 'Revenez en observation avant de décider.');
  }
  const apply = Boolean(
    candidate && review.decision === 'approve' && canAutomate(candidate, state.policy),
  );
  const labels = {
    approve: 'Proposition approuvée',
    reject: 'Proposition rejetée',
    hold: 'Vérification demandée',
  };
  const event: AuditEvent = {
    ...eventBase(),
    caseId: action.caseId,
    actionId: action.id,
    label: apply ? 'Tâche interne créée, sans envoi' : labels[review.decision],
    decision: review.decision,
    reason: review.reason,
    amountCents: action.amountCents,
    replayEligible: candidate ? isReplayEligible(candidate) : false,
    sources: action.evidence.flatMap((item) => item.sources),
  };
  // The transaction checks request replay before comparing both versions and
  // locking the action. A retry after a lost response must not create a task twice.
  return rpc(
    ctx,
    'review',
    { review, action, event, apply, digest: hash(JSON.stringify(review)) },
    stateSchema,
  );
}

export async function changePolicy(ctx: ApiContext, policy: Policy) {
  if (policy.mode === 'live_internal' && !ctx.meta.capabilities.liveInternal) {
    throw new ApiError(503, 'live_disabled', 'Le mode partagé actif est indisponible.');
  }
  const event: AuditEvent = {
    ...eventBase(),
    caseId: 'policy',
    label: policy.mode === 'shadow' ? 'Seuils d’observation modifiés' : 'Seuils internes modifiés',
    reason: `Relance : ${euros(policy.autoCents)} · Finance : ${euros(policy.financeCents)} · Devis : ${euros(policy.quoteCents)}`,
    sources: [],
  };
  const next = await rpc(
    ctx,
    'policy',
    { policy, event, digest: hash(JSON.stringify(policy)) },
    stateSchema,
  );
  ctx.meta.mode = next.policy.mode;
  return next;
}
