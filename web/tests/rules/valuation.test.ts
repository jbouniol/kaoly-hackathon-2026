import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  billingSchema,
  catalogSchema,
  manifestSchema,
  metricSchema,
  type BillingVisit,
} from '../../src/contracts/snapshot';
import { RULES_VERSION } from '../../src/rules/common';
import { planKit } from '../../src/rules/kit';
import { valueVisits } from '../../src/rules/valuation';

function snapshot(name: string): unknown {
  return JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf8'));
}
const manifest = manifestSchema.parse(snapshot('manifest'));
const catalog = catalogSchema.parse(snapshot('catalog'));
const parts = Object.values(catalog.parts);
const cutoff = manifest.financeCutoff;

describe('target kit scenarios', () => {
  it('uses only recorded lines on references not already in the 2019 kit', () => {
    const kit = planKit(parts, 1_000_000);
    expect(kit).toMatchObject({ totalUses: 9128, baselineUses: 3088, vanCount: 62 });
    expect(kit.items.length).toBeGreaterThan(0);
    let cost = 0;
    let uses = 0;
    for (const item of kit.items) {
      const part = catalog.parts[item.ref];
      const aboard = Object.values(part.vans);
      expect(aboard.some((s) => s.target > 0)).toBe(false);
      expect(item.quantity).toBe(kit.vanCount - aboard.filter((s) => s.qty > 0).length);
      cost += item.quantity * part.buyCents;
      uses += part.uses;
    }
    expect(cost).toBeLessThanOrEqual(kit.budgetCents);
    expect(kit.costCents).toBe(cost);
    expect(kit.addedUses).toBe(uses);
    expect(planKit([...parts].reverse(), kit.budgetCents)).toEqual(kit);
  });
  it('never splits a lot beyond budget or hides an invalid budget', () => {
    expect(planKit(parts, 0)).toMatchObject({ costCents: 0, items: [] });
    expect(planKit(parts, 1)).toMatchObject({ costCents: 0, items: [] });
    expect(() => planKit(parts, -1)).toThrow(RangeError);
  });
});

describe('non-direct visit estimates', () => {
  const visit: BillingVisit = {
    id: 'LY26-5539',
    branch: 'Vénissieux',
    date: '2026-11-20',
    type: 'depannage',
    status: 'terminee',
    minutes: 85,
    clientRef: '411LY2090',
    assetId: 'EQ-279388',
    contractId: 'CT-LY-1398',
    contract: {
      id: 'CT-LY-1398',
      start: '2023-03-01',
      end: '2025-02-28',
      annualCents: 205000,
      clientRef: '411LY2090',
      tier: 'Confort',
      status: 'échu non renouvelé',
    },
    parts: [],
    reportDate: '2026-11-29',
    match: 'unmatched',
    sources: [{ id: 'LY26-5539', table: 'interventions/interventions_lyon.csv', row: 12800 }],
  };
  it('moves the scenario out of the open range at day 42', () => {
    const open = valueVisits([visit], catalog, '2026-12-31');
    const closed = valueVisits([visit], catalog, '2027-01-01');
    expect(open.aggregateRanges.open).toEqual({ count: 1, lowerCents: 0, upperCents: 19800 });
    expect(open.metrics.every((m) => m.unit === 'cents excl. VAT')).toBe(true);
    expect(open.aggregateRanges.closed.count).toBe(0);
    expect(closed.aggregateRanges.open.count).toBe(0);
    expect(closed.aggregateRanges.closed).toEqual(open.aggregateRanges.open);
  });
  it('keeps inferred matches available for price comparisons only', () => {
    for (const match of ['ambiguous', 'proposed'] as const) {
      const result = valueVisits([{ ...visit, match }], catalog, cutoff);
      expect(result.exclusions[match]).toBe(1);
      expect(result.valuedCases[0].amountCents).toBe(19800);
      expect(result.aggregateRanges.open.upperCents).toBe(0);
    }
  });
  it('excludes duplicated keys, unknown machines, future reports and direct matches', () => {
    const duplicate = valueVisits([visit, { ...visit, minutes: 120 }], catalog, cutoff);
    expect(duplicate.exclusions.duplicate).toBe(2);
    expect(duplicate.valuedCases).toHaveLength(0);
    for (const changes of [
      { assetId: null },
      { reportDate: null },
      { reportDate: '2026-12-01' },
      { reportDate: '2026-11-19' },
      { match: 'linked' as const },
    ]) {
      expect(valueVisits([{ ...visit, ...changes }], catalog, cutoff).valuedCases).toHaveLength(0);
    }
  });
  it.runIf(manifest.profile === 'full')(
    'reconciles every source row once and separates both Lyon records',
    () => {
      expect(manifest.rulesVersion).toBe(RULES_VERSION);
      const raw = billingSchema.array().parse(snapshot('billing'));
      const { valuedCases, exclusions, aggregateRanges, metrics } = valueVisits(
        raw,
        catalog,
        cutoff,
      );
      expect(
        Object.values(exclusions).reduce((a, b) => a + b, 0) +
          aggregateRanges.open.count +
          aggregateRanges.closed.count,
      ).toBe(raw.length);
      expect(valuedCases.find((v) => v.id === 'LY26-5539')?.amountCents).toBe(19800);
      expect(valuedCases.find((v) => v.id === 'LY26-5540')?.amountCents).toBe(35722);
      for (const metric of metrics) {
        metricSchema.parse(metric);
        expect(metric.evidenceKind).toBe('scenario');
        expect(metric.unit).toBe('cents excl. VAT');
        expect(metric.denominator).toBe(raw.length);
        const group = metric.key === 'billing_open' ? 'open' : 'closed';
        const subtotal = valuedCases.filter((v) => v.window === group && v.match === 'unmatched');
        expect(metric.numerator).toBe(subtotal.length);
        expect(metric.value).toBe(subtotal.reduce((sum, v) => sum + v.amountCents, 0));
      }
    },
  );
});
