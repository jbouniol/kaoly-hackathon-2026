import { describe, expect, it } from 'vitest';
import {
  blankState,
  deserialize,
  insertCase,
  localPolicy,
  localReview,
  projectActions,
} from '@/client/observation';
import { emptyFacts, type Candidate, type Review } from '@/contracts/events';
import { initialPolicy } from '@/contracts/policy';

const item: Candidate = {
  id: 'case',
  entityRef: 'FA2026-011438',
  category: 'reminder',
  queue: 'collections',
  title: 'Pausa Café',
  detail: 'Overdue',
  amountCents: 26040,
  basis: 'TTC',
  dueDate: '2026-11-08',
  blockers: [],
  sources: [{ table: 'finance/factures_idf_sage.csv', id: 'FA2026-011438' }],
};
const decision: Review = {
  actionId: item.id,
  expectedVersion: 1,
  policyVersion: 1,
  decision: 'approve',
  reason: 'Reference checked',
};

describe('single device observation', () => {
  it('retains decisions across reload, without creating a task or executing an action', () => {
    const next = localReview(blankState(), [item], decision);
    const restored = deserialize(JSON.stringify(next));
    expect(restored.events).toHaveLength(1);
    expect(restored.events[0]).toMatchObject({
      actionId: item.id,
      role: 'Operations',
      label: 'Proposal approved',
      amountCents: 26040,
      replayEligible: true,
    });
    expect(projectActions(restored, [item])).toMatchObject([
      { id: item.id, status: 'approved', version: 2 },
    ]);
    expect(() => localReview(restored, [item], decision)).toThrow(/has changed/);
  });
  it('does not approve a blocked candidate or elevate browser mode', () => {
    const blocked = { ...item, blockers: ['Missing evidence'] };
    expect(() => localReview(blankState(), [blocked], decision)).toThrow(/Review this case/);
    expect(() => localPolicy(blankState(), { ...initialPolicy, mode: 'live_internal' })).toThrow(
      /Sync your workspace/,
    );
    expect(
      deserialize(
        JSON.stringify({ ...blankState(), policy: { ...initialPolicy, mode: 'live_internal' } }),
      ).policy.mode,
    ).toBe('shadow');
  });
  it('invalidates proposals when the threshold changes', () => {
    const next = localPolicy(blankState(), { ...initialPolicy, autoCents: 25000 });
    expect(next.policy.version).toBe(2);
    expect(() => localReview(next, [item], decision)).toThrow(/has changed/);
  });
  it('keeps only one copy of an acknowledged work order', () => {
    const now = '2026-12-01T09:00:00Z';
    const data = {
      record: {
        id: 'test',
        jobId: 'PLAN-2026-0001',
        facts: emptyFacts(),
        note: 'Check the control board.',
        createdAt: now,
        actions: [],
      },
      event: {
        id: 'log',
        caseId: 'test',
        at: now,
        role: 'Technician',
        label: 'Work order saved',
        reason: 'Review',
        sources: [],
      },
    };
    const next = insertCase(insertCase(blankState(), data), data);
    expect(next.cases).toHaveLength(1);
    expect(next.events).toHaveLength(1);
  });
});
