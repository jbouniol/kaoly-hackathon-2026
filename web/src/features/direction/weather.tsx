import { Thermometer } from 'lucide-react';
import { useState } from 'react';
import { request } from '@/client/api';
import { branchSchema, type Branch, type Job } from '@/contracts/snapshot';
import { Button } from '@/ui/primitives/button';
import { number } from './evidence';
import styles from './direction.module.css';

type Reading = { branch: Branch; temperatureC: number; at: string; source: string; url: string };
type AgencyJob = Pick<Job, 'id' | 'branch'>;
const timestamp = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'short',
  timeStyle: 'short',
});

export async function loadWeather(jobs: AgencyJob[]) {
  return Promise.all(
    branchSchema.options.map(async (branch) => {
      const job = jobs.find((item) => item.branch === branch);
      if (!job) return { branch, reading: null };
      try {
        const { data } = await request<Reading>(`/api/weather?id=${encodeURIComponent(job.id)}`);
        if (
          data.branch === branch &&
          Number.isFinite(data.temperatureC) &&
          Number.isFinite(Date.parse(data.at)) &&
          data.source === 'Open-Meteo' &&
          data.url === 'https://open-meteo.com/'
        )
          return { branch, reading: data };
      } catch {
        // Each site remains readable if the other is unavailable.
        return { branch, reading: null };
      }
      return { branch, reading: null };
    }),
  );
}

type WeatherResult = Awaited<ReturnType<typeof loadWeather>>;

export function Weather({ jobs }: { jobs: AgencyJob[] }) {
  const [state, setState] = useState<WeatherResult | 'loading' | null>(null);
  const pending = state === 'loading';
  const rows = Array.isArray(state) ? state : [];
  const attribution = rows.find((row) => row.reading)?.reading;
  async function refresh() {
    if (pending) return;
    setState('loading');
    setState(await loadWeather(jobs));
  }
  return (
    <div>
      <Button type="button" variant="secondary" onClick={refresh} disabled={pending}>
        <Thermometer size={18} aria-hidden />
        {pending
          ? 'Lecture des températures…'
          : !state
            ? 'Météo actuelle des agences'
            : attribution
              ? 'Actualiser la météo'
              : 'Réessayer la météo'}
      </Button>
      <div aria-live="polite" aria-busy={pending}>
        {rows.length > 0 && (
          <>
            <dl className={styles.ledger}>
              {rows.map(({ branch, reading }) => (
                <div key={branch}>
                  <dt>
                    <strong>{branch}</strong>
                    {reading && (
                      <time className={`block ${styles.small}`} dateTime={reading.at}>
                        {timestamp.format(new Date(reading.at))}
                      </time>
                    )}
                  </dt>
                  <dd>{reading ? `${number(reading.temperatureC)} °C` : 'Indisponible'}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.small}>
              Températures du jour, heure de Paris. Elles ne font pas partie de l’historique des
              appels.
            </p>
            {attribution && (
              <a
                className="underline underline-offset-4"
                href={attribution.url}
                rel="noreferrer"
                target="_blank"
              >
                Source : {attribution.source}
              </a>
            )}
          </>
        )}
      </div>
    </div>
  );
}
