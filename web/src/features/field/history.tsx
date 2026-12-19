import {
  BookOpen,
  CalendarDays,
  CheckCheck,
  ClipboardCheck,
  History,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import type { Job, Part } from '@/contracts/snapshot';
import { assetTypeLabel, shortDate } from '@/rules/common';
import { coverage } from '@/rules/coverage';
import { Dialog } from '@/ui/primitives/dialog';
import { Button } from '@/ui/primitives/button';
import { SourceDrawer } from '@/ui/source-drawer';
import { jobStatuses, jobTypes, pieceName, slot, when } from './labels';
import styles from './work-order.module.css';

type RecordProps = { job: Job; part?: Part };

function Proof({ job, part }: RecordProps) {
  const { parentVisit, priorReturns, asset } = job;
  if (!parentVisit) return null;
  const name = pieceName(part);
  return (
    <Dialog
      title="Compare work orders"
      description={`${job.clientName} · ${assetTypeLabel(asset.type)} ${asset.brand}`}
      trigger={
        <Button variant="plain" className="shrink-0 px-0 underline underline-offset-4">
          <BookOpen aria-hidden size={18} />
          View work orders
        </Button>
      }
    >
      <div className={`${styles.comparison} ${styles.copy}`}>
        <div>
          <span>Diagnosis · {when(parentVisit.date)}</span>
          <strong>
            {parentVisit.outcome === 'piece_a_commander'
              ? `${name} to order`
              : 'Original work order'}
          </strong>
        </div>
        {priorReturns.map((prior) => (
          <div key={prior.id}>
            <span>Work order · {when(prior.date)}</span>
            <strong>
              {name} <u>replaced</u>
            </strong>
          </div>
        ))}
        <div>
          <span>Return · {when(job.date)}</span>
          <strong>
            {name} <u>expected</u>
          </strong>
        </div>
      </div>
      <div className="mt-6 space-y-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-copper">
          <TriangleAlert aria-hidden size={19} />
          Probable match
        </h3>
        <p>Same machine, same fault, and same part{part ? `: ${part.label}` : '.'}</p>
        <p>
          The resolved return does not cite the original work order. Check with dispatch before
          moving the part. The visit stays on the schedule.
        </p>
      </div>
      <SourceDrawer
        sources={[
          ...parentVisit.sources,
          ...priorReturns.flatMap((visit) => visit.sources),
          ...job.sources,
        ]}
      />
    </Dialog>
  );
}

export function CheckBeforeLeaving({ job, part }: RecordProps) {
  const [prior] = job.priorReturns;
  if (!prior) return null;
  return (
    <div className={styles.check}>
      <div className={styles.comparison}>
        <div>
          <span>Scheduled return</span>
          <strong>
            {pieceName(part)} <u>expected</u>
          </strong>
        </div>
        <div>
          <span>Work order · {when(prior.date)}</span>
          <strong>
            {pieceName(part)} <u>replaced</u>
          </strong>
        </div>
      </div>
      <div className={styles.warning}>
        <TriangleAlert size={24} aria-hidden />
        <div className="grow">
          <p className="text-xl font-semibold leading-6">{pieceName(part)} already replaced?</p>
          <p>Check before leaving.</p>
        </div>
        <Proof job={job} part={part} />
      </div>
    </div>
  );
}

export function MachineHistory({ job, part, showProof }: RecordProps & { showProof: boolean }) {
  const { asset, parentVisit, priorReturns } = job;
  const visits = parentVisit ? [parentVisit, ...priorReturns] : priorReturns;
  return (
    <aside className={styles.history} aria-label="Machine record">
      <h2>
        <History aria-hidden size={22} />
        Machine history
      </h2>
      <ol className={styles.timeline}>
        {parentVisit && (
          <li>
            <Wrench size={16} aria-hidden />
            <p>{when(parentVisit.date)} · Diagnosis</p>
            <strong>
              {parentVisit.outcome === 'piece_a_commander' ? 'Part to order' : 'Original visit'}
            </strong>
            {parentVisit.symptom && <blockquote>“{parentVisit.symptom}”</blockquote>}
          </li>
        )}
        {priorReturns.map((prior) => (
          <li key={prior.id}>
            <ClipboardCheck size={16} aria-hidden />
            <p>{when(prior.date)} · Resolved return</p>
            <strong>{pieceName(part)} replaced</strong>
            <div className="text-sm text-muted">
              Installation recorded{prior.minutes !== null ? ` · ${prior.minutes} min on site` : ''}
            </div>
          </li>
        ))}
        {!visits.length && asset.installed && (
          <li>
            <Wrench size={16} aria-hidden />
            <p>{shortDate(asset.installed)}</p>
            <strong>Commissioned</strong>
          </li>
        )}
        {!visits.length && asset.lastCheck && (
          <li>
            <CheckCheck size={16} aria-hidden />
            <p>{shortDate(asset.lastCheck)}</p>
            <strong>Last leak test</strong>
          </li>
        )}
        <li>
          <CalendarDays size={16} aria-hidden />
          <p>
            {when(job.date)} · {jobTypes[job.type]}
          </p>
          <strong>{jobStatuses[job.status]}</strong>
          <div className="text-sm text-muted">Scheduled slot · {slot(job.slot)}</div>
        </li>
      </ol>
      {part && (
        <div className={styles.stock}>
          <h3 className="bs-label mb-1 text-muted">Warehouse stock</h3>
          <p className="text-balance">{part.label}</p>
          <dl className="mt-3 flex gap-8">
            <div>
              <dt>Lyon</dt>
              <dd>{part.stock.Vénissieux}</dd>
            </div>
            <div>
              <dt>Paris</dt>
              <dd>{part.stock.Gennevilliers}</dd>
            </div>
          </dl>
          <p className="mt-2 text-sm text-muted">Stock does not confirm delivery.</p>
        </div>
      )}
      <div className="border-t border-line pt-4">
        <h3 className="bs-label mb-1 text-muted">Contract</h3>
        <p>{coverage(job).reason}</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5">
        {showProof && priorReturns.length > 0 && <Proof job={job} part={part} />}
        <SourceDrawer sources={[...job.sources, ...visits.flatMap((visit) => visit.sources)]} />
      </div>
    </aside>
  );
}
