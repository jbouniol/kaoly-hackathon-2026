import { SourceDrawer } from '@/ui/source-drawer';
import { processingCost } from './economics';
import { labeledSources, number } from './evidence';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import type { Workbench } from '@/contracts/workbench';
import type { AuditEvent, CaseFile } from '@/contracts/events';
import styles from './direction.module.css';

const timestamp = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'short',
  timeStyle: 'short',
});
const status = {
  en_cours: 'En cours',
  planifiee: 'Prévue',
  en_attente_piece: 'En attente de pièce',
};

export function latestDecision({
  job,
  cases,
  events,
}: Pick<Workbench, 'job' | 'cases' | 'events'>) {
  const records = cases.filter((record) => record.jobId === job.id);
  const ids = new Set(records.map((record) => record.id));
  const event = events
    .filter((event) => ids.has(event.caseId) || event.caseId === job.id)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const record = event
    ? records.find((record) => record.id === event.caseId)
    : records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  return { event, record };
}

export function Decision({
  work,
  event,
  record,
}: {
  work: Workbench;
  event?: AuditEvent;
  record?: CaseFile;
}) {
  const { job, jobs, selectJob, storage, ready } = work;
  return (
    <aside className={styles.sheet} aria-label="Intervention sélectionnée">
      <label className={styles.label} htmlFor="direction-job">
        Intervention à suivre
      </label>
      <select id="direction-job" value={job.id} onChange={(e) => selectJob(e.target.value)}>
        {jobs.map((item) => (
          <option key={item.id} value={item.id}>
            {item.clientName} · {item.date.slice(8)}/{item.date.slice(5, 7)} · {item.slot}
          </option>
        ))}
      </select>
      <div className={styles.stack}>
        <span className={styles.label}>Planning d’origine · {status[job.status]}</span>
        <h2>{job.clientName}</h2>
        <p>
          {job.asset.type} {job.asset.brand} · {job.branch}
        </p>
        <p>
          {job.techName} ·{' '}
          {new Date(job.date).toLocaleDateString('fr-FR', {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'long',
          })}{' '}
          · {job.slot}
        </p>
      </div>
      <div className={styles.stack} aria-live="polite">
        <span className={styles.label}>
          {storage === 'browser' ? 'Observation · cet appareil' : 'Espace partagé'}{' '}
        </span>
        {!ready ? (
          <p role="status">{work.notice ? 'Journal indisponible.' : 'Lecture du journal…'}</p>
        ) : (
          <>
            {event ? (
              <>
                <strong className={styles.annotation}>{event.label}</strong>
                <p className={styles.small}>
                  {event.role} · {timestamp.format(new Date(event.at))}
                </p>
                {event.reason && event.reason !== record?.note && <p>{event.reason}</p>}
              </>
            ) : (
              !record && <p>Aucune décision pour cette intervention.</p>
            )}
            {record?.note && <blockquote>« {record.note} »</blockquote>}
          </>
        )}
        <p className={styles.small}>Le planning d’origine reste inchangé.</p>
      </div>
      <div className={styles.actions}>
        <Link className={styles.primary} href={record ? '/operations' : '/'}>
          {record ? 'Revoir dans Opérations' : 'Ouvrir le bon'}
          <ArrowUpRight size={18} aria-hidden />
        </Link>
        {record && <Link href="/">Voir le bon</Link>}
      </div>
      <SourceDrawer
        sources={labeledSources([...job.sources, ...(event?.sources ?? [])])}
        label="Voir les références"
      />
      {work.ready && <TreatmentCost usage={work.usage} />}
    </aside>
  );
}

const currency = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'USD',
  currencyDisplay: 'code',
  maximumFractionDigits: 8,
});
function TreatmentCost({ usage }: Pick<Workbench, 'usage'>) {
  const { rows, usd } = processingCost(usage);
  return (
    <details className={styles.usage}>
      <summary>
        Coût de traitement ·{' '}
        <strong>{usd === null ? 'non disponible' : currency.format(usd)}</strong>
      </summary>
      <p>
        Ensemble de la session, tous dossiers confondus. Mesures déclarées par le navigateur ou
        relevées par le serveur. Estimation technique distincte du prix du service.
      </p>
      {usd === null && (
        <p>Aucun total sans mesure complète et tarif renseigné pour chaque traitement.</p>
      )}
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <strong>
              {row.origin === 'client' ? 'Navigateur' : 'Serveur'} ·{' '}
              {row.costUsd === null ? 'tarif indisponible' : currency.format(row.costUsd)}
            </strong>
            <p>
              Unités d’entrée : {row.inputTokens === null ? 'inconnues' : number(row.inputTokens)} ·
              de sortie : {row.outputTokens === null ? 'inconnues' : number(row.outputTokens)}
            </p>
            {row.seconds !== null && <p>Durée : {number(row.seconds)} s</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}
