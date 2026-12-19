import type { Action, Candidate, CaseFile, Queue, Review } from '@/contracts/events';
import type { Job } from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import { ACTION_STATUS_LABELS, normalizeText, vatLabel } from '@/rules/common';

export const queues: Record<Queue, string> = {
  field: 'Field',
  contracts: 'Contracts',
  collections: 'Collections',
  parts: 'Parts',
};

export function isQueue(value: string | null): value is Queue {
  return value !== null && Object.hasOwn(queues, value);
}

export const states: Record<Action['status'], string> = ACTION_STATUS_LABELS;

export type RecordItem = {
  id: string;
  title: string;
  queue: Queue;
  action?: Action;
  record?: CaseFile;
  job?: Job;
  candidate?: Candidate;
};

export function displayStatus({ action, candidate }: RecordItem) {
  if (!action || isClosed(action)) return action?.status;
  return action.kind === 'duplicate_review' || candidate?.blockers.length
    ? 'blocked'
    : action.status;
}

export function draftReview(
  action: Action,
  decision: Review['decision'],
  policyVersion: number,
): Review {
  return {
    actionId: action.id,
    decision,
    reason: '',
    expectedVersion: action.version,
    policyVersion,
  };
}

export function buildQueues({
  actions,
  cases,
  jobs,
  candidates,
}: Pick<Workbench, 'actions' | 'cases' | 'jobs' | 'candidates'>) {
  const byJob = new Map(jobs.map((job) => [job.id, job]));
  const byCase = new Map<string, Action[]>();
  const items: RecordItem[] = [];
  for (const action of actions) {
    const group = byCase.get(action.caseId);
    if (group) group.push(action);
    else byCase.set(action.caseId, [action]);
  }
  for (const record of cases) {
    const job = byJob.get(record.jobId);
    const title = job?.clientName ?? 'Field note';
    const current = byCase.get(record.id);
    if (!current) {
      items.push({ id: record.id, title, queue: 'field', record, job });
      continue;
    }
    for (const action of current) {
      items.push({ id: action.id, title, queue: action.queue, action, record, job });
    }
  }
  for (const candidate of candidates) {
    const action = byCase.get(candidate.id)?.find((a) => a.id === candidate.id);
    items.push({
      id: candidate.id,
      title: candidate.title,
      queue: candidate.queue,
      candidate,
      action,
      job: byJob.get(candidate.entityRef),
    });
  }
  return items;
}

const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' });
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Europe/Paris' });
const time = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

export function amount(cents: number, basis: Action['basis']) {
  return `${money.format(cents / 100)} ${basis ? vatLabel(basis) : '· basis to verify'}`;
}

export function dateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return (value.length === 10 ? day : time).format(date);
}

export function relatedVisit(job: Job) {
  const part = job.expectedPart;
  if (!part) return;
  return job.priorReturns.find((visit) => visit.partRefs.includes(part) && visit.date < job.date);
}

export function isClosed(action: Action) {
  return (
    action.status === 'approved' ||
    action.status === 'rejected' ||
    action.status === 'applied_internal'
  );
}

export function searchText(item: RecordItem): string {
  return normalizeText(
    [
      item.title,
      item.record?.note,
      item.job?.techName,
      item.job?.branch,
      item.action?.title,
      item.candidate?.detail,
      item.candidate?.entityRef,
      item.job?.id,
    ].join(' '),
  );
}
