import type { Workbench } from '@/contracts/workbench';
import { shortDate } from '@/rules/common';
import { ScheduleMixChart } from './charts';
import { Crosswalk, intersiteGroups } from './crosswalk';
import styles from './direction.module.css';

const branches = [
  { city: 'Paris', branch: 'Gennevilliers', year: 1994 },
  { city: 'Lyon', branch: 'Vénissieux', year: 2023 },
] as const;

export function Branches({ work }: { work: Workbench }) {
  const { jobs, manifest } = work;
  if (!work.ready && work.notice) return <p role="alert">Schedule unavailable. Reload the page.</p>;
  if (!work.ready) return <p role="status">Loading schedule…</p>;
  if (!jobs.length) return <p>Schedule unavailable. No totals to display.</p>;
  const dates = jobs.map((job) => job.date).sort();
  const groups = intersiteGroups(work.groups);
  return (
    <section className={styles.tree} aria-label="Jobs by branch">
      <header>
        <strong className={styles.value}>{jobs.length}</strong>
        <h2>jobs on the schedule</h2>
        <p className={styles.small}>
          From {shortDate(dates[0])} to {shortDate(dates[dates.length - 1])}
        </p>
      </header>
      <figure>
        <div className={styles.forkWrap} aria-hidden="true">
          <svg viewBox="0 0 600 88" className={styles.fork} preserveAspectRatio="none">
            <path
              vectorEffect="non-scaling-stroke"
              d="M300 6V22 Q300 42 280 42 H172 Q150 42 150 64 V82 M300 22 Q300 42 320 42 H428 Q450 42 450 64 V82"
            />
          </svg>
          <span className={styles.forkDotTop} />
          <span className={styles.forkDotLeft} />
          <span className={styles.forkDotRight} />
        </div>
        <div className={styles.sites}>
          {branches.map(({ city, branch, year }) => {
            const local = jobs.filter((job) => job.branch === branch);
            return (
              <div key={branch}>
                <h3>
                  {city} <span>· {year}</span>
                </h3>
                <p className={styles.small}>{branch}</p>
                <strong>{local.length} jobs</strong>
                <p>{local.filter((job) => job.status === 'en_cours').length} in progress</p>
                <p>
                  {local.filter((job) => job.status === 'en_attente_piece').length} waiting for
                  parts
                </p>
              </div>
            );
          })}
        </div>
        {!groups.length && (
          <figcaption className={styles.small}>
            Both branches share a schedule. Customer records remain separate.
          </figcaption>
        )}
      </figure>
      <ScheduleMixChart jobs={jobs} />
      {groups.length > 0 && <Crosswalk work={work} groups={groups} />}
      <details>
        <summary>Schedule source</summary>
        <p>
          Job schedule as of {shortDate(manifest.scheduleAsOf.slice(0, 10))}. One row per job,
          grouped by branch. The years mark the founding of the Paris branch and the acquisition of
          the Lyon branch, as recorded in the organisation chart dated 1 December 2026.
        </p>
      </details>
    </section>
  );
}
