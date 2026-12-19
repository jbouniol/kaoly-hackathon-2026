import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { assert, describe, expect, it, vi } from 'vitest';
import { blankState, localReview, projectActions } from '@/client/observation';
import { emptyFacts, type Action, type Candidate, type CaseFile } from '@/contracts/events';
import type { WorkspaceState } from '@/contracts/http';
import { amount, buildQueues, dateLabel, draftReview } from '@/features/operations/records';
import { ReviewSheet } from '@/features/operations/review';
import { compareThresholds, ReplayPanel } from '@/features/operations/thresholds';
import { jobSchema, catalogSchema } from '@/contracts/snapshot';
import { evaluate } from '@/rules';

const blocked: Action = {
  id: 'check',
  caseId: 'case',
  queue: 'field',
  kind: 'check',
  status: 'blocked',
  title: 'Check the part',
  amountCents: null,
  basis: null,
  reasons: ['Part already used.'],
  version: 1,
  evidence: [
    {
      kind: 'observed',
      sources: [{ table: 'interventions/interventions_lyon.csv', id: 'LY26-5540', row: 12818 }],
    },
  ],
};
const record: CaseFile = {
  id: blocked.caseId,
  jobId: 'PLAN-2026-0001',
  note: 'Check the control board.',
  createdAt: '2026-12-01T08:30:00Z',
  facts: emptyFacts(),
  actions: [blocked],
};
const state = { ...blankState(), cases: [record] };
const offline = {
  groups: [],
  capabilities: {
    liveInternal: false,
    pair: false,
    extract: false,
    voice: false,
    transcribe: false,
  },
};
const reminder: Candidate = {
  id: 'reminder',
  queue: 'collections',
  category: 'reminder',
  title: 'Pausa Café',
  detail: 'Follow-up',
  entityRef: 'FA2026-011438',
  amountCents: 26040,
  basis: 'TTC',
  dueDate: '2026-11-08',
  blockers: [],
  sources: [{ table: 'finance/factures_idf_sage.csv', id: 'FA2026-011438' }],
};

function view(snapshot: WorkspaceState, index = 0) {
  const candidates = [reminder];
  const rows = buildQueues({
    cases: snapshot.cases,
    candidates,
    actions: projectActions(snapshot, candidates),
    jobs: [],
  });
  const desk = {
    ...snapshot,
    ...offline,
    storage: 'browser' as const,
    review: vi.fn(),
    parts: [],
    selectJob: vi.fn(),
  };
  return renderToStaticMarkup(<ReviewSheet item={rows[index]} desk={desk} />);
}

describe('Operations review', () => {
  it('keeps a confirmed note ahead of candidates, without an approval or a success stamp for a blocked action', () => {
    const html = view(state);
    expect(html).toContain(record.note);
    expect(html).toContain('View sources');
    expect(html).toContain('To verify');
    expect(html).toContain('Hold');
    expect(html).toContain('Reject');
    expect(html).not.toContain('Approve');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('€0.00');
  });
  it('starts a new review with a blank reason and freezes the action and policy versions', () => {
    const action = { ...blocked, status: 'pending' as const, version: 3 };
    const previous = draftReview(action, 'reject', 4);
    previous.reason = 'Needs another check';
    const next = draftReview(action, 'approve', 5);
    action.version = 4;
    expect(next).toEqual({
      actionId: action.id,
      decision: 'approve',
      policyVersion: 5,
      expectedVersion: 3,
      reason: '',
    });
  });
  it('shows the recorded decision and actual reason after a review, not the embedded original action', () => {
    const update = localReview(state, [], {
      actionId: blocked.id,
      decision: 'reject',
      reason: 'Installation confirmed',
      expectedVersion: 1,
      policyVersion: 1,
    });
    const html = view(update);
    expect(html).toContain('role="status"');
    expect(html).toContain('Rejected');
    expect(html).toContain('Installation confirmed');
    expect(html).not.toContain('Hold');
    expect(html).not.toMatch(/>Reject<\/button>/);
    expect(view(update, 1)).not.toContain('Installation confirmed');
  });
  it('shows the pre-tax or tax-included basis without rounding cents or double-counting the candidate detail', () => {
    const html = view(state, 1);
    expect(html).toContain('Approve');
    expect(html).toContain('€260.40 incl. VAT');
    expect(amount(21700, 'HT')).toBe('€217.00 excl. VAT');
    expect(amount(0, null)).toBe('€0.00 · basis to verify');
    expect(html.match(/>Follow-up</g)).toHaveLength(1);
  });
});

it('compares the scheduled return with the documented installation on the same asset', () => {
  const jobs = jobSchema.array().parse(JSON.parse(readFileSync('generated/v1/jobs.json', 'utf8')));
  const catalog = catalogSchema.parse(
    JSON.parse(readFileSync('generated/v1/catalog.json', 'utf8')),
  );
  const job = jobs.find((job) => job.id === record.jobId);
  assert.isDefined(job);
  const actions = evaluate(job, record.facts, catalog, record.id);
  const rows = buildQueues({ jobs, actions, candidates: [], cases: [{ ...record, actions }] });
  const desk = {
    ...state,
    parts: Object.values(catalog.parts),
    ...offline,
    storage: 'browser' as const,
    review: vi.fn(),
    selectJob: vi.fn(),
  };
  const html = renderToStaticMarkup(<ReviewSheet desk={desk} item={rows[0]} />);
  expect(html).toContain('23 November 2026');
  expect(html).toContain('4 December 2026');
  expect(dateLabel(record.createdAt)).toContain('09:30');
  expect(dateLabel('invalid')).toBe('Unknown date');
  expect(html).toContain('Ice maker');
  expect(html).toContain('Comfort');
  expect(html).toContain('Expired, not renewed');
  expect(html).toContain('Awaiting part');
  expect(html).toContain('Part replaced');
  expect(html).toContain('Likely match');
  expect(html).not.toContain('Approve');
  expect(rows.some((item) => item.queue === 'parts' && item.action?.status === 'blocked')).toBe(
    true,
  );
});

describe('Threshold replay', () => {
  const decisions = [10000, 12000, 14500, 21000, 26040].map((amountCents, index) => ({
    id: `event-${index}`,
    caseId: `case-${index}`,
    actionId: `action-${index}`,
    role: 'Operations',
    at: record.createdAt,
    amountCents,
    label: 'Test',
    reason: 'Test',
    sources: [],
    replayEligible: true,
    decision: index === 4 ? ('reject' as const) : ('approve' as const),
  }));
  it('waits for five comparable actions, not five events', () => {
    const events = [
      ...decisions.slice(0, 4),
      decisions[0],
      { ...decisions[4], replayEligible: false },
    ];
    const replay = compareThresholds(events, 50000);
    expect(replay.total).toBe(4);
    expect(replay.proposal).toBeUndefined();
    const html = renderToStaticMarkup(
      <ReplayPanel events={events} current={50000} onSelect={vi.fn()} />,
    );
    expect(html).toContain('Not enough data');
    expect(html).not.toContain('Try €');
  });
  it('chooses the best coverage with no observed rejection, but not a redundant change', () => {
    expect(compareThresholds(decisions, 50000).proposal).toEqual({
      thresholdCents: 25000,
      eligible: 4,
      rejected: 0,
    });
    expect(compareThresholds(decisions, 25000).proposal).toBeUndefined();
    expect(compareThresholds(decisions, 22500).proposal).toBeUndefined();
  });
});
