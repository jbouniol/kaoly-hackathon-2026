import type { Job, Part } from '@/contracts/snapshot';
import type { Action } from '@/contracts/events';
import { assetTypeLabel } from '@/rules/common';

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
export const decisions: Record<Action['status'], string> = {
  draft: 'Draft',
  blocked: 'Blocked',
  pending: 'To verify',
  approved: 'Approved',
  rejected: 'Rejected',
  applied_internal: 'Internal task created',
};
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
        assetTypeLabel(asset.type),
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
