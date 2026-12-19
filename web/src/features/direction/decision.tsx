import { useMemo } from 'react';
import { Activity, ArrowUpRight, ChevronsUpDown, History } from 'lucide-react';
import Link from 'next/link';
import { assetTypeLabel, DEMO_SCENARIOS, sortJobs } from '@/rules/common';
import { formatMicroEuro } from '@/rules/pricing';
import { SourceDrawer } from '@/ui/source-drawer';
import { AiLogDrawer } from '@/ui/ai-log-drawer';
import { SearchPicker, type SearchOption } from '@/ui/primitives/search-picker';
import { Button } from '@/ui/primitives/button';
import type { Workbench } from '@/contracts/workbench';
import type { AuditEvent, CaseFile } from '@/contracts/events';
import { processingCost } from './economics';
import { labeledSources, number } from './evidence';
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

const shortcuts = DEMO_SCENARIOS.map((entry) => ({ value: entry.jobId, label: entry.label }));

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
  const options = useMemo<SearchOption[]>(
    () =>
      sortJobs(jobs).map((item) => ({
        value: item.id,
        label: item.clientName,
        subtitle: `${item.branch} · ${item.date.slice(8)}/${item.date.slice(5, 7)} · ${item.slot} · ${item.techName}`,
        badge: item.priority,
        searchText: `${item.id} ${item.clientName} ${item.techName} ${item.branch} ${item.asset.brand} ${item.priority}`,
      })),
    [jobs],
  );

  return (
    <aside className={styles.sheet} aria-label="Selected job">
      <span className={styles.label} id="direction-job-label">
        Track a job
      </span>
      <SearchPicker
        title="Track a job"
        description="Search scheduled work orders by customer, technician, branch, or priority."
        placeholder={`Search ${jobs.length} scheduled jobs…`}
        emptyText="No matching job on this schedule."
        options={options}
        sortLabel="Date, slot & priority (P1 → P3)"
        value={job.id}
        onSelect={selectJob}
        shortcuts={shortcuts}
        trigger={
          <button
            type="button"
            id="direction-job"
            aria-labelledby="direction-job-label"
            className={styles.pickerTrigger}
          >
            <span className={styles.pickerText}>
              <strong>{job.clientName}</strong>
              <span className={styles.small}>
                {job.date.slice(8)}/{job.date.slice(5, 7)} · {job.slot} · {job.techName}
              </span>
            </span>
            <ChevronsUpDown size={18} aria-hidden />
          </button>
        }
      />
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
        <Link
          className={styles.primary}
          href={record ? `/operations?case=${encodeURIComponent(record.id)}` : '/'}
        >
          {record ? 'Review in Operations' : 'Open work order'}
          <ArrowUpRight size={18} aria-hidden />
        </Link>
        {record && <Link href="/">View work order</Link>}
      </div>
      <SourceDrawer
        sources={labeledSources([...job.sources, ...(event?.sources ?? [])])}
        label="View sources"
      />
      {work.ready && <AiActivityCard usage={work.usage} />}
    </aside>
  );
}

function AiActivityCard({ usage }: Pick<Workbench, 'usage'>) {
  const { rows, usd, avgSavedPct, avgLatencyMs } = processingCost(usage);
  return (
    <section className={styles.aiCard} aria-label="History and efficiency">
      <div className={styles.aiHeader}>
        <span className={styles.label}>
          <Activity size={14} aria-hidden className={styles.inlineIcon} />
          History &amp; efficiency
        </span>
        <span className={styles.small}>
          {number(rows.length)} {rows.length === 1 ? 'run' : 'runs'}
        </span>
      </div>
      <div className={styles.aiStats}>
        <div className={styles.aiStat}>
          <strong>{formatMicroEuro(usd)}</strong>
          <span className={styles.small}>est. usage cost</span>
        </div>
        {avgSavedPct !== null && (
          <div className={styles.aiStat}>
            <strong className={styles.toneSuccess}>−{avgSavedPct}%</strong>
            <span className={styles.small}>context saved</span>
          </div>
        )}
        {avgLatencyMs !== null && (
          <div className={styles.aiStat}>
            <strong>{number(avgLatencyMs)} ms</strong>
            <span className={styles.small}>avg speed</span>
          </div>
        )}
      </div>
      <p className={styles.small}>
        Session conversations and usage. Separate from the service agreement fee.
      </p>
      <AiLogDrawer
        usage={usage}
        trigger={
          <Button type="button" variant="secondary" className="mt-2 w-full">
            <History size={16} aria-hidden />
            Open history
          </Button>
        }
      />
    </section>
  );
}
