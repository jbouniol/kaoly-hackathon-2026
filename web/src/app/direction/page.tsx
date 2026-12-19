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
      label: 'Agences',
      heading: work.ready && event?.label ? event.label : 'Vérifier les retours avant le départ',
      available: true,
    },
    {
      id: 'cash',
      label: 'Trésorerie',
      heading: 'Réduire les délais de paiement',
      available: work.ready && metrics.has('cash_open') && metrics.has('cash_daily'),
    },
    {
      id: 'bridge',
      label: 'Résultat',
      heading: 'Mesurer l’écart au million annuel',
      available: work.ready && metrics.has('expired_value') && metrics.has('slow_quotes_value'),
    },
    {
      id: 'load',
      label: 'Charge',
      heading: 'Où les équipes perdent-elles du temps ?',
      available: work.ready && metrics.has('calls_total') && metrics.has('calls_missed'),
    },
  ].filter((section) => section.available);
  const current = sections.find((section) => section.id === view) ?? sections[0];
  return (
    <div className={styles.board}>
      <div className={styles.heading}>
        <h1>{offerOpen ? 'Contrat de service' : current.heading}</h1>
        <Button
          variant="secondary"
          type="button"
          onClick={() => setOfferOpen(!offerOpen)}
          aria-pressed={offerOpen}
        >
          <FileText size={18} aria-hidden />
          {offerOpen ? 'Retour au suivi' : 'Contrat de service'}
        </Button>
      </div>
      {offerOpen && <Offer work={work} />}
      <div hidden={offerOpen}>
        {sections.length > 1 && (
          <div className={styles.tabs} role="group" aria-label="Indicateurs de direction">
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
