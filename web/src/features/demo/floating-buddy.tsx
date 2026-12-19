'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Check, Crosshair, Minus, X } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { Buddy, type BuddyMood } from './buddy';
import { POKE_QUIPS, playGentleChime, spotlightTarget, useTypewriter } from './brevi-brain';
import styles from './floating-buddy.module.css';

const TOUR_KEY = 'brevane:tour-active';
const TOUR_EVENT = 'brevane:tour-change';
const DYLAN_JOB_ID = 'PLAN-2026-0001';

function readTourActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribeTour(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(TOUR_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(TOUR_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function setTourActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) window.sessionStorage.setItem(TOUR_KEY, '1');
    else window.sessionStorage.removeItem(TOUR_KEY);
  } catch {
    /* Ignore restricted storage environments. */
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}

export function startGuidedTour(): void {
  setTourActive(true);
}

export function FloatingBuddy(): React.JSX.Element | null {
  const pathname = usePathname();
  const { cases, events, selectJob } = useWorkbench();
  const active = useSyncExternalStore(subscribeTour, readTourActive, () => false);
  const [minimized, setMinimized] = useState(false);
  const [quipIndex, setQuipIndex] = useState<number | null>(null);

  const note = cases
    .filter((entry) => entry.jobId === DYLAN_JOB_ID)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const hasDylanNote = Boolean(note);
  const hasDecision = Boolean(
    note && events.some((event) => event.caseId === note.id && event.decision),
  );

  let stepNum = 1;
  let stepLabel = 'Step 1 of 3 · Field';
  let mood: BuddyMood = pathname === '/' ? 'point' : 'wave';
  let message =
    pathname === '/'
      ? 'Type or dictate Dylan’s check note, verify the facts, then tap Confirm work order.'
      : 'Start on Field with Dylan’s Friday job and confirm his return-visit check note.';
  let next: { href: string; label: string; selectDylan?: boolean } | null =
    pathname === '/' ? null : { href: '/', label: 'Go to Field', selectDylan: true };
  let spotlightSelectors =
    pathname === '/' ? ['[class*="reportChoices"]', '[class*="callRow"]'] : [];

  if (hasDylanNote && !hasDecision) {
    stepNum = 2;
    stepLabel = 'Step 2 of 3 · Operations';
    mood = 'point';
    message =
      pathname === '/operations'
        ? 'Compare the two Lyon records in the Field queue, pick Hold, and save a short reason.'
        : 'Work order saved! Open Operations next to review Dylan’s return visit and hold it.';
    next =
      pathname === '/operations'
        ? null
        : {
            href: note ? `/operations?case=${encodeURIComponent(note.id)}` : '/operations',
            label: 'Go to Operations',
          };
    spotlightSelectors =
      pathname === '/operations' ? ['[class*="detail"]', '[role="tablist"]'] : [];
  } else if (hasDecision) {
    stepNum = 3;
    stepLabel = 'Step 3 of 3 · Management';
    mood = 'celebrate';
    message =
      pathname === '/direction'
        ? 'Decision traced! Check the Profit waterfall, print the court brief, or email a summary.'
        : 'Decision logged! Head to Management to trace it — you can even summarize & email it!';
    next =
      pathname === '/direction'
        ? null
        : { href: '/direction', label: 'Go to Management', selectDylan: true };
    spotlightSelectors =
      pathname === '/direction' ? ['[role="tablist"]', '[class*="offerBtn"]'] : [];
  }

  const quip = quipIndex !== null ? POKE_QUIPS[quipIndex % POKE_QUIPS.length] : null;
  const activeMood = quip ? quip.mood : mood;
  const activeText = quip ? quip.text : message;
  const { displayed, done, revealAll } = useTypewriter(active && !minimized ? activeText : '');

  if (!active || pathname === '/demo') return null;

  function handlePoke() {
    playGentleChime(stepNum === 3);
    setQuipIndex((prev) => (prev === null ? 0 : (prev + 1) % POKE_QUIPS.length));
  }

  if (minimized) {
    return (
      <button
        type="button"
        className={`bs-no-print ${styles.avatarBtn}`}
        onClick={() => {
          setMinimized(false);
          setQuipIndex(null);
        }}
        aria-label={`Open Brévi guided tour (${stepLabel})`}
      >
        <Buddy mood={activeMood} size={46} interactive />
        <span className={styles.dot} aria-hidden="true" />
      </button>
    );
  }

  return (
    <aside className={`bs-no-print ${styles.card}`} aria-label="Brévi guided tour assistant">
      <div className={styles.progress} aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} data-state={n < stepNum ? 'done' : n === stepNum ? 'active' : 'idle'} />
        ))}
      </div>

      <div className={styles.top}>
        <span className={styles.badge}>Brévi · {stepLabel}</span>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setMinimized(true)}
            aria-label="Minimize guide"
          >
            <Minus size={15} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setTourActive(false)}
            aria-label="Dismiss guided tour"
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      </div>

      <div className={styles.body}>
        <Buddy mood={activeMood} size={60} interactive talking={!done} onPoke={handlePoke} />
        <p className={styles.text} onClick={done ? () => setQuipIndex(null) : revealAll}>
          {displayed}
          {!done && <span className={styles.caret} aria-hidden="true" />}
        </p>
      </div>

      <div className={styles.footer}>
        <Link href="/demo" className={styles.tourLink}>
          Overview
        </Link>
        {!next && spotlightSelectors.length > 0 && (
          <button
            type="button"
            className={styles.showBtn}
            onClick={() => {
              setQuipIndex(null);
              spotlightTarget(spotlightSelectors);
            }}
          >
            <Crosshair size={13} aria-hidden />
            Show me where
          </button>
        )}
        {next ? (
          <Link
            href={next.href}
            className={styles.nextLink}
            onClick={() => {
              setQuipIndex(null);
              if (next.selectDylan) selectJob(DYLAN_JOB_ID);
            }}
          >
            {next.label}
            <ArrowRight size={14} aria-hidden />
          </Link>
        ) : hasDecision && pathname === '/direction' ? (
          <button
            type="button"
            className={styles.nextLink}
            onClick={() => {
              playGentleChime(true);
              setTourActive(false);
            }}
          >
            <Check size={14} aria-hidden />
            Finish
          </button>
        ) : null}
      </div>
    </aside>
  );
}
