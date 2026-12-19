'use client';

import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CornerUpLeft,
  FileSearch,
  Network,
  Timer,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWorkbench } from '@/client/session';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { Buddy, type BuddyMood } from './buddy';
import { startGuidedTour } from './floating-buddy';
import styles from './tour.module.css';

const visitDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const outcomes = { approve: 'Approved', hold: 'On hold', reject: 'Rejected' };

const QUICK_TIPS: { id: string; label: string; mood: BuddyMood; text: string }[] = [
  {
    id: 'lyon',
    label: 'Why is Lyon different?',
    mood: 'think',
    text: 'Acquired in April 2023, Lyon still runs on EBP and paper work orders photographed on Fridays. Brévane Simply bridges both sites without forcing an ERP merger.',
  },
  {
    id: 'ai',
    label: 'How is the AI logged?',
    mood: 'point',
    text: 'Every call records its model, tokens, latency, compression savings, and estimated micro-euro cost in the AI log drawer. A human always confirms before anything is saved.',
  },
  {
    id: 'contract',
    label: 'How does the contract fit €10k?',
    mood: 'happy',
    text: 'Setup is €9,500 excl. VAT — under Me Dorval’s €10,000 capex threshold — plus €3,900/mo Opex (less than one refused hire). The 5% variable fee is capped at €40,000 on CFO-reconciled receipts.',
  },
];

export function Tour() {
  const router = useRouter();
  const { jobs, selectJob, cases, events, metrics, ready, capabilities, notice } = useWorkbench();
  const [selectedTip, setSelectedTip] = useState<string | null>(null);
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

  const progressMood: BuddyMood = !note ? 'wave' : decision ? 'celebrate' : 'point';
  const progressBubble = !note
    ? 'Hi, I’m Brévi! Let’s walk through Dylan’s Friday return visit in three quick stops — from his van, to Operations, to the CEO & court brief.'
    : decision
      ? 'Nicely done — Dylan’s decision is logged! Jump into Management to trace it, simulate the €1M bridge, or print the memo for Me Dorval.'
      : 'Great start — Dylan’s note is saved. Next stop is Operations to compare the two Lyon records and place a hold with a reason.';

  const activeTip = QUICK_TIPS.find((tip) => tip.id === selectedTip);
  const buddyMood = activeTip ? activeTip.mood : progressMood;
  const bubbleText = activeTip ? activeTip.text : progressBubble;

  function beginWithBrevi() {
    if (!job) return;
    startGuidedTour();
    selectJob(job.id);
    router.push('/');
  }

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
      <div className={styles.hero}>
        <div className={styles.intro}>
          <p className={styles.kicker}>
            <Timer size={18} aria-hidden /> Guided tour · 1 min 45 s
          </p>
          <h1 id="tour-title">Should Dylan go back on Friday?</h1>
          <p>
            Dylan is due back at a school in Lyon to replace a control board. A paper work order
            says someone has already replaced it.
          </p>
          <div className={styles.heroActions}>
            <Button type="button" onClick={beginWithBrevi}>
              Start tour with Brévi
              <ArrowRight size={18} aria-hidden />
            </Button>
          </div>
        </div>

        <div className={styles.buddyStage} aria-label="Meet Brévi, your workshop guide">
          <div className={styles.buddyRow}>
            <Buddy mood={buddyMood} size={100} />
            <div className={styles.bubble} aria-live="polite">
              <span className={styles.bubbleName}>
                {activeTip ? `Brévi · ${activeTip.label}` : 'Brévi · Workshop guide'}
              </span>
              <p>{bubbleText}</p>
            </div>
          </div>
          <div className={styles.tips} role="group" aria-label="Quick questions for Brévi">
            {QUICK_TIPS.map((tip) => (
              <button
                key={tip.id}
                type="button"
                className={styles.tipBtn}
                aria-pressed={selectedTip === tip.id}
                onClick={() => setSelectedTip(selectedTip === tip.id ? null : tip.id)}
              >
                {tip.label}
              </button>
            ))}
          </div>
        </div>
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
        <div className={styles.finishLinks}>
          <Dialog
            title="AI workflow architecture"
            description="Build-time orchestration and runtime human-in-the-loop execution across Field, Operations, and Management."
            trigger={
              <Button type="button" variant="plain" className="px-0 underline underline-offset-4">
                <Network size={18} aria-hidden />
                View the workflow
              </Button>
            }
          >
            <div className={styles.workflowFrame}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/orchestration.svg"
                alt="Brévane Simply AI agent orchestration and runtime workflow diagram"
                className={styles.workflowImg}
              />
              <a href="/orchestration.svg" target="_blank" rel="noopener noreferrer">
                Open full SVG in new tab <ArrowUpRight size={16} aria-hidden />
              </a>
            </div>
          </Dialog>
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
