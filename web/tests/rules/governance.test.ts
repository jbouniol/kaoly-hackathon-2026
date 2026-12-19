import { describe, expect, it } from 'vitest';
import { actionSchema, type AuditEvent, type Candidate } from '../../src/contracts/events';
import { initialPolicy, type Policy } from '../../src/contracts/policy';
import { canAutomate, candidateAction, isReplayEligible, replay } from '../../src/rules/governance';

const reminder: Candidate = {
  id: 'reminder:FA2026-011438',
  entityRef: 'FA2026-011438',
  title: 'Pausa Café',
  detail: 'Facture échue.',
  category: 'reminder',
  queue: 'collections',
  amountCents: 26040,
  basis: 'TTC',
  dueDate: '2026-11-08',
  blockers: [],
  sources: [{ table: 'finance/factures_idf_sage.csv', id: 'FA2026-011438', row: 28759 }],
};
const live: Policy = { ...initialPolicy, mode: 'live_internal' };

describe('limits on internal collection tasks', () => {
  it('changes eligibility for Pausa Café without ever claiming a task was created', () => {
    const low = { ...live, autoCents: 25000 };
    expect(canAutomate(reminder, low)).toBe(false);
    expect(canAutomate(reminder, initialPolicy)).toBe(false);
    expect(canAutomate(reminder, live)).toBe(true);
    expect(candidateAction(reminder, initialPolicy).reasons.join()).toContain('Observation');
    expect(candidateAction(reminder, low).reasons.join()).toContain('€250 incl. VAT');
    const action = actionSchema.parse(candidateAction(reminder, live));
    expect(action).toMatchObject({
      id: reminder.id,
      caseId: reminder.id,
      kind: 'reminder',
      status: 'pending',
      amountCents: 26040,
      basis: 'TTC',
    });
  });
  it.each<Partial<Candidate>>([
    { amountCents: null },
    { amountCents: 0 },
    { amountCents: -1 },
    { basis: 'HT' },
    { blockers: ['Litige'] },
    { dueDate: null },
    { dueDate: '2026-12-01' },
    { dueDate: '2026-12-02' },
    { sources: [] },
    { entityRef: '' },
  ])('blocks a reminder with a gap: %o', (fields) => {
    const c = { ...reminder, ...fields };
    expect(isReplayEligible(c)).toBe(false);
    expect(canAutomate(c, live)).toBe(false);
    expect(candidateAction(c, live).status).toBe('blocked');
  });
  it('uses strict comparisons and hard caps even with out-of-band settings', () => {
    expect(canAutomate(reminder, { ...live, autoCents: 26040 })).toBe(false);
    expect(canAutomate({ ...reminder, amountCents: 49999 }, live)).toBe(true);
    expect(canAutomate({ ...reminder, amountCents: 50000 }, { ...live, autoCents: 100000 })).toBe(
      false,
    );
    expect(canAutomate({ ...reminder, category: 'quote' }, live)).toBe(false);
    expect(canAutomate({ ...reminder, queue: 'field' }, live)).toBe(false);
  });
  it('routes high amounts and disputes for explicit review', () => {
    const reasons = (c: Partial<Candidate>) =>
      candidateAction({ ...reminder, ...c }, live).reasons.join();
    expect(reasons({ amountCents: 200000 })).not.toContain('Finance approval');
    expect(reasons({ amountCents: 200001 })).toContain('Finance approval');
    expect(reasons({ blockers: ['Litige'] })).toContain('Finance approval');
    expect(reasons({ queue: 'field', category: 'quote', amountCents: 2000001 })).toContain(
      'management approval',
    );
    expect(reasons({ queue: 'parts', category: 'capex', amountCents: 1000000 })).not.toContain(
      'Dorval',
    );
    expect(reasons({ queue: 'parts', category: 'capex', amountCents: 1000001 })).toContain(
      'Dorval',
    );
  });
});

it('replays the last comparable human decision once, with neither holds nor unmarked events', () => {
  const base: AuditEvent = {
    id: '1',
    caseId: 'a',
    at: '2026-12-01T10:00:00Z',
    role: 'Opérations',
    label: 'Décision',
    reason: 'Revue humaine',
    sources: reminder.sources,
    decision: 'approve',
    amountCents: 26040,
    replayEligible: true,
  };
  const events: AuditEvent[] = [
    base,
    { ...base, id: '2', caseId: 'b', amountCents: 24999 },
    { ...base, id: '3', caseId: 'a', at: '2026-12-01T11:00:00Z', decision: 'reject' },
    { ...base, id: '4', caseId: 'c', replayEligible: false },
    { ...base, id: '5', caseId: 'd', decision: 'hold' },
    { ...base, id: '6', caseId: 'e', replayEligible: undefined },
    { ...base, id: '7', caseId: 'f', amountCents: null },
    { ...base, id: '8', caseId: 'g', amountCents: 50000 },
    { ...base, id: '9', caseId: 'h', amountCents: 0 },
  ];
  const result = replay(events);
  expect(result).toEqual(replay([...events].reverse()));
  expect(result).toContainEqual({ thresholdCents: 25000, eligible: 1, rejected: 0 });
  expect(result).toContainEqual({ thresholdCents: 50000, eligible: 2, rejected: 1 });
  expect(replay([]).every((row) => !row.eligible && !row.rejected)).toBe(true);
});
