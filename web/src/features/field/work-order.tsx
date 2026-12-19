'use client';

import { useState } from 'react';
import { CalendarDays, Clock3, ClipboardList, UserRound } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import type { Job } from '@/contracts/snapshot';
import { emptyFacts } from '@/contracts/events';
import { assetTypeLabel } from '@/rules/common';
import { coverage } from '@/rules/coverage';
import { fluidAction } from '@/rules/fluids';
import { Button } from '@/ui/primitives/button';
import { CompanionCall } from './companion-call';
import { Mentor } from './mentor';
import { JobPicker } from './picker';
import { CheckBeforeLeaving, MachineHistory } from './history';
import { Receipt } from './receipt';
import { Report } from './report';
import { jobTypes, jobStatuses, when, slot } from './labels';
import styles from './work-order.module.css';

function Equipment({ job }: { job: Job }) {
  const { asset } = job;
  return (
    <div className={styles.equipment}>
      {asset.type === 'Machine à glaçons' && (
        <svg
          aria-hidden="true"
          viewBox="0 0 104 104"
          width="92"
          height="92"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 18 35 5l59 10v64L69 96 10 84Z M10 18l59 11 25-14M69 29v67M10 58l59 11M69 69l25-16M10 77l59 12 25-17M14 85v6l6 1 3-5m35 7v6l6 1 2-5m20-12v5l4-3v-5" />
          <path d="m16 25 48 9v28l-48-9Zm0 0 5 7 43 8M21 32v17l-5 4m5-4 43 8M33 36v3l18 3v-3M15 64l35 7m-35-3 35 7m-35-3 35 7M76 70v8m4-11v8m4-11v8m4-11v8" />
          <circle cx="59" cy="77" r="3" />
        </svg>
      )}
      <div>
        <p className="bs-label text-muted">
          Equipment{asset.installed ? ` · ${asset.installed.slice(0, 4)}` : ''}
        </p>
        <p className="text-xl leading-7 font-semibold">
          {assetTypeLabel(asset.type)} {asset.brand}
        </p>
        {asset.gas && (
          <p className="text-muted">
            {asset.gas} ·{' '}
            {asset.chargeGrams === null
              ? 'Charge to read from nameplate'
              : `${(asset.chargeGrams / 1000).toLocaleString('en-GB')} kg`}
          </p>
        )}
      </div>
    </div>
  );
}

function CaseHeader({ job }: { job: Job }) {
  return (
    <>
      <header className={styles.identification}>
        <span className="bs-label">
          <ClipboardList aria-hidden size={18} /> Work order
        </span>
        <span>
          {jobTypes[job.type]} · {job.priority}
        </span>
      </header>
      <div className={styles.heading}>
        <div className={styles.appointment}>
          <time dateTime={job.date}>
            <CalendarDays size={18} aria-hidden />
            {when(job.date, 'day')}
          </time>
          <span>
            <Clock3 size={18} aria-hidden />
            {slot(job.slot)}
          </span>
        </div>
        <h1 id="client-name">{job.clientName}</h1>
        <p className={styles.status}>
          {job.branch} · {jobStatuses[job.status]}
        </p>
        <Equipment job={job} />
      </div>
    </>
  );
}

function WorkSheet() {
  const { job, jobs, parts, ready, notice, cases } = useWorkbench();
  const [dirty, setDirty] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [calling, setCalling] = useState(false);
  const part = parts.find((item) => item.ref === job.expectedPart);
  const record = cases.find((item) => item.jobId === job.id);
  const inspection = fluidAction(job, emptyFacts(), coverage(job));
  return (
    <div className={styles.frame}>
      <div className={styles.toolbar}>
        <div className="flex items-center gap-3">
          <UserRound size={20} aria-hidden />
          <strong>{job.techName}</strong>
        </div>
        <div className="flex items-center gap-4">
          {ready && (
            <>
              <span className="hidden text-muted sm:inline">
                {jobs.length} scheduled jobs · {job.date.slice(0, 4)}
              </span>
              <JobPicker disabled={capturing || calling} dirty={dirty} />
            </>
          )}
        </div>
      </div>
      <div className={styles.layout}>
        <article className={styles.sheet} aria-labelledby="client-name">
          <div className={styles.tear} aria-hidden />
          <CaseHeader job={job} />
          <div className={styles.content}>
            {!record && (
              <>
                {job.priorReturns.length > 0 ? (
                  <CheckBeforeLeaving job={job} part={part} />
                ) : (
                  <>
                    {part && (
                      <div className="border-b border-line py-4">
                        <p className="bs-label text-muted">Expected part</p>
                        <p className="text-lg font-semibold">{part.label}</p>
                      </div>
                    )}
                    {inspection && inspection.kind !== 'fluid_review' && (
                      <div className="my-4">
                        <p className="bs-label text-muted">Leak test</p>
                        <p className="text-lg font-semibold">{inspection.title}</p>
                        {inspection.reasons.slice(0, 3).map((line) => (
                          <p className="text-muted" key={line}>
                            {line}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {record && <Receipt record={record} />}
            <div className={styles.commands}>
              {ready ? (
                <>
                  <CompanionCall
                    open={calling}
                    onOpenChange={setCalling}
                    disabled={capturing}
                    part={part}
                  />
                  <Report
                    calling={calling}
                    another={!!record}
                    capturing={capturing}
                    onBusy={setCapturing}
                    onDirty={setDirty}
                  />
                  <Mentor />
                </>
              ) : notice ? (
                <Button variant="secondary" onClick={() => window.location.reload()}>
                  Reload schedule
                </Button>
              ) : (
                <p role="status">Opening schedule…</p>
              )}
            </div>
          </div>
        </article>
        <MachineHistory job={job} part={part} showProof={!!record} />
      </div>
    </div>
  );
}

export function WorkOrder() {
  const { job } = useWorkbench();
  return (
    <main className={styles.desk}>
      <WorkSheet key={job.id} />
    </main>
  );
}
