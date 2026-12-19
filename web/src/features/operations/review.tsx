import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, Check, ChevronDown, Pause, X } from 'lucide-react';
import { assetTypeLabel, TIER_LABELS } from '@/rules/common';
import { canAutomate } from '@/rules/governance';
import { DecisionMark } from '@/ui/decision-mark';
import { EvidenceLabel } from '@/ui/evidence-label';
import { SourceDrawer } from '@/ui/source-drawer';
import type { Action, AuditEvent, Review } from '@/contracts/events';
import type { Job, Part } from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import {
  amount,
  dateLabel,
  displayStatus,
  draftReview,
  isClosed,
  relatedVisit,
  states,
  type RecordItem,
} from './records';
import s from './operations.module.css';

type ReviewDesk = Pick<
  Workbench,
  'events' | 'parts' | 'policy' | 'review' | 'storage' | 'selectJob' | 'groups' | 'capabilities'
>;

const contractStatus = {
  actif: 'Active',
  'échu non renouvelé': 'Expired, not renewed',
  résilié: 'Terminated',
};

function Comparison({ job, part }: { job: Job; part?: Part }) {
  const past = relatedVisit(job);
  if (!past) return null;
  const machine = `${assetTypeLabel(job.asset.type)} ${job.asset.brand}`;
  const component = part?.label ?? 'Same part number';
  const resolved = /résolu|resolu/i.test(past.outcome);
  const expected = job.status === 'en_attente_piece';
  const rows = [
    ['Date', dateLabel(job.date), dateLabel(past.date)],
    ['Equipment', machine, machine],
    ['Part', component, component],
    [
      'Outcome',
      expected ? 'Awaiting part' : 'Return visit scheduled',
      resolved ? 'Part replaced' : 'Part used',
    ],
  ];
  return (
    <section className={s.comparison} aria-label="Compare work orders">
      <div className={s.compareHead}>
        <span />
        <strong>Schedule</strong>
        <strong>Service report</strong>
      </div>
      <dl>
        {rows.map(([label, planned, reported], index) => (
          <div className={s.pair} key={label}>
            <dt>{label}</dt>
            {[planned, reported].map((value, i) => (
              <dd key={i}>
                <small>{i ? 'Report' : 'Schedule'}</small>
                {index === rows.length - 1 ? <strong>{value}</strong> : value}
              </dd>
            ))}
          </div>
        ))}
      </dl>
      <p className={s.annotation}>
        <AlertTriangle size={18} aria-hidden />
        Likely match
      </p>
    </section>
  );
}

const decisionText = { hold: 'Hold', reject: 'Reject', approve: 'Approve' };
const consequences = {
  hold: 'The case will stay open for review. The schedule will not change.',
  reject: 'This will reject the proposal and keep the original work order.',
  approve: 'Your approval will be logged. Nothing will be sent to the customer.',
};

