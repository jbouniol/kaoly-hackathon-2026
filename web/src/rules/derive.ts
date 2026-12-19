import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import {
  billingSchema,
  catalogSchema,
  crosswalkSchema,
  manifestSchema,
  metricSchema,
  sourceSchema,
} from '../contracts/snapshot';
import { CAPEX_LIMIT, RULES_VERSION } from './common';
import { planKit } from './kit';
import { valueVisits } from './valuation';

function read(name: string): unknown {
  return JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf8'));
}

const manifest = manifestSchema.parse(read('manifest'));
const { snapshotId, rulesVersion, financeCutoff, profile } = manifest;
if (rulesVersion !== RULES_VERSION)
  throw new Error(`Unexpected snapshot rules version: ${rulesVersion}`);
const catalog = catalogSchema.parse(read('catalog'));
const kit = planKit(Object.values(catalog.parts), CAPEX_LIMIT);

function deriveBilling() {
  if (profile === 'launch')
    return {
      valuedCases: [],
      aggregateRanges: null,
      exclusions: null,
      metrics: [],
      priceChecks: [],
    };
  const visits = billingSchema.array().parse(read('billing'));
  const values = valueVisits(visits, catalog, financeCutoff);
  const amounts = new Map(values.valuedCases.map((v) => [v.id, v.amountCents]));
  const links = crosswalkSchema.parse(read('crosswalk'));
  const matches = z
    .array(
      z.object({
        invoiceId: z.string(),
        visitId: z.string().nullable(),
        amountCents: z.number().int().nullable(),
        basis: z.literal('HT'),
        ambiguous: z.boolean(),
        sources: sourceSchema.array(),
      }),
    )
    .parse(links.matches);
  // Calendar matches stay inferred even if the cent amounts agree exactly.
  const priceChecks = matches.flatMap((match) => {
    const { visitId, invoiceId, amountCents, ambiguous, sources } = match;
    if (!visitId) return [];
    const tariffCents = amounts.get(visitId) ?? null;
    const differenceCents =
      amountCents === null || tariffCents === null ? null : amountCents - tariffCents;
    return [
      {
        invoiceId,
        visitId,
        ambiguous,
        amountCents,
        tariffCents,
        differenceCents,
        basis: 'HT',
        sources,
      },
    ];
  });
  return { ...values, priceChecks };
}

const index = { snapshotId, rulesVersion, kit, ...deriveBilling() };
metricSchema.array().parse(index.metrics);
if (process.argv.includes('--dry-run')) {
  console.log(
    JSON.stringify({
      snapshotId,
      rulesVersion,
      aggregateRanges: index.aggregateRanges,
      exclusions: index.exclusions,
      priceChecks: index.priceChecks.length,
      kitCostCents: kit.costCents,
    }),
  );
} else {
  mkdirSync('derived', { recursive: true });
  writeFileSync('derived/v1.json', `${JSON.stringify(index)}\n`);
  const summary = { snapshotId, rulesVersion, metrics: index.metrics };
  writeFileSync('derived/summary.json', `${JSON.stringify(summary)}\n`);
}
