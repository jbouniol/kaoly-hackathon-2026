import type { Job, Part } from '@/contracts/snapshot';
import { ACTION_STATUS_LABELS, assetTypeLabel, normalizeText } from '@/rules/common';

export const jobTypes = {
  depannage: 'Repair',
  revisite: 'Return',
  preventive: 'Preventive maintenance',
};
export const jobStatuses = {
  en_cours: 'In progress',
  planifiee: 'Scheduled',
  en_attente_piece: 'Waiting for part',
};
export const decisions = ACTION_STATUS_LABELS;
const dateFormats = {
  day: new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }),
  label: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' }),
  compact: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: '2-digit' }),
};
export function when(iso: string, style: keyof typeof dateFormats = 'label') {
  const label = dateFormats[style].format(new Date(iso));
  return label[0].toUpperCase() + label.slice(1);
}
export function slot(value: string) {
  return value.replace('-', ' – ');
}
export function pieceName(part?: Part) {
  return part?.family === 'REGUL' ? 'Board' : 'Part';
}

function normalize(value: string) {
  return normalizeText(value).replace(/[’'-]/g, ' ');
}

export function normalizeJobQuery(query: string): string[] {
  const trimmed = normalize(query).trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

export function indexJob(job: Job): string {
  const { asset } = job;
  return normalize(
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
      assetTypeLabel(asset.type),
      asset.brand,
      asset.model,
      job.date,
      when(job.date, 'day'),
      when(job.date, 'compact'),
    ].join(' '),
  );
}

export function searchJobs(jobs: Job[], query: string) {
  const terms = normalizeJobQuery(query);
  if (!terms.length) return jobs;
  return jobs.filter((job) => {
    const haystack = indexJob(job);
    return terms.every((term) => haystack.includes(term));
  });
}