function DecisionForm({
  desk,
  action,
  blocked,
  item,
}: {
  desk: ReviewDesk;
  action: Action;
  blocked: boolean;
  item: RecordItem;
}) {
  const [draft, setDraft] = useState<Review>();
  const internal = desk.storage === 'postgres' && desk.capabilities.liveInternal;
  const createsTask = internal && item.candidate && canAutomate(item.candidate, desk.policy);
  function choose(decision?: Review['decision']) {
    setDraft(decision && draftReview(action, decision, desk.policy.version));
    setFailure(false);
  }
  const decision = draft?.decision;
  const changed =
    draft &&
    (draft.expectedVersion !== action.version || draft.policyVersion !== desk.policy.version);
  const reason = draft?.reason ?? '';
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
  async function submit() {
    if (!draft || changed || saving || !reason.trim() || (blocked && decision === 'approve'))
      return;
    setSaving(true);
    setFailure(false);
    try {
      if (item.job) desk.selectJob(item.job.id);
      await desk.review(action, { ...draft, reason: reason.trim() });
      choose(undefined);
    } catch {
      setFailure(true);
    } finally {
      setSaving(false);
    }
  }
  if (isClosed(action)) return null;
  if (!internal && desk.policy.mode === 'live_internal')
    return (
      <p role="alert">
        Approval unavailable. Switch back to observation mode in “Thresholds & replay”.
      </p>
    );
  return (
    <section className={s.decision} aria-label="Your decision">
      {draft && decision && !(blocked && decision === 'approve') ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label>
            Reason for your decision
            <textarea
              required
              rows={2}
              maxLength={500}
              autoFocus
              placeholder={
                decision === 'hold'
                  ? 'What should the team check?'
                  : 'Why are you making this decision?'
              }
              value={reason}
              onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
              disabled={saving}
            />
          </label>
          <p className={s.subtle}>
            {createsTask && decision === 'approve'
              ? 'This will create an internal follow-up task. Nothing will be sent to the customer.'
              : consequences[decision]}
          </p>
          {changed && (
            <p role="alert">
              The case or thresholds have changed. Cancel and review the case again.
            </p>
          )}
          {failure && !changed && (
            <p role="alert">Decision not saved. Check the case before trying again.</p>
          )}
          <div className={s.actions}>
            <button className={s.primary} disabled={!reason.trim() || saving || changed}>
              {saving ? 'Saving…' : failure ? 'Try again' : `Confirm · ${decisionText[decision]}`}
            </button>
            <button
              type="button"
              className={s.link}
              disabled={saving}
              onClick={() => choose(undefined)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className={s.actions}>
          {!blocked && (
            <button className={s.primary} onClick={() => choose('approve')}>
              <Check size={18} aria-hidden />
              {createsTask ? 'Create internal task' : 'Approve'}
            </button>
          )}
          <button className={blocked ? s.primary : s.link} onClick={() => choose('hold')}>
            <Pause size={18} aria-hidden />
            Hold
          </button>
          <button className={s.reject} onClick={() => choose('reject')}>
            <X size={18} aria-hidden />
            Reject
          </button>
        </div>
      )}
    </section>
  );
}

function Journal({
  events,
  desk,
  action,
}: {
  events: AuditEvent[];
  desk: ReviewDesk;
  action?: Action;
}) {
  const last = events.find((event) => event.decision && action && event.actionId === action.id);
  return (
    <>
      {last && (
        <div className={s.stamp}>
          <DecisionMark label={last.label} at={last.at} role={last.role} storage={desk.storage} />
          <p>{last.reason}</p>
        </div>
      )}
      <details className={s.details}>
        <summary>
          Case log ({events.length})<ChevronDown size={16} aria-hidden />
        </summary>
        {events.length ? (
          <ol>
            {events.map((event) => (
              <li key={event.id}>
                <strong>{event.label}</strong> · {event.role} ·{' '}
                <time dateTime={event.at}>{dateLabel(event.at)}</time>
                {event.reason && <p>{event.reason}</p>}
              </li>
            ))}
          </ol>
        ) : (
          <p className={s.subtle}>No decisions recorded yet.</p>
        )}
      </details>
    </>
  );
}

