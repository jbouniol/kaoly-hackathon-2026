import 'server-only';
import { randomUUID } from 'node:crypto';
import type { AuditEvent, Review } from '@/contracts/events';
import { stateSchema } from '@/contracts/http';
import type { Policy } from '@/contracts/policy';
import { canAutomate, candidateAction, isReplayEligible, quoteVisa } from '@/rules/governance';
import { euros } from '@/rules/common';
import type { ApiContext } from './session';
import { candidates } from './snapshot';
import { ApiError, hash, rpc } from './store';

function eventBase() {
  return { id: randomUUID(), at: new Date().toISOString(), role: 'Operations' };
}

export async function decide(ctx: ApiContext, review: Review) {
  const { state } = ctx;
  const candidate = candidates.find((c) => c.id === review.actionId);
  const rawCaseAction = state.cases
    .flatMap((record) => record.actions)
    .find((a) => a.id === review.actionId);
  const caseVisa =
    rawCaseAction?.kind === 'quote' && rawCaseAction.status === 'draft'
      ? quoteVisa(rawCaseAction.amountCents, state.policy)
      : null;
  const caseAction =
    rawCaseAction && caseVisa && !rawCaseAction.reasons.includes(caseVisa)
      ? { ...rawCaseAction, reasons: [...rawCaseAction.reasons, caseVisa] }
      : rawCaseAction;
  // Keep persisted state.actions untouched so simply_rpc's stored_item equality check succeeds;
  // apply quoteVisa only on the unpersisted case fallback to match client projectActions.
  const action =
    state.actions.find((a) => a.id === review.actionId) ??
    (candidate ? candidateAction(candidate, state.policy) : caseAction);
  if (!action) throw new ApiError(404, 'action_not_found', 'Action not found.');
  if (state.policy.mode === 'live_internal' && !ctx.meta.capabilities.liveInternal) {
    throw new ApiError(
      503,
      'live_disabled',
      'Switch back to Observation mode before making a decision.',
    );
  }
  const apply = Boolean(
    candidate && review.decision === 'approve' && canAutomate(candidate, state.policy),
  );
  const labels = {
    approve: 'Proposal approved',
    reject: 'Proposal rejected',
    hold: 'Review requested',
  };
  const event: AuditEvent = {
    ...eventBase(),
    caseId: action.caseId,
    actionId: action.id,
    label: apply ? 'Internal task created. No message sent.' : labels[review.decision],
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
    throw new ApiError(503, 'live_disabled', 'Live mode is unavailable in this workspace.');
  }
  const event: AuditEvent = {
    ...eventBase(),
    caseId: 'policy',
    label:
      policy.mode === 'shadow' ? 'Observation thresholds updated' : 'Internal thresholds updated',
    reason: `Reminder: ${euros(policy.autoCents)} · Finance: ${euros(policy.financeCents)} · Quote: ${euros(policy.quoteCents)}`,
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
