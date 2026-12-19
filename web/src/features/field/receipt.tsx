import { ArrowRight, Mail } from 'lucide-react';
import Link from 'next/link';
import { useWorkbench } from '@/client/session';
import type { CaseFile } from '@/contracts/events';
import { Amount } from '@/ui/amount';
import { DecisionMark } from '@/ui/decision-mark';
import { EvidenceLabel } from '@/ui/evidence-label';
import { Button } from '@/ui/primitives/button';
import { StatusBadge } from '@/ui/status-badge';
import { SummaryEmailModal } from '@/ui/summary-email';
import { decisions } from './labels';

export function Receipt({ record }: { record: CaseFile }) {
  const { events, actions, storage, parts } = useWorkbench();
  const event = events.find((item) => item.caseId === record.id);
  const { facts, note } = record;
  const factsLine = [
    facts.minutes !== null && `${facts.minutes} min`,
    facts.chargeGrams !== null && `${(facts.chargeGrams / 1000).toLocaleString('en-GB')} kg`,
    facts.completed !== null && (facts.completed ? 'Visit completed' : 'Visit not completed'),
    facts.leakTestDone !== null && (facts.leakTestDone ? 'Leak test done' : 'Leak test not done'),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="grid gap-4 py-4">
      <div className="bs-stamp">
        <DecisionMark
          label={event?.decision ? event.label : 'Work order confirmed'}
          role={event?.role ?? 'Field'}
          storage={storage}
          at={event?.at ?? record.createdAt}
        />
      </div>
      <div>
        <EvidenceLabel kind="declared" />
        <p className="whitespace-pre-line font-serif">{note}</p>
        {factsLine && <p className="mt-2 text-sm font-medium">{factsLine}</p>}
        {facts.parts.map((item, index) => (
          <p key={index} className="mt-2 text-sm font-medium">
            {item.state === 'installed'
              ? 'Installation declared'
              : item.state === 'needed'
                ? 'Part to plan'
                : 'Installation to verify'}{' '}
            · {item.quantity.toLocaleString('en-GB')} ×{' '}
            {parts.find((part) => part.ref === item.ref)?.label ?? 'Part to identify'}
          </p>
        ))}
      </div>
      <p className="text-sm text-muted">
        {event?.decision
          ? 'Reviewed by Operations — no further action needed on site.'
          : 'Sent to the Operations queue — dispatch will review and approve it.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <SummaryEmailModal
          scope="job"
          jobId={record.jobId}
          trigger={
            <Button type="button" variant="secondary">
              <Mail aria-hidden size={18} />
              Summarize &amp; email
            </Button>
          }
        />
        <Button asChild variant="plain">
          <Link href={`/operations?case=${encodeURIComponent(record.id)}`}>
            View in Operations queue <ArrowRight aria-hidden size={17} />
          </Link>
        </Button>
      </div>
      <ul className="divide-y divide-line">
        {record.actions.map((source) => {
          const action = actions.find((item) => item.id === source.id) ?? source;
          return (
            <li className="py-2" key={action.id}>
              <StatusBadge status={action.status} fallback={decisions[action.status]} />
              <p className="mt-1 flex flex-wrap justify-between gap-x-2 font-semibold">
                {action.title}
                {action.amountCents !== null && (
                  <Amount cents={action.amountCents} basis={action.basis} />
                )}
              </p>
              {action.reasons.length > 0 && (
                <details>
                  <summary className="min-h-11 py-2 underline underline-offset-4">
                    View details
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
