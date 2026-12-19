'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Check, Minus, X } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { Buddy, type BuddyMood } from './buddy';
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
    // Ignore restricted storage environments.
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

  if (!active || pathname === '/demo') return null;

  const note = cases
    .filter((entry) => entry.jobId === DYLAN_JOB_ID)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const hasDylanNote = Boolean(note);
  const hasDecision = Boolean(
    note && events.some((event) => event.caseId === note.id && event.decision),
  );

  let stepLabel = 'Step 1 of 3 · Field';
  let mood: BuddyMood = pathname === '/' ? 'point' : 'wave';
  let message =
    pathname === '/'
      ? 'Type or dictate Dylan’s check note, verify the facts, then tap Confirm work order.'
      : 'Start on Field with Dylan’s Friday job and confirm his return-visit check note.';
  let next: { href: string; label: string; selectDylan?: boolean } | null =
    pathname === '/' ? null : { href: '/', label: 'Next step', selectDylan: true };

  if (hasDylanNote && !hasDecision) {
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
            label: 'Next step',
          };
  } else if (hasDecision) {
    stepLabel = 'Step 3 of 3 · Management';
    mood = 'celebrate';
    message =
      pathname === '/direction'
        ? 'Decision traced! Try the Profit tab, print the court brief, or summarize & email it.'
        : 'Decision logged! Head to Management to trace it — you can even summarize & email it!';
    next =
      pathname === '/direction'
        ? null
        : { href: '/direction', label: 'Next step', selectDylan: true };
  }

  if (minimized) {
    return (
      <button
        type="button"
        className={`bs-no-print ${styles.avatarBtn}`}
        onClick={() => setMinimized(false)}
        aria-label={`Open Brévi guided tour (${stepLabel})`}
      >
        <Buddy mood={mood} size={46} />
        <span className={styles.dot} aria-hidden="true" />
      </button>
    );
  }

  return (
    <aside className={`bs-no-print ${styles.card}`} aria-label="Brévi guided tour assistant">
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
        <Buddy mood={mood} size={56} />
        <p className={styles.text}>{message}</p>
      </div>

      <div className={styles.footer}>
        <Link href="/demo" className={styles.tourLink}>
          Tour overview
        </Link>
        {next ? (
          <Link
            href={next.href}
            className={styles.nextLink}
            onClick={() => {
              if (next.selectDylan) selectJob(DYLAN_JOB_ID);
            }}
          >
            {next.label}
            <ArrowRight size={14} aria-hidden />
          </Link>
        ) : hasDecision && pathname === '/direction' ? (
          <button type="button" className={styles.nextLink} onClick={() => setTourActive(false)}>
            <Check size={14} aria-hidden />
            Finish tour
          </button>
        ) : null}
      </div>
    </aside>
  );
}
