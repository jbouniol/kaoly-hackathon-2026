'use client';

import { useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  CornerUpLeft,
  FileSearch,
  Network,
  Sparkles,
  Timer,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWorkbench } from '@/client/session';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { Buddy, type BuddyMood } from './buddy';
import { startGuidedTour } from './floating-buddy';
import {
  POKE_QUIPS,
  QUICK_TIPS,
  STEP_HOVER_TIPS,
  matchPitchTip,
  playGentleChime,
  useTypewriter,
} from './brevi-brain';
import styles from './tour.module.css';

const visitDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const outcomes = { approve: 'Approved', hold: 'On hold', reject: 'Rejected' };

type CustomAnswer = { label: string; mood: BuddyMood; text: string };

export function Tour() {
  const router = useRouter();
  const { jobs, selectJob, cases, events, metrics, ready, capabilities, notice, chat } =
    useWorkbench();
  const [selectedTip, setSelectedTip] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [custom, setCustom] = useState<CustomAnswer | null>(null);
  const [quipIndex, setQuipIndex] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);

  const job = jobs.find((entry) => entry.id === 'PLAN-2026-0001');
  const note = job
    ? cases
        .filter((entry) => entry.jobId === job.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
    : undefined;
  const decision = note && events.find((event) => event.caseId === note.id && event.decision);

  const progressMood: BuddyMood = !note ? 'wave' : decision ? 'celebrate' : 'point';
  const progressBubble = !note
    ? 'Hi, I’m Brévi! Click me, hover any step below, or ask me a question — then let’s walk through Dylan’s Friday visit together.'
    : decision
      ? 'Nicely done — Dylan’s decision is logged! Jump into Management to trace it, simulate the €1M bridge, or print the memo for Me Dorval.'
      : 'Great start — Dylan’s note is saved. Next stop is Operations to compare the two Lyon records and place a hold with a reason.';

  const activeTip = QUICK_TIPS.find((tip) => tip.id === selectedTip);
  const hoverTip = hoveredKey ? STEP_HOVER_TIPS[hoveredKey] : null;
  const quip = quipIndex !== null ? POKE_QUIPS[quipIndex % POKE_QUIPS.length] : null;

  let buddyMood: BuddyMood = progressMood;
  let bubbleHeading = 'Brévi · Workshop guide';
  let bubbleText = progressBubble;

  if (asking) {
    buddyMood = 'think';
    bubbleHeading = 'Brévi · Thinking…';
    bubbleText = 'Checking the work order and verified Brévane figures…';
  } else if (hoverTip) {
    buddyMood = hoverTip.mood;
    bubbleHeading = `Brévi · ${hoverTip.label}`;
    bubbleText = hoverTip.text;
  } else if (custom) {
    buddyMood = custom.mood;
    bubbleHeading = `Brévi · ${custom.label}`;
    bubbleText = custom.text;
  } else if (activeTip) {
    buddyMood = activeTip.mood;
    bubbleHeading = `Brévi · ${activeTip.label}`;
    bubbleText = activeTip.text;
  } else if (quip) {
    buddyMood = quip.mood;
    bubbleHeading = 'Brévi · Workshop note';
    bubbleText = quip.text;
  }

  const { displayed, done, revealAll } = useTypewriter(bubbleText, asking ? 6 : 3, 16);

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
  const current = !note ? '/' : decision ? '/direction' : '/operations';
  const hasCash = ['cash_open', 'cash_daily'].every((key) =>
    metrics.some((metric) => metric.key === key),
  );
  const entry =
    capabilities.voice || capabilities.transcribe ? 'Try without microphone' : 'Type work order';
  const review = capabilities.extract ? 'Review my note' : 'Complete work order';

  function beginWithBrevi() {
    if (!job) return;
    playGentleChime(true);
    startGuidedTour();
    selectJob(job.id);
    router.push('/');
  }

  function handlePoke() {
    playGentleChime(false);
    setSelectedTip(null);
    setCustom(null);
    setQuipIndex((prev) => (prev === null ? 0 : (prev + 1) % POKE_QUIPS.length));
  }

  async function handleAsk(event: React.FormEvent) {
    event.preventDefault();
    const q = prompt.trim();
    if (!q || asking || !job) return;
    setPrompt('');
    setSelectedTip(null);
    setQuipIndex(null);
    const localMatch = matchPitchTip(q);
    if (localMatch && !chat) {
      setCustom({ label: 'Answer', mood: localMatch.mood, text: localMatch.text });
      return;
    }
    if (
      localMatch &&
      !/\b(dylan|board|carte|stock|kalda|yasmine|pausa|replace|remplac)\b/i.test(q)
    ) {
      setCustom({ label: localMatch.label, mood: localMatch.mood, text: localMatch.text });
      return;
    }
    if (chat) {
      setAsking(true);
      try {
        const reply = await chat({ jobId: job.id, question: q });
        setCustom({ label: 'Live answer', mood: 'happy', text: reply.text });
      } catch {
        setCustom({
          label: 'Answer',
          mood: localMatch?.mood ?? 'point',
          text:
            localMatch?.text ??
            'I can walk you through Dylan’s duplicate return, Lyon’s paper workflow, the conversation history, or the €9.5k + €3.9k/mo contract — try starting the tour!',
        });
      } finally {
        setAsking(false);
      }
    } else {
      setCustom({
        label: 'Answer',
        mood: 'point',
        text: 'Great question — try starting the tour or picking one of the quick topics above to inspect the live records.',
      });
    }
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
            <div className={styles.buddyCol}>
              <Buddy
                mood={buddyMood}
                size={112}
                interactive
                talking={!done || asking}
                onPoke={handlePoke}
              />
              <span className={styles.pokeHint}>
                <Sparkles size={11} aria-hidden /> Click me
              </span>
            </div>
            <div
              className={styles.bubble}
              aria-live="polite"
              onClick={done ? undefined : revealAll}
            >
              <span className={styles.bubbleName}>{bubbleHeading}</span>
              <p>
                {displayed}
                {(!done || asking) && <span className={styles.caret} aria-hidden="true" />}
              </p>
            </div>
          </div>

          <div className={styles.tips} role="group" aria-label="Quick questions for Brévi">
            {QUICK_TIPS.slice(0, 4).map((tip) => (
              <button
                key={tip.id}
                type="button"
                className={styles.tipBtn}
                aria-pressed={selectedTip === tip.id}
                onClick={() => {
                  setCustom(null);
                  setQuipIndex(null);
                  setSelectedTip(selectedTip === tip.id ? null : tip.id);
                }}
              >
                {tip.label}
              </button>
            ))}
          </div>

          <form className={styles.askForm} onSubmit={(e) => void handleAsk(e)}>
            <input
              type="text"
              className={styles.askInput}
              placeholder="Ask Brévi anything (EN / FR)…"
              aria-label="Ask Brévi a question"
              maxLength={200}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <button
              type="submit"
              className={styles.askSend}
              disabled={!prompt.trim() || asking}
              aria-label="Ask Brévi"
            >
              <ArrowUp size={15} strokeWidth={2.25} aria-hidden />
            </button>
          </form>
        </div>
      </div>

      <div className={styles.columns}>
        <article
          className={styles.sheet}
          onMouseEnter={() => setHoveredKey('case')}
          onMouseLeave={() => setHoveredKey(null)}
        >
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
              onMouseEnter={() => setHoveredKey(step.href)}
              onMouseLeave={() => setHoveredKey(null)}
              onFocus={() => setHoveredKey(step.href)}
              onBlur={() => setHoveredKey(null)}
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
