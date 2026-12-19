import { assetTypeLabel } from '@/rules/common';
import { SourceDrawer } from '@/ui/source-drawer';
import { processingCost } from './economics';
import { labeledSources, number } from './evidence';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import type { Workbench } from '@/contracts/workbench';
import type { AuditEvent, CaseFile } from '@/contracts/events';
import styles from './direction.module.css';

const timestamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  dateStyle: 'short',
  timeStyle: 'short',
});
const status = {
  en_cours: 'In progress',
  planifiee: 'Scheduled',
  en_attente_piece: 'Waiting for parts',
};

export function latestDecision({
  job,
  cases,
  events,
}: Pick<Workbench, 'job' | 'cases' | 'events'>) {
  const records = cases.filter((record) => record.jobId === job.id);
  const ids = new Set(records.map((record) => record.id));
  const event = events
    .filter((event) => ids.has(event.caseId) || event.caseId === job.id)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const record = event
    ? records.find((record) => record.id === event.caseId)
    : records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  return { event, record };
}

export function Decision({
  work,
  event,
  record,
}: {
  work: Workbench;
  event?: AuditEvent;
  record?: CaseFile;
}) {
  const { job, jobs, selectJob, storage, ready } = work;
  return (
    <aside className={styles.sheet} aria-label="Selected job">
      <label className={styles.label} htmlFor="direction-job">
        Track a job
      </label>
      <select id="direction-job" value={job.id} onChange={(e) => selectJob(e.target.value)}>
        {jobs.map((item) => (
          <option key={item.id} value={item.id}>
            {item.clientName} · {item.date.slice(8)}/{item.date.slice(5, 7)} · {item.slot}
          </option>
        ))}
      </select>
      <div className={styles.stack}>
        <span className={styles.label}>Original schedule · {status[job.status]}</span>
        <h2>{job.clientName}</h2>
        <p>
          {assetTypeLabel(job.asset.type)} {job.asset.brand} · {job.branch}
        </p>
        <p>
          {job.techName} ·{' '}
          {new Date(job.date).toLocaleDateString('en-GB', {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'long',
          })}{' '}
          · {job.slot}
        </p>
      </div>
      <div className={styles.stack} aria-live="polite">
        <span className={styles.label}>
          {storage === 'browser' ? 'Observation · this device' : 'Shared workspace'}{' '}
        </span>
        {!ready ? (
          <p role="status">{work.notice ? 'Log unavailable.' : 'Loading log…'}</p>
        ) : (
          <>
            {event ? (
              <>
                <strong className={styles.annotation}>{event.label}</strong>
                <p className={styles.small}>
                  {event.role} · {timestamp.format(new Date(event.at))}
                </p>
                {event.reason && event.reason !== record?.note && <p>{event.reason}</p>}
              </>
            ) : (
              !record && <p>No decision recorded for this job.</p>
            )}
            {record?.note && <blockquote>“{record.note}”</blockquote>}
          </>
        )}
        <p className={styles.small}>The original schedule is unchanged.</p>
      </div>
      <div className={styles.actions}>
        <Link className={styles.primary} href={record ? '/operations' : '/'}>
          {record ? 'Review in Operations' : 'Open work order'}
          <ArrowUpRight size={18} aria-hidden />
        </Link>
        {record && <Link href="/">View work order</Link>}
      </div>
      <SourceDrawer
        sources={labeledSources([...job.sources, ...(event?.sources ?? [])])}
        label="View sources"
      />
      {work.ready && <TreatmentCost usage={work.usage} />}
    </aside>
  );
}

const currency = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'USD',
  currencyDisplay: 'code',
  maximumFractionDigits: 8,
});
function TreatmentCost({ usage }: Pick<Workbench, 'usage'>) {
  const { rows, usd } = processingCost(usage);
  return (
    <details className={styles.usage}>
      <summary>
        Processing cost · <strong>{usd === null ? 'unavailable' : currency.format(usd)}</strong>
      </summary>
      <p>
        This estimate covers all cases in this session, based on browser or server records. It is
        separate from the service fee.
      </p>
      {usd === null && <p>A total requires usage and pricing for every request.</p>}
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <strong>
              {row.origin === 'client' ? 'Browser' : 'Server'} ·{' '}
              {row.costUsd === null ? 'rate unavailable' : currency.format(row.costUsd)}
            </strong>
            <p>
              Input units: {row.inputTokens === null ? 'unknown' : number(row.inputTokens)} · Output
              units: {row.outputTokens === null ? 'unknown' : number(row.outputTokens)}
            </p>
            {row.seconds !== null && <p>Duration: {number(row.seconds)} s</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}
