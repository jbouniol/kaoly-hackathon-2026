import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  catalogSchema,
  jobSchema,
  crosswalkSchema,
  historySchema,
  manifestSchema,
  metricSchema,
  billingSchema,
} from '@/contracts/snapshot';
import { candidateSchema, emptyFacts, actionSchema } from '@/contracts/events';
import { evaluate } from '@/rules';

const file = (key: string): unknown => JSON.parse(readFileSync(`generated/v1/${key}.json`, 'utf8'));
const manifest = manifestSchema.parse(file('manifest'));
const jobs = z.array(jobSchema).parse(file('jobs'));
const catalog = catalogSchema.parse(file('catalog'));
const candidates = z.array(candidateSchema).parse(file('queues'));
const groups = crosswalkSchema.parse(file('crosswalk')).groups;
const metrics = z.array(metricSchema).parse(file('metrics'));
const history = z.array(historySchema).parse(file('history'));

describe(`snapshot: ${manifest.profile}`, () => {
  it('keeps the live schedule separate from the closed financial period', () => {
    expect(manifest.financeCutoff).toBe('2026-11-30');
    expect(new Set(jobs.map((j) => j.id)).size).toBe(190);
    expect(jobs.filter((j) => j.status === 'en_attente_piece')).toHaveLength(43);
    expect(jobs.filter((j) => j.status === 'en_cours')).toHaveLength(16);
    expect(
      jobs
        .filter((j) => j.branch === 'Vénissieux' && j.priorReturns.length)
        .map((j) => j.id)
        .sort(),
    ).toEqual(['PLAN-2026-0001', 'PLAN-2026-0038', 'PLAN-2026-0087', 'PLAN-2026-0093']);
    expect(Object.keys(catalog.parts)).toHaveLength(571);
  });
  it('has a traceable next step even without transcription on every job', () => {
    for (const job of jobs) {
      const actions = z
        .array(actionSchema)
        .nonempty()
        .parse(evaluate(job, emptyFacts(), catalog, job.id));
      expect(new Set(actions.map((a) => a.id)).size).toBe(actions.length);
      expect(actions.some((action) => action.queue === 'field')).toBe(true);
      expect(actions.every((action) => action.evidence.some((e) => e.sources.length))).toBe(true);
    }
  });
  it.runIf(manifest.profile === 'full')(
    'includes dated indicators and source-backed queues',
    () => {
      expect(groups).toHaveLength(90);
      expect(new Set(candidates.map((c) => c.id)).size).toBe(candidates.length);
      expect(candidates.some((c) => c.category === 'reminder' && c.amountCents === 26040)).toBe(
        true,
      );
      const byKey = Object.fromEntries(metrics.map((m) => [m.key, m.value]));
      expect(byKey).toMatchObject({
        calls_total: 93113,
        calls_missed: 13795,
        cash_open: 318779852,
        expired_count: 223,
        expired_value: 30626000,
        orphan_total: 1721,
      });
      expect(history.length).toBeGreaterThan(0);
      expect(z.array(billingSchema).parse(file('billing')).length).toBeGreaterThan(0);
    },
  );
});
