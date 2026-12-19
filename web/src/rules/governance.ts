import type { Action, AuditEvent, Candidate } from '../contracts/events';
import { initialPolicy, type Policy } from '../contracts/policy';
import { CAPEX_LIMIT, euros, SCHEDULE_START, shortDate } from './common';

const AUTONOMY_LIMIT = initialPolicy.autoCents;

function reminderGaps(c: Candidate): string[] {
  const gaps: string[] = [];
  if (!c.dueDate || c.dueDate >= SCHEDULE_START) gaps.push('Échéance non dépassée ou à confirmer.');
  if (c.basis !== 'TTC' || c.amountCents === null || c.amountCents <= 0)
    gaps.push('Vérifier le total TTC de l’établissement.');
  if (!c.entityRef || !c.sources.length) gaps.push('Établissement ou facture source à vérifier.');
  return gaps;
}

/** Independent of the user's slider: replay all decisions comparable under the hard ceiling. */
export function isReplayEligible(candidate: Candidate): boolean {
  return (
    candidate.queue === 'collections' &&
    candidate.category === 'reminder' &&
    candidate.blockers.length === 0 &&
    candidate.amountCents !== null &&
    candidate.amountCents < AUTONOMY_LIMIT &&
    reminderGaps(candidate).length === 0
  );
}

export function canAutomate(candidate: Candidate, policy: Policy): boolean {
  return (
    policy.mode === 'live_internal' &&
    isReplayEligible(candidate) &&
    candidate.amountCents !== null &&
    candidate.amountCents < policy.autoCents
  );
}

export function quoteVisa(amountCents: number | null, policy: Policy): string | null {
  const limit = Math.min(policy.quoteCents, initialPolicy.quoteCents);
  return amountCents === null || amountCents > limit
    ? `Devis à chiffrer ou supérieur à ${euros(limit)} HT : visa de la direction requis.`
    : null;
}

export function candidateAction(candidate: Candidate, policy: Policy): Action {
  const { id, queue, category, title, amountCents, basis, sources, dueDate } = candidate;
  const blockers = [...candidate.blockers];
  const reasons = [candidate.detail];
  if (queue === 'collections') {
    if (dueDate) reasons.push(`Échéance du ${shortDate(dueDate)}.`);
    if (category === 'reminder') blockers.push(...reminderGaps(candidate));
    if (
      blockers.length ||
      category !== 'reminder' ||
      (amountCents !== null &&
        amountCents > Math.min(policy.financeCents, initialPolicy.financeCents))
    ) {
      reasons.push('Visa de la direction financière requis avant toute relance.');
    } else if (canAutomate(candidate, policy)) {
      reasons.push('Sous le seuil : tâche interne autorisée. Aucun message envoyé.');
    } else if (
      isReplayEligible(candidate) &&
      amountCents !== null &&
      amountCents < policy.autoCents
    ) {
      reasons.push(
        'Observation : une tâche interne serait possible en mode partagé actif. Aucune relance envoyée.',
      );
    } else {
      reasons.push(
        `Revue humaine : le total doit être strictement inférieur à ${euros(Math.min(policy.autoCents, AUTONOMY_LIMIT))} TTC pour une tâche automatique.`,
      );
    }
  } else if (category === 'capex' && (amountCents === null || amountCents > CAPEX_LIMIT)) {
    blockers.push(
      'Investissement à chiffrer ou supérieur à 10 000 € : visa de Me Dorval requis, sans fractionnement.',
    );
  } else {
    const visa = category === 'quote' ? quoteVisa(amountCents, policy) : null;
    reasons.push(visa ?? 'Décision humaine requise. Aucune opération automatique.');
  }
  return {
    id,
    caseId: id,
    kind: category,
    queue,
    title,
    amountCents,
    basis,
    status: blockers.length ? 'blocked' : 'pending',
    reasons: [...new Set([...blockers, ...reasons].filter(Boolean))],
    evidence: [{ kind: 'observed', sources }],
    version: 1,
  };
}

export function replay(
  events: AuditEvent[],
): { thresholdCents: number; eligible: number; rejected: number }[] {
  const decisions = new Map<string, AuditEvent>();
  for (const event of events) {
    if (
      event.replayEligible !== true ||
      (event.decision !== 'approve' && event.decision !== 'reject') ||
      event.amountCents == null ||
      event.amountCents <= 0 ||
      event.amountCents >= AUTONOMY_LIMIT
    )
      continue;
    const key = event.actionId ?? event.caseId;
    const previous = decisions.get(key);
    if (!previous || previous.at < event.at) decisions.set(key, event);
  }
  return [10_000, 20_000, 25_000, 30_000, 40_000, AUTONOMY_LIMIT].map((thresholdCents) => {
    let eligible = 0;
    let rejected = 0;
    for (const { amountCents, decision } of decisions.values()) {
      if (amountCents == null || amountCents >= thresholdCents) continue;
      eligible++;
      if (decision === 'reject') rejected++;
    }
    return { thresholdCents, eligible, rejected };
  });
}
