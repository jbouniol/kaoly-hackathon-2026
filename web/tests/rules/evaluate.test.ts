import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionSchema, emptyFacts } from '../../src/contracts/events';
import { catalogSchema, jobSchema } from '../../src/contracts/snapshot';
import { evaluate } from '../../src/rules';
import { initialPolicy } from '../../src/contracts/policy';

const jobs = jobSchema.array().parse(JSON.parse(readFileSync('generated/v1/jobs.json', 'utf8')));
const catalog = catalogSchema.parse(JSON.parse(readFileSync('generated/v1/catalog.json', 'utf8')));
function scheduled(id: string) {
  const job = jobs.find((j) => j.id === id);
  if (!job) throw Error(`Missing scheduled job: ${id}`);
  return job;
}
const lyon = scheduled('PLAN-2026-0001');
const paris = scheduled('PLAN-2026-0157');

describe('scheduled work orders', () => {
  it('always allows a sourced human review and produces stable, unique action ids', () => {
    expect(jobs).toHaveLength(190);
    const ids: string[] = [];
    for (const job of jobs) {
      const result = evaluate(job, emptyFacts(), catalog, job.id);
      expect(result).toEqual(evaluate(job, emptyFacts(), catalog, job.id));
      expect(result.some((a) => a.queue === 'field' && a.status === 'pending')).toBe(true);
      for (const action of result) {
        ids.push(action.id);
        actionSchema.parse(action);
        expect(action.caseId).toBe(job.id);
        expect(action.evidence.flatMap((e) => e.sources)).toContainEqual(job.sources[0]);
        expect(action.title).toBeTruthy();
        expect(action.reasons.length).toBeGreaterThan(0);
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('stops a possible duplicate even on a blank manual note, without cancelling or pricing it', () => {
    for (const facts of [emptyFacts(), { ...emptyFacts(), minutes: 61, completed: true }]) {
      const actions = evaluate(lyon, facts, catalog, 'review');
      expect(actions[0]).toMatchObject({ kind: 'duplicate_review', status: 'pending' });
      expect(actions[0].title).toContain('Control board already replaced');
      const reasons = actions.flatMap((a) => a.reasons).join();
      expect(reasons).toContain('Comfort expired on 28/02/2025');
      expect(reasons).toContain('0 in Lyon, 3 in Paris');
      expect(
        actions[0].evidence
          .filter((e) => e.kind === 'inferred')
          .flatMap((e) => e.sources.map((s) => s.id)),
      ).toEqual(expect.arrayContaining(['LY26-5539', 'LY26-5540']));
      expect(actions.some((a) => a.kind === 'transfer' && a.status === 'blocked')).toBe(true);
      expect(actions.some((a) => a.kind === 'fluid_review' && a.status === 'blocked')).toBe(true);
      expect(actions.every((a) => a.amountCents === null)).toBe(true);
    }
  });
  it('relies on the part history, not a technician or a fixed mission id', () => {
    const matches = jobs.filter(
      (job) =>
        job.branch === 'Vénissieux' &&
        evaluate(job, emptyFacts(), catalog, job.id).some((a) => a.kind === 'duplicate_review'),
    );
    expect(matches).toHaveLength(4);
    const noPrior = { ...lyon, priorReturns: [] };
    expect(
      evaluate(noPrior, emptyFacts(), catalog, 'other').some((a) => a.kind === 'duplicate_review'),
    ).toBe(false);
  });
  it.each([
    [60, 17100],
    [61, 21700],
    [90, 21700],
    [91, 26300],
  ])('prices %i minutes of work separately from a leak test', (minutes, amountCents) => {
    const actions = evaluate(paris, { ...emptyFacts(), minutes }, catalog, 'paris');
    expect(actions.find((a) => a.kind === 'invoice')).toMatchObject({
      amountCents,
      basis: 'HT',
      status: 'draft',
    });
    expect(actions.find((a) => a.kind === 'fluid_offer')).toMatchObject({
      amountCents: 14500,
      basis: 'HT',
      status: 'draft',
    });
    expect(actions.some((a) => a.kind === 'fluid_register')).toBe(false);
  });
  it('does not value work against an asset that points to another customer', () => {
    const job = scheduled('PLAN-2026-0167');
    const result = evaluate(job, { ...emptyFacts(), minutes: 90 }, catalog, 'ambiguous');
    expect(
      result.some(
        (a) => a.status === 'blocked' && a.reasons.join().includes('two different customers'),
      ),
    ).toBe(true);
    expect(result.every((a) => a.amountCents === null)).toBe(true);
  });
  it('quotes requested parts without billing them or issuing a warranty claim', () => {
    const facts = {
      ...emptyFacts(),
      parts: [{ ref: 'regul-kal-100', quantity: 2, state: 'needed' as const }],
    };
    const draft = evaluate(paris, { ...facts, intent: 'quote' }, catalog, 'quote');
    expect(draft.find((a) => a.kind === 'quote')).toMatchObject({
      status: 'draft',
      basis: 'HT',
      amountCents: 54244,
    });
    expect(draft.some((a) => a.kind.startsWith('warranty') || a.kind === 'invoice')).toBe(false);
    const report = evaluate(paris, { ...facts, intent: 'report', minutes: 61 }, catalog, 'report');
    expect(report.find((a) => a.kind === 'invoice')?.amountCents).toBe(21700);
    const unknown = evaluate(
      paris,
      { ...facts, intent: 'quote', parts: [{ ...facts.parts[0], ref: '?' }] },
      catalog,
      'unknown',
    );
    expect(unknown.find((a) => a.kind === 'quote')).toMatchObject({
      status: 'blocked',
      amountCents: null,
    });
    expect(
      unknown.flatMap((a) => a.evidence.flatMap((item) => item.sources)).some((s) => s.id === '?'),
    ).toBe(false);
  });
  it('only quotes uncovered parts and respects a lowered approval threshold', () => {
    const facts = {
      ...emptyFacts(),
      intent: 'quote' as const,
      parts: [{ ref: 'REGUL-KAL-100', quantity: 2, state: 'needed' as const }],
    };
    const premium = scheduled('PLAN-2026-0030');
    expect(premium.contract?.tier).toBe('Premium');
    expect(
      evaluate(premium, facts, catalog, 'included').find((a) => a.kind === 'quote'),
    ).toMatchObject({ status: 'blocked', amountCents: null });
    const lowered = evaluate(paris, facts, catalog, 'lowered', {
      ...initialPolicy,
      quoteCents: 50000,
    });
    expect(lowered.find((a) => a.kind === 'quote')?.reasons.join()).toContain(
      'management approval',
    );
    expect(
      evaluate(paris, facts, catalog, 'default')
        .find((a) => a.kind === 'quote')
        ?.reasons.join(),
    ).not.toContain('management approval');
  });
  it('limits ETA to the schedule and blocks it when delivery is unconfirmed', () => {
    const result = evaluate(
      { ...lyon, priorReturns: [] },
      { ...emptyFacts(), intent: 'eta' },
      catalog,
      'eta',
    );
    const eta = result.find((a) => a.kind === 'eta');
    expect(eta?.status).toBe('blocked');
    expect(eta?.reasons.join()).toContain(lyon.slot);
  });
});
