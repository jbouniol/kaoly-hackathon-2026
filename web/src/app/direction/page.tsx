'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { FileText, Mail, Printer } from 'lucide-react';
import { Button } from '@/ui/primitives/button';
import { SummaryEmailModal } from '@/ui/summary-email';
import { useWorkbench } from '@/client/session';
import { Branches } from '@/features/direction/branches';
import { Decision, latestDecision } from '@/features/direction/decision';
import { Offer } from '@/features/direction/offer';
import { Cash } from '@/features/direction/cash';
import { Bridge } from '@/features/direction/bridge';
import { Workload } from '@/features/direction/workload';
import { CourtBrief } from '@/features/direction/court-brief';
import { initialScenario, workingCapital, type Scenario } from '@/features/direction/economics';
import styles from '@/features/direction/direction.module.css';

type TabId = 'branches' | 'cash' | 'bridge' | 'load';

export default function DirectionPage() {
  const work = useWorkbench();
  const [offerOpen, setOfferOpen] = useState(false);
  const [view, setView] = useState<TabId>('branches');
  const [scenario, setScenario] = useState<Scenario>(initialScenario);
  const [cashDays, setCashDays] = useState(10);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    branches: null,
    cash: null,
    bridge: null,
    load: null,
  });

  const metrics = useMemo(() => new Map(work.metrics.map((m) => [m.key, m])), [work.metrics]);
  const { event, record } = latestDecision(work);

  const sections: { id: TabId; label: string; heading: string; available: boolean }[] = [
    {
      id: 'branches',
      label: 'Branches',
      heading: work.ready && event?.label ? event.label : 'Management',
      available: true,
    },
    {
      id: 'cash',
      label: 'Cash flow',
      heading: 'Collect payments sooner',
      available: work.ready && metrics.has('cash_open') && metrics.has('cash_daily'),
    },
    {
      id: 'bridge',
      label: 'Profit',
      heading: 'How far are we from the €1m annual target?',
      available: work.ready && metrics.has('expired_value') && metrics.has('slow_quotes_value'),
    },
    {
      id: 'load',
      label: 'Workload',
      heading: 'Where are teams losing time?',
      available: work.ready && metrics.has('calls_total') && metrics.has('calls_missed'),
    },
  ];

  const current =
    sections.find((section) => section.id === view && section.available) ?? sections[0];
  const cashOpen = metrics.get('cash_open');
  const cashDaily = metrics.get('cash_daily');
  const cashPreview = cashOpen && cashDaily ? workingCapital(cashOpen, cashDaily, cashDays) : null;

  function onTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const enabled = sections.filter((s) => s.available);
    if (enabled.length < 2) return;
    const idx = enabled.findIndex((s) => s.id === current.id);
    if (idx === -1) return;
    let next: (typeof enabled)[number] | undefined;
    if (e.key === 'ArrowRight') next = enabled[(idx + 1) % enabled.length];
    else if (e.key === 'ArrowLeft') next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    setView(next.id);
    tabRefs.current[next.id]?.focus();
  }

  return (
    <div className={styles.board}>
      <div className={`bs-no-print ${styles.screenOnly}`}>
        <div className={styles.heading}>
          <h1>{offerOpen ? 'Service agreement' : current.heading}</h1>
          <div className={styles.headerActions}>
            <SummaryEmailModal
              scope="executive"
              defaultAudience="safeguard"
              trigger={
                <Button variant="secondary" type="button">
                  <Mail size={18} aria-hidden />
                  Summary &amp; email
                </Button>
              }
            />
            <Button variant="secondary" type="button" onClick={() => window.print()}>
              <Printer size={18} aria-hidden />
              Print court brief
            </Button>
            <Button
              variant="secondary"
              type="button"
              className={offerOpen ? undefined : styles.offerBtn}
              onClick={() => setOfferOpen(!offerOpen)}
              aria-pressed={offerOpen}
            >
              <FileText size={18} aria-hidden />
              {offerOpen ? 'Back to management' : 'Service agreement · €9.5k + €3.9k/mo'}
            </Button>
          </div>
        </div>

        {offerOpen ? (
          <Offer work={work} />
        ) : (
          <>
            <div
              className={styles.tabs}
              role="tablist"
              aria-label="Management metrics"
              onKeyDown={onTabKeyDown}
            >
              {sections.map((section) => {
                const selected = current.id === section.id;
                return (
                  <button
                    key={section.id}
                    ref={(el) => {
                      tabRefs.current[section.id] = el;
                    }}
                    id={`direction-tab-${section.id}`}
                    role="tab"
                    type="button"
                    aria-selected={selected}
                    aria-controls={`direction-panel-${section.id}`}
                    tabIndex={selected ? 0 : -1}
                    disabled={!section.available}
                    onClick={() => setView(section.id)}
                  >
                    {section.label}
                  </button>
                );
              })}
            </div>

            {!work.ready && !work.notice ? (
              <div
                className={styles.skeletonGrid}
                role="status"
                aria-label="Loading management data"
              >
                <div className={`bs-skeleton ${styles.skeletonMain}`} />
                <div className={`bs-skeleton ${styles.skeletonSide}`} />
              </div>
            ) : (
              <div
                id={`direction-panel-${current.id}`}
                role="tabpanel"
                aria-labelledby={`direction-tab-${current.id}`}
              >
                {current.id === 'branches' && (
                  <div className={styles.split}>
                    <Branches work={work} />
                    <Decision work={work} event={event} record={record} />
                  </div>
                )}
                {current.id === 'cash' && (
                  <Cash metrics={metrics} days={cashDays} onDaysChange={setCashDays} />
                )}
                {current.id === 'bridge' && (
                  <Bridge
                    metrics={metrics}
                    parts={work.parts}
                    scenario={scenario}
                    onScenarioChange={setScenario}
                    cashReleaseCents={cashPreview?.release}
                    cashDays={cashPreview?.days}
                  />
                )}
                {current.id === 'load' && <Workload metrics={metrics} jobs={work.jobs} />}
              </div>
            )}
          </>
        )}
      </div>

      <CourtBrief work={work} metrics={metrics} scenario={scenario} />
    </div>
  );
}
