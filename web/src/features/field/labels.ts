import type { Job, Part } from '@/contracts/snapshot';
import type { Action } from '@/contracts/events';

export const jobTypes = {
  depannage: 'Dépannage',
  revisite: 'Retour',
  preventive: 'Entretien préventif',
};
export const jobStatuses = {
  en_cours: 'En cours',
  planifiee: 'Planifiée',
  en_attente_piece: 'En attente de pièce',
};
export const decisions: Record<Action['status'], string> = {
  draft: 'Brouillon',
  blocked: 'Bloqué',
  pending: 'À vérifier',
  approved: 'Approuvé',
  rejected: 'Rejeté',
  applied_internal: 'Tâche interne créée',
};
const dateFormats = {
  day: new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }),
  label: new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long' }),
  compact: new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' }),
};
export function when(iso: string, style: keyof typeof dateFormats = 'label') {
  const label = dateFormats[style].format(new Date(iso));
  return label[0].toUpperCase() + label.slice(1);
}
export function slot(value: string) {
  return value.replaceAll(':', ' h ').replace('-', ' – ');
}
export function pieceName(part?: Part) {
  return part?.family === 'REGUL' ? 'Carte' : 'Pièce';
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’'-]/g, ' ');
}
export function searchJobs(jobs: Job[], query: string) {
  const terms = normalize(query).trim().split(/\s+/);
  if (!terms[0]) return jobs;
  return jobs.filter((job) => {
    const { asset } = job;
    const haystack = normalize(
      [
        job.clientName,
        job.id,
        job.techName,
        job.branch,
        job.branch === 'Vénissieux' ? 'Lyon' : 'Paris IDF',
        job.status,
        jobStatuses[job.status],
        jobTypes[job.type],
        job.priority,
        asset.type,
        asset.brand,
        asset.model,
        job.date,
        when(job.date, 'day'),
        when(job.date, 'compact'),
      ].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
}
