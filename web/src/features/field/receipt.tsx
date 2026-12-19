import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useWorkbench } from '@/client/session';
import type { CaseFile } from '@/contracts/events';
import { Amount } from '@/ui/amount';
import { EvidenceLabel } from '@/ui/evidence-label';
import { Button } from '@/ui/primitives/button';
import { DecisionMark } from '@/ui/decision-mark';
import { decisions } from './labels';

export function Receipt({ record }: { record: CaseFile }) {
  const { events, actions, storage, parts } = useWorkbench();
  const event = events.find((item) => item.caseId === record.id);
  const { facts, note } = record;
  const factsLine = [
    facts.minutes !== null && `${facts.minutes} min`,
    facts.chargeGrams !== null && `${(facts.chargeGrams / 1000).toLocaleString('fr-FR')} kg`,
    facts.completed !== null &&
      (facts.completed ? 'Intervention terminée' : 'Intervention non terminée'),
    facts.leakTestDone !== null &&
      (facts.leakTestDone ? 'Contrôle effectué' : 'Contrôle non effectué'),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="grid gap-4 py-4">
      <DecisionMark
        label={event?.decision ? event.label : 'Bon confirmé'}
        role={event?.role ?? 'Terrain'}
        storage={storage}
        at={event?.at ?? record.createdAt}
      />
      <div>
        <EvidenceLabel kind="declared" />
        <p className="whitespace-pre-line font-serif">{note}</p>
        {factsLine && <p className="mt-2 text-sm font-medium">{factsLine}</p>}
        {facts.parts.map((item, index) => (
          <p key={index} className="mt-2 text-sm font-medium">
            {item.state === 'installed'
              ? 'Pose déclarée'
              : item.state === 'needed'
                ? 'À prévoir'
                : 'Pose à vérifier'}{' '}
            · {item.quantity.toLocaleString('fr-FR')} ×{' '}
            {parts.find((part) => part.ref === item.ref)?.label ?? 'Pièce à identifier'}
          </p>
        ))}
      </div>
      <Button asChild>
        <Link href="/operations">
          Voir dans Opérations <ArrowRight aria-hidden size={19} />
        </Link>
      </Button>
      <ul className="divide-y divide-line">
        {record.actions.map((source) => {
          const action = actions.find((item) => item.id === source.id) ?? source;
          return (
            <li className="py-2" key={action.id}>
              <p
                className="text-sm font-semibold"
                style={{ color: action.status === 'blocked' ? 'var(--danger)' : 'var(--muted)' }}
              >
                {decisions[action.status]}
              </p>
              <p className="flex flex-wrap justify-between gap-x-2 font-semibold">
                {action.title}
                {action.amountCents !== null && (
                  <Amount cents={action.amountCents} basis={action.basis} />
                )}
              </p>
              {action.reasons.length > 0 && (
                <details>
                  <summary className="min-h-11 py-2 underline underline-offset-4">
                    Voir le détail
                  </summary>
                  <ul className="list-disc space-y-1 pl-5 text-muted">
                    {action.reasons.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
