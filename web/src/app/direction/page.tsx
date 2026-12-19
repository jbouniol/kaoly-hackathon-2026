'use client';

import { useState } from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/ui/primitives/button';
import { useWorkbench } from '@/client/session';
import { Branches } from '@/features/direction/branches';
import { Decision, latestDecision } from '@/features/direction/decision';
import { Offer } from '@/features/direction/offer';
import { Cash } from '@/features/direction/cash';
import { Bridge } from '@/features/direction/bridge';
import { Workload } from '@/features/direction/workload';
import styles from '@/features/direction/direction.module.css';

export default function DirectionPage() {
  const work = useWorkbench();
  const [offerOpen, setOfferOpen] = useState(false);
  const [view, setView] = useState('branches');
  const { event, record } = latestDecision(work);
  const metrics = new Map(work.metrics.map((m) => [m.key, m]));
  const sections = [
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
  ].filter((section) => section.available);
  const current = sections.find((section) => section.id === view) ?? sections[0];
  return (
    <div className={styles.board}>
      <div className={styles.heading}>
        <h1>{offerOpen ? 'Service agreement' : current.heading}</h1>
        <Button
          variant="secondary"
          type="button"
          onClick={() => setOfferOpen(!offerOpen)}
          aria-pressed={offerOpen}
        >
          <FileText size={18} aria-hidden />
          {offerOpen ? 'Back to management' : 'Service agreement'}
        </Button>
      </div>
      {offerOpen && <Offer work={work} />}
      <div hidden={offerOpen}>
        {sections.length > 1 && (
          <div className={styles.tabs} role="group" aria-label="Management metrics">
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                onClick={() => setView(section.id)}
                aria-pressed={current.id === section.id}
              >
                {section.label}
              </button>
            ))}
          </div>
        )}
        <div hidden={current.id !== 'branches'}>
          <div className={styles.split}>
            <Branches work={work} />
            <Decision work={work} event={event} record={record} />
          </div>
        </div>
        {sections
          .filter((section) => section.id !== 'branches')
          .map((section) => (
            <div key={section.id} hidden={current.id !== section.id}>
              {section.id === 'cash' && <Cash metrics={metrics} />}
              {section.id === 'bridge' && <Bridge metrics={metrics} parts={work.parts} />}
              {section.id === 'load' && <Workload metrics={metrics} jobs={work.jobs} />}
            </div>
          ))}
      </div>
    </div>
  );
}
