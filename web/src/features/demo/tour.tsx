'use client';

import { ArrowRight, ArrowUpRight, Check, CornerUpLeft, FileSearch, Timer } from 'lucide-react';
import Link from 'next/link';
import { useWorkbench } from '@/client/session';
import { Button } from '@/ui/primitives/button';
import styles from './tour.module.css';

const visitDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const outcomes = { approve: 'Approved', hold: 'On hold', reject: 'Rejected' };

export function Tour() {
  const { jobs, selectJob, cases, events, metrics, ready, capabilities, notice } = useWorkbench();
  const job = jobs.find((entry) => entry.id === 'PLAN-2026-0001');

  if (!ready || !job) {
    return (
      <section className={styles.guide}>
        <h1>Guided tour</h1>
        {!ready ? (
          notice ? (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Retry loading the schedule
            </Button>
          ) : (
            <p role="status">Loading the schedule…</p>
          )
        ) : (
          <p role="alert">
            Dylan’s job is not on this schedule. <Link href="/">Choose another job</Link>
          </p>
        )}
      </section>
    );
  }

  const previous = job.priorReturns.find((visit) => visit.id === 'LY26-5540');
  const otherJob = jobs.find((entry) => entry.id === 'PLAN-2026-0157');
  const note = cases
    .filter((entry) => entry.jobId === job.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const decision = note && events.find((event) => event.caseId === note.id && event.decision);
  const current = !note ? '/' : decision ? '/direction' : '/operations';
  const hasCash = ['cash_open', 'cash_daily'].every((key) =>
    metrics.some((metric) => metric.key === key),
  );
  const entry =
    capabilities.voice || capabilities.transcribe ? 'Try without microphone' : 'Type work order';
  const review = capabilities.extract ? 'Review my note' : 'Complete work order';
  const steps = [
    {
      time: '0:15',
      role: 'Field · Open Dylan’s work order',
      href: '/',
      task: note
        ? 'Check your note, then open the Field queue in Operations.'
        : `Select “${entry}”. Type “Check the board before leaving”. Choose “${review}”, check the facts, then select “Confirm work order”.`,
      status: note && 'Work order saved',
    },
    {
      time: '0:55',
      role: 'Operations · Check the return visit',
      href: '/operations',
      task: 'In the Field queue, compare the two records. Select “Hold”, give a reason and confirm. Check the log.',
      status: decision?.decision && outcomes[decision.decision],
    },
    {
      time: '1:15',
      role: 'Management · Trace the decision',
      href: '/direction',
      task: hasCash
        ? 'Find the decision, simulate faster payment and check the service contract price.'
        : 'Find the latest decision on Dylan’s job. Open the service contract to check the price and terms.',
    },
  ];

  return (
    <section className={styles.guide} aria-labelledby="tour-title">
      <div className={styles.intro}>
        <p className={styles.kicker}>
          <Timer size={18} aria-hidden /> Guided tour · 1 min 45 s
        </p>
        <h1 id="tour-title">Should Dylan go back on Friday?</h1>
        <p>
          Dylan is due back at a school in Lyon to replace a control board. A paper work order says
          someone has already replaced it.
        </p>
      </div>

      <div className={styles.columns}>
        <article className={styles.sheet}>
          <p className={styles.kicker}>
            {job.branch} · {job.techName}
          </p>
          <h2>{job.clientName}</h2>
          <p>{job.asset.brand} ice machine</p>
          <dl className={styles.evidence}>
            {previous && (
              <div>
                <dt>Repair · {visitDate.format(new Date(previous.date))}</dt>
                <dd>Board replaced</dd>
              </div>
            )}
            <div>
              <dt>Return · {visitDate.format(new Date(job.date))}</dt>
              <dd>Awaiting board</dd>
            </div>
          </dl>
          <p className={styles.review}>
            <FileSearch size={20} aria-hidden /> Same machine, same part. Is it the same fault?
            Check before sending Dylan back.
          </p>
        </article>

        <nav aria-label="Tour steps" className={styles.steps}>
          {steps.map((step) => (
            <Link
              key={step.href}
              href={step.href}
              onNavigate={() => selectJob(job.id)}
              aria-current={step.href === current ? 'step' : undefined}
              className={styles.step}
            >
              <span className={styles.clock}>{step.time}</span>
              <span>
                <strong>{step.role}</strong>
                {step.task}
                {step.status && (
                  <span className={styles.confirmed}>
                    <Check size={16} aria-hidden />
                    {step.status}
                  </span>
                )}
              </span>
              <ArrowRight size={20} aria-hidden />
            </Link>
          ))}
          <p className={styles.return}>
            <CornerUpLeft size={18} aria-hidden /> Return here with “Guided tour” in the menu or
            your browser’s Back button.
          </p>
        </nav>
      </div>

      <footer className={styles.finish}>
        <div>
          <span className={styles.clock}>1:35</span>
          <strong>From note to decision</strong>
        </div>
        <p>
          The technician confirms the facts. After the rule checks, the team records its decision
          without changing the original schedule.
        </p>
        <div>
          <a
            href="https://github.com/jbouniol/kaoly-hackathon-2026/blob/main/docs/assets/orchestration.svg"
            target="_blank"
            rel="noopener noreferrer"
          >
            View the workflow <ArrowUpRight size={18} aria-hidden />
          </a>
          <Link
            href="/"
            onNavigate={() => {
              if (otherJob) selectJob(otherJob.id);
            }}
          >
            {otherJob ? 'Try Yasmine’s work order' : 'Browse jobs'}{' '}
            <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
      </footer>
    </section>
  );
}
