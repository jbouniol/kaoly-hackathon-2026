import type { Workbench } from '@/contracts/workbench';
import { shortDate } from '@/rules/common';
import { Crosswalk, intersiteGroups } from './crosswalk';
import styles from './direction.module.css';

const branches = [
  { city: 'Paris', branch: 'Gennevilliers', year: 1994 },
  { city: 'Lyon', branch: 'Vénissieux', year: 2023 },
] as const;

export function Branches({ work }: { work: Workbench }) {
  const { jobs, manifest } = work;
  if (!work.ready && work.notice)
    return <p role="alert">Planning indisponible. Rechargez la page.</p>;
  if (!work.ready) return <p role="status">Lecture du planning…</p>;
  if (!jobs.length) return <p>Planning indisponible. Aucun total calculé.</p>;
  const dates = jobs.map((job) => job.date).sort();
  const groups = intersiteGroups(work.groups);
  return (
    <section className={styles.tree} aria-label="Interventions par agence">
      <header>
        <strong className={styles.value}>{jobs.length}</strong>
        <h2>interventions au planning</h2>
        <p className={styles.small}>
          Du {shortDate(dates[0])} au {shortDate(dates[dates.length - 1])}
        </p>
      </header>
      <figure>
        <svg
          viewBox="0 0 600 88"
          aria-hidden="true"
          className={styles.fork}
          preserveAspectRatio="none"
        >
          <path d="M300 6V22 Q300 42 280 42 H172 Q150 42 150 64 V80 M300 22 Q300 42 320 42 H428 Q450 42 450 64 V80" />
          <circle cx="300" cy="6" r="5" />
          <circle cx="150" cy="80" r="5" />
          <circle cx="450" cy="80" r="5" />
        </svg>
        <div className={styles.sites}>
          {branches.map(({ city, branch, year }) => {
            const local = jobs.filter((job) => job.branch === branch);
            return (
              <div key={branch}>
                <h3>
                  {city} <span>· {year}</span>
                </h3>
                <p className={styles.small}>{branch}</p>
                <strong>{local.length} interventions</strong>
                <p>{local.filter((job) => job.status === 'en_cours').length} en cours</p>
                <p>
                  {local.filter((job) => job.status === 'en_attente_piece').length} en attente de
                  pièce
                </p>
              </div>
            );
          })}
        </div>
        {!groups.length && (
          <figcaption className={styles.small}>
            Le planning rassemble les deux agences. Les fiches clients restent distinctes.
          </figcaption>
        )}
      </figure>
      {groups.length > 0 && <Crosswalk work={work} groups={groups} />}
      <details>
        <summary>Source du planning</summary>
        <p>
          Planning des interventions · {shortDate(manifest.scheduleAsOf.slice(0, 10))}. Une ligne
          par intervention, regroupée par agence. Les dates indiquent la fondation à Paris et le
          rachat à Lyon, d’après l’organigramme du 1ᵉʳ décembre 2026.
        </p>
      </details>
    </section>
  );
}
