'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import styles from './flow-stepper.module.css';

export function FlowStepper(): React.JSX.Element | null {
  const path = usePathname();
  const { cases = [], events = [] } = useWorkbench();

  if (path === '/demo') return null;

  const fieldDone = cases.length > 0;
  const opsDone = events.some((event) => Boolean(event.decision));

  const steps = [
    { href: '/', title: 'Field', subtitle: 'Capture & check', done: fieldDone, count: 0 },
    {
      href: '/operations',
      title: 'Operations',
      subtitle: 'Review & decide',
      done: opsDone,
      count: cases.length,
    },
    {
      href: '/direction',
      title: 'Management',
      subtitle: 'Trace, simulate & email',
      done: false,
      count: 0,
    },
  ];

  return (
    <nav className={`${styles.bar} bs-no-print`} aria-label="Workflow steps">
      <div className={styles.inner}>
        <ol className={styles.list}>
          {steps.map((step, index) => {
            const active = path === step.href;
            const markerClass = step.done
              ? `${styles.marker} ${styles.markerDone}`
              : active
                ? `${styles.marker} ${styles.markerActive}`
                : styles.marker;
            return (
              <Fragment key={step.href}>
                {index > 0 && (
                  <li
                    aria-hidden="true"
                    className={
                      steps[index - 1].done
                        ? `${styles.connector} ${styles.connectorDone}`
                        : styles.connector
                    }
                  />
                )}
                <li className={styles.stepItem}>
                  <Link
                    href={step.href}
                    className={styles.link}
                    aria-current={active ? 'step' : undefined}
                  >
                    <span className={markerClass} aria-hidden="true">
                      {step.done && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className={styles.title}>{step.title}</span>
                    <span className={styles.subtitle}>{step.subtitle}</span>
                    {step.count > 0 && (
                      <span className={styles.count} aria-label={`${step.count} open`}>
                        {step.count}
                      </span>
                    )}
                  </Link>
                </li>
              </Fragment>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