export function ReviewSheet({ item, desk }: { item: RecordItem; desk: ReviewDesk }) {
  const { record, action, candidate, job } = item;
  const part = job?.expectedPart ? desk.parts.find((p) => p.ref === job.expectedPart) : undefined;
  const previous = job && relatedVisit(job);
  const sources = [
    ...(job?.sources ?? []),
    ...(job?.parentVisit?.sources ?? []),
    ...(previous?.sources ?? []),
    ...(candidate?.sources ?? []),
    ...(action?.evidence.flatMap((e) => e.sources) ?? []),
  ];
  const events = desk.events
    .filter((event) => event.caseId === (record?.id ?? candidate?.id))
    .sort((a, b) => b.at.localeCompare(a.at));
  const reasons = [...new Set([...(action?.reasons ?? []), ...(candidate?.blockers ?? [])])].filter(
    (reason) => reason !== candidate?.detail,
  );
  const duplicate = action?.kind === 'duplicate_review';
  const compareClients = candidate?.category === 'crosswalk';
  const group = compareClients && desk.groups.find((group) => group.siret === candidate.entityRef);
  const status = displayStatus(item);
  const blocked = status === 'blocked' || (compareClients && !group);
  return (
    <article className={s.sheet}>
      <div className={s.sheetMeta}>
        <span data-state={status}>
          {status ? states[status] : record ? 'Confirmed note' : 'Source'}
        </span>
        {job && (
          <span>
            {job.branch} · {dateLabel(job.date)} · {job.slot.replace('-', ' – ')}
          </span>
        )}
        {candidate?.dueDate && <span>Due · {dateLabel(candidate.dueDate)}</span>}
      </div>
      <h2>{item.title}</h2>
      {job && (
        <p className={s.subtle}>
          {assetTypeLabel(job.asset.type)} {job.asset.brand} · {job.techName}
        </p>
      )}
      {record && (
        <blockquote className={s.note}>
          <small>
            <EvidenceLabel kind="declared" /> in the field · {dateLabel(record.createdAt)}
          </small>
          <p>{record.note}</p>
        </blockquote>
      )}
      {candidate && <p>{candidate.detail}</p>}
      {compareClients &&
        (group ? (
          <dl className={s.comparison}>
            <div className={s.pair}>
              <dt>SIRET</dt>
              <dd>{group.siret}</dd>
            </div>
            {group.members.map((member) => (
              <div key={member.id} className={s.pair}>
                <dt>{member.branch}</dt>
                <dd>{member.name}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p role="alert">Records unavailable. Check the sources before deciding.</p>
        ))}
      {job && <Comparison job={job} part={part} />}
      {record && record.facts.minutes !== null && (
        <p>Reported duration: {record.facts.minutes} min</p>
      )}
      {action && (
        <div className={s.decisionTitle}>
          {action.title !== item.title && <h3>{action.title}</h3>}
          {action.amountCents != null && (
            <strong>{amount(action.amountCents, action.basis)}</strong>
          )}
        </div>
      )}
      {reasons.length > 0 && !duplicate && (
        <ul className={s.reasons}>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {blocked && !reasons.length && (
        <p>Approval blocked. Ask the team to check the supporting documents.</p>
      )}
      {action && <DecisionForm desk={desk} action={action} blocked={blocked} item={item} />}
      {(record || candidate) && <Journal desk={desk} action={action} events={events} />}
      {duplicate && (
        <details className={s.details}>
          <summary>
            Why check this?
            <ChevronDown size={16} aria-hidden />
          </summary>
          {reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </details>
      )}
      {job && (
        <details className={s.details}>
          <summary>
            Equipment details
            <ChevronDown size={16} aria-hidden />
          </summary>
          {job.parentVisit && (
            <p>
              Diagnosis on {dateLabel(job.parentVisit.date)} · {job.parentVisit.symptom}
            </p>
          )}
          {part && (
            <p>
              {part.label} · Stock: {part.stock.Vénissieux} in Vénissieux,{' '}
              {part.stock.Gennevilliers} in Gennevilliers.
            </p>
          )}
          <p>
            {job.contract
              ? `${TIER_LABELS[job.contract.tier]} · ${contractStatus[job.contract.status]}${job.contract.end ? ` · End date: ${dateLabel(job.contract.end)}` : ''}`
              : 'No linked contract.'}
          </p>
          <p>
            {job.asset.installed && `Commissioned on ${dateLabel(job.asset.installed)} · `}
            {job.asset.gas}{' '}
            {job.asset.chargeGrams == null
              ? 'Check the refrigerant charge on the nameplate'
              : `${(job.asset.chargeGrams / 1000).toLocaleString('en-GB')} kg`}
          </p>
        </details>
      )}
      <div className={s.actions}>
        <SourceDrawer sources={sources} label="View sources" />
        {job && (
          <Link className={s.link} href="/" onClick={() => desk.selectJob(job.id)}>
            Open field report
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        )}
      </div>
    </article>
  );
}
