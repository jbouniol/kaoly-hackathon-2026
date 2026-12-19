'use client';

import { ArrowRight, ArrowUpRight, Check, CornerUpLeft, FileSearch, Timer } from 'lucide-react';
import Link from 'next/link';
import { useWorkbench } from '@/client/session';
import { when } from '@/features/field/labels';
import { Button } from '@/ui/primitives/button';
import styles from './tour.module.css';

export function Tour() {
  const { jobs, selectJob, cases, events, metrics, ready, capabilities, notice } = useWorkbench();
  const job = jobs.find((entry) => entry.id === 'PLAN-2026-0001');

  if (!ready || !job) {
    return (
      <section className={styles.guide}>
        <h1>Visite guidée</h1>
        {!ready ? (
          notice ? (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Réessayer d’ouvrir le planning
            </Button>
          ) : (
            <p role="status">Lecture du planning…</p>
          )
        ) : (
          <p role="alert">
            Le bon de Dylan ne figure pas dans ce planning.{' '}
            <Link href="/">Choisir une autre intervention</Link>
          </p>
        )}
      </section>
    );
  }

  const previous = job.priorReturns.find((visit) => visit.id === 'LY26-5540');
  const otherJob = jobs.find((entry) => entry.id === 'PLAN-2026-0157');
  const note = cases
    .filter((entry) => entry.jobId === job.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const decision = note && events.find((event) => event.caseId === note.id && event.decision);
  const current = !note ? '/' : decision ? '/direction' : '/operations';
  const hasCash = ['cash_open', 'cash_daily'].every((key) =>
    metrics.some((metric) => metric.key === key),
  );
  const steps = [
    {
      time: '0:15',
      role: 'Terrain · Ouvrir le bon de Dylan',
      href: '/',
      task: note
        ? 'Relisez votre note avant de passer à la file Terrain dans Opérations.'
        : `Ouvrez « Voir les bons ». ${capabilities.voice || capabilities.transcribe ? 'Dictez ou écrivez' : 'Écrivez'} « Vérifier la carte avant le départ », puis confirmez le bon.`,
      status: note && 'Bon enregistré',
    },
    {
      time: '0:55',
      role: 'Opérations · Vérifier le retour',
      href: '/operations',
      task: 'Dans la file Terrain, comparez les deux bons. Choisissez « Suspendre », indiquez pourquoi et confirmez. Vérifiez le journal.',
      status: decision?.label,
    },
    {
      time: '1:15',
      role: 'Direction · Suivre la décision',
      href: '/direction',
      task: hasCash
        ? 'Relisez la décision. Dans « Trésorerie », simulez un délai plus court, puis consultez le prix du « Contrat de service ».'
        : 'Retrouvez la dernière décision sur le bon de Dylan. Ouvrez « Contrat de service » pour voir le prix et les conditions.',
    },
  ];

  return (
    <section className={styles.guide} aria-labelledby="tour-title">
      <div className={styles.intro}>
        <p className={styles.kicker}>
          <Timer size={18} aria-hidden /> Visite guidée · 1 min 45 s
        </p>
        <h1 id="tour-title">Dylan doit-il repartir vendredi ?</h1>
        <p>
          À Lyon, Dylan doit retourner au lycée pour changer une carte de commande. D’après un bon
          papier, elle a déjà été remplacée.
        </p>
      </div>

      <div className={styles.columns}>
        <article className={styles.sheet}>
          <p className={styles.kicker}>
            {job.branch} · {job.techName}
          </p>
          <h2>{job.clientName}</h2>
          <p>
            {job.asset.type} {job.asset.brand}
          </p>
          <dl className={styles.evidence}>
            {previous && (
              <div>
                <dt>Bon du {when(previous.date)}</dt>
                <dd>Carte remplacée</dd>
              </div>
            )}
            <div>
              <dt>Retour du {when(job.date)}</dt>
              <dd>Carte attendue</dd>
            </div>
          </dl>
          <p className={styles.review}>
            <FileSearch size={20} aria-hidden /> Même machine, même pièce. Est-ce la même panne ?
            Vérifiez avant de décider du déplacement.
          </p>
        </article>

        <nav aria-label="Étapes du parcours" className={styles.steps}>
          {steps.map((step) => (
            <Link
              key={step.href}
              href={step.href}
              onNavigate={() => selectJob(job.id)}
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
            <CornerUpLeft size={18} aria-hidden /> Revenez ici avec « Visite guidée » dans le menu
            ou le bouton Retour du navigateur.
          </p>
        </nav>
      </div>

      <footer className={styles.finish}>
        <div>
          <span className={styles.clock}>1:35</span>
          <strong>De la note à la décision</strong>
        </div>
        <p>
          Le technicien confirme les faits. Les règles de gestion vérifient le dossier. L’équipe
          décide, sans modifier le planning d’origine.
        </p>
        <div>
          <a
            href="https://github.com/jbouniol/kaoly-hackathon-2026/blob/main/docs/assets/orchestration.svg"
            target="_blank"
            rel="noopener noreferrer"
          >
            Voir le schéma en anglais <ArrowUpRight size={18} aria-hidden />
          </a>
          <Link
            href="/"
            onNavigate={() => {
              if (otherJob) selectJob(otherJob.id);
            }}
          >
            {otherJob ? 'Essayer le bon de Yasmine' : 'Explorer les interventions'}{' '}
            <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
      </footer>
    </section>
  );
}
