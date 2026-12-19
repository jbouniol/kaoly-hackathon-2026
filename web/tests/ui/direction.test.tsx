import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { blankState, localReview, projectActions } from '@/client/observation';
import { emptyFacts, type Candidate } from '@/contracts/events';
import type { Usage } from '@/contracts/http';
import {
  catalogSchema,
  jobSchema,
  manifestSchema,
  metricSchema,
  type Group,
  type Metric,
} from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import DirectionPage from '@/app/direction/page';
import { Branches } from '@/features/direction/branches';
import { Bridge } from '@/features/direction/bridge';
import { Cash } from '@/features/direction/cash';
import { inspectLink } from '@/features/direction/crosswalk';
import { Decision, latestDecision } from '@/features/direction/decision';
import {
  contribution,
  fixedFee,
  initialScenario,
  offer,
  paybackMonths,
  processingCost,
  roiMultiple,
  workingCapital,
} from '@/features/direction/economics';
import { minusWholeEuros, wholeEuros } from '@/features/direction/evidence';
import { Offer } from '@/features/direction/offer';
import { Workload } from '@/features/direction/workload';
import { euros } from '@/rules/common';
import { EUR_PER_USD } from '@/rules/pricing';

let mockWorkbench: Workbench | null = null;
vi.mock('@/client/session', () => ({
  useWorkbench: () => {
    if (!mockWorkbench) throw new Error('mockWorkbench not initialized');
    return mockWorkbench;
  },
}));

function metric(key: string, value: number): Metric {
  return {
    key,
    value,
    from: '2026-01-01',
    to: '2026-11-30',
    unit: 'cents incl. VAT',
    denominator: null,
    numerator: null,
    formula: '',
    sources: [],
    evidenceKind: 'observed',
  };
}

describe('Executive scenarios', () => {
  const open = metric('cash_open', 318_779_852);
  const daily = metric('cash_daily', 4_539_453);
  it('uses one cutoff, limits the amount to the outstanding balance and never estimates from missing flow', () => {
    expect(workingCapital(open, daily, 10)).toMatchObject({
      days: 10,
      release: 45_394_530,
      remaining: 273_385_322,
    });
    expect(workingCapital(open, daily, 10)?.duration).toBeCloseTo(70.22, 2);
    expect(workingCapital(open, daily, 90)?.remaining).toBeGreaterThanOrEqual(0);
    expect(workingCapital(open, { ...daily, value: 0 }, 10)).toBeNull();
    expect(workingCapital(open, { ...daily, to: '2026-12-01' }, 10)).toBeNull();
    const html = renderToStaticMarkup(
      <Cash
        metrics={
          new Map([
            [open.key, open],
            [daily.key, daily],
          ])
        }
      />,
    );
    expect(html).toContain('Simulation');
    expect(html).toContain(euros(45_394_530));
    expect(html).toContain('€3.47M');
    expect(html).toContain('DSO release curve');
    expect(html).not.toContain('<input type="range"');
    expect(html).not.toContain('Of which overdue');
  });

  it('keeps the value-weighted annual margin separate from faster collection, fees and actual kit cost', () => {
    expect(contribution(30_626_000, 781_650_731, initialScenario, 0)).toEqual({
      renewals: 13_475_440,
      quotes: 23_449_522,
      gross: 36_924_962,
      variable: 0,
      net: 31_294_962,
      gap: 68_705_038,
    });
    const capped = contribution(
      0,
      0,
      { ...initialScenario, eligibleCents: 100_000_000, kitBudgetCents: 50_000 },
      45_000,
    );
    expect(capped.variable).toBe(4_000_000);
    expect(capped.net).toBe(-fixedFee - 4_000_000 - 45_000);
  });

  it('computes honest ROI multiple and payback months', () => {
    expect(roiMultiple(31_294_962, fixedFee)).toBeCloseTo(5.56, 2);
    expect(roiMultiple(100, 0)).toBeNull();
    expect(paybackMonths(0, offer.setup, offer.monthly)).toBe(12);
    expect(paybackMonths(-offer.setup, offer.setup, offer.monthly)).toBeNull();
    expect(paybackMonths(31_294_962, offer.setup, offer.monthly)).toBeLessThan(1);
    expect(paybackMonths(1, offer.setup, offer.monthly)).toBe(12);
  });

  it('deduplicates processing, fills missing costs from pricing rates, and aggregates telemetry', () => {
    const empty = processingCost([]);
    expect(empty.usd).toBe(0);
    expect(empty.eur).toBe(0);
    expect(empty.avgSavedPct).toBeNull();
    expect(empty.avgLatencyMs).toBeNull();

    const priced: Usage = {
      id: 'request-1',
      provider: 'google',
      model: 'gemini-helium',
      inputTokens: 1000,
      outputTokens: 200,
      seconds: null,
      costUsd: 0.13,
      origin: 'server',
      savedPct: 40,
      latencyMs: 300,
    };
    const inferred: Usage = {
      id: 'request-2',
      provider: 'google',
      model: 'gemini-helium',
      inputTokens: 1_000_000,
      outputTokens: 0,
      seconds: null,
      costUsd: null,
      origin: 'server',
      savedPct: 60,
      latencyMs: 500,
    };
    const unknown: Usage = {
      id: 'request-3',
      provider: 'custom',
      model: 'unlisted-model',
      inputTokens: null,
      outputTokens: null,
      seconds: null,
      costUsd: null,
      origin: 'client',
    };

    const summary = processingCost([priced, priced, inferred, unknown]);
    expect(summary.rows).toHaveLength(3);
    expect(summary.usd).toBe(1.63);
    expect(summary.eur).toBe(Number((1.63 * EUR_PER_USD).toFixed(6)));
    expect(summary.totalInputTokens).toBe(1_001_000);
    expect(summary.totalOutputTokens).toBe(200);
    expect(summary.avgSavedPct).toBe(50);
    expect(summary.avgLatencyMs).toBe(400);
    expect(summary.rows[1].costUsd).toBe(1.5);
  });
});

const jobs = jobSchema.array().parse(JSON.parse(readFileSync('generated/v1/jobs.json', 'utf8')));
const manifest = manifestSchema.parse(
  JSON.parse(readFileSync('generated/v1/manifest.json', 'utf8')),
);
const group: Group = {
  siret: '69224116726616',
  members: [
    { branch: 'Gennevilliers', id: 'CLI-30095', name: 'Poké Rivage LYON 2e' },
    { branch: 'Vénissieux', id: '411LY0170', name: 'Poké Rivage Lyon-2e' },
  ],
};
const candidate: Candidate = {
  id: `crosswalk:${group.siret}`,
  category: 'crosswalk',
  entityRef: group.siret,
  queue: 'contracts',
  title: 'Compare customer records',
  detail: '',
  amountCents: null,
  basis: null,
  dueDate: null,
  blockers: [],
  sources: [
    { table: 'crm/clients_idf_sellsy.csv', id: group.members[0].id, row: 4127 },
    { table: 'crm/clients_lyon_ebp.csv', id: group.members[1].id, row: 37 },
  ],
};
const work: Workbench = {
  ...blankState(),
  jobs,
  job: jobs[0],
  manifest,
  parts: [],
  metrics: [],
  candidates: [candidate],
  groups: [group],
  ready: true,
  storage: 'browser',
  notice: null,
  capabilities: {
    voice: false,
    transcribe: false,
    extract: false,
    pair: false,
    liveInternal: false,
  },
  selectJob: vi.fn(),
  extract: vi.fn(),
  confirm: vi.fn(),
  review: vi.fn(),
  setPolicy: vi.fn(),
  pair: vi.fn(),
  sos: vi.fn(),
  exportAudit: vi.fn(),
};

describe('Management follows the actual decision', () => {
  it('shows the launch schedule, price, CODIR callout, and P&L trajectory without claiming any match', () => {
    const launch = { ...work, groups: [], candidates: [] };
    const schedule = renderToStaticMarkup(<Branches work={launch} />);
    expect(schedule).toContain('190');
    expect(schedule).toContain('Gennevilliers');
    expect(schedule).toContain('Vénissieux');
    expect(schedule).toContain('Live schedule mix');
    expect(schedule).not.toContain('Match confirmed');
    const terms = renderToStaticMarkup(<Offer work={launch} />);
    expect(terms).toContain(euros(5_630_000));
    expect(terms).toContain(euros(9_630_000));
    expect(terms).toContain('19 Nov 2026 CODIR');
    expect(terms).toContain('€12.21M');
    expect(terms).toContain('€14.15M');
    expect(terms).toContain('−€660k');
  });

  it('uses SearchPicker instead of native select and surfaces AI activity and visible contract price', () => {
    const decisionHtml = renderToStaticMarkup(<Decision work={work} />);
    expect(decisionHtml).not.toContain('<select');
    expect(decisionHtml).toContain('AI activity &amp; efficiency');
    expect(decisionHtml).toContain('Inspect AI log');

    const crosswalkHtml = renderToStaticMarkup(<Branches work={work} />);
    expect(crosswalkHtml).not.toContain('<select');
    expect(crosswalkHtml).toContain(group.siret);

    mockWorkbench = work;
    const pageHtml = renderToStaticMarkup(<DirectionPage />);
    expect(pageHtml).toContain('Service agreement · €9.5k + €3.9k/mo');
    expect(pageHtml).toContain('Print court brief');
    expect(pageHtml).toContain('role="tablist"');
    expect(pageHtml).toContain('Me Claire Dorval');
  });

  it('draws a solid connection only after the matching approval is logged', () => {
    const state = blankState();
    const pending = { ...work, actions: projectActions(state, work.candidates) };
    expect(renderToStaticMarkup(<Branches work={pending} />)).toContain('Match to review');
    const approved = localReview(state, work.candidates, {
      actionId: candidate.id,
      expectedVersion: 1,
      policyVersion: 1,
      decision: 'approve',
      reason: 'Records verified',
    });
    const reviewed = { ...work, ...approved, actions: projectActions(approved, work.candidates) };
    expect(renderToStaticMarkup(<Branches work={reviewed} />)).toContain('data-state="confirmed"');
    const approval = { ...approved.events[0], at: '2026-12-01T10:00:00Z' };
    const hold = { ...approval, at: '2026-12-01T09:00:00Z', decision: 'hold' as const };
    for (const events of [
      [hold, approval],
      [approval, hold],
    ])
      expect(inspectLink(group, { ...reviewed, events }).confirmed).toBe(true);
    expect(renderToStaticMarkup(<Branches work={{ ...reviewed, events: [] }} />)).not.toContain(
      'Match confirmed',
    );
  });

  it('isolates events of other interventions even when newer and returned first', () => {
    const at = '2026-12-01T12:00:00Z';
    const item = {
      id: 'first',
      note: 'Review the installation',
      createdAt: at,
      facts: emptyFacts(),
      actions: [],
      jobId: work.job.id,
    };
    const event = {
      caseId: item.id,
      id: 'decision',
      label: 'To check',
      reason: 'Check',
      at,
      sources: [],
      role: 'Operations',
    };
    const other = { ...event, caseId: 'other', at: '2026-12-02T12:00:00Z' };
    expect(latestDecision({ job: work.job, cases: [item], events: [other, event] })).toEqual({
      event,
      record: item,
    });
    const jobEvent = { ...other, caseId: work.job.id };
    expect(latestDecision({ job: work.job, cases: [item], events: [jobEvent, event] })).toEqual({
      event: jobEvent,
      record: undefined,
    });
  });
});

it.runIf(manifest.profile === 'full')(
  'renders the measured call volume and constrained scenario from the actual snapshot',
  () => {
    const rows = metricSchema
      .array()
      .parse(JSON.parse(readFileSync('generated/v1/metrics.json', 'utf8')));
    const parts = Object.values(
      catalogSchema.parse(JSON.parse(readFileSync('generated/v1/catalog.json', 'utf8'))).parts,
    );
    const metrics = new Map(rows.map((row) => [row.key, row]));
    const workload = renderToStaticMarkup(<Workload metrics={metrics} jobs={jobs} />);
    expect(workload.match(/<aside/g)).toHaveLength(1);
    expect(workload).toMatch(/<aside[^>]*>.*Current branch weather.*<\/aside>/);
    expect(workload).toContain('31.25%');
    expect(workload).toContain('20 / 64');
    expect(workload).toContain('161 additional cases');
    expect(workload).toContain('role="img"');
    const bridge = renderToStaticMarkup(<Bridge metrics={metrics} parts={parts} />);
    expect(bridge).toContain(wholeEuros(31_294_962));
    expect(bridge).toContain(minusWholeEuros(fixedFee));
    expect(bridge).toContain('Link variable fee to simulated renewals');
    expect(bridge).toContain('Kit contents and method');
    expect(bridge).toContain('Year-one contribution waterfall');
    expect(bridge).not.toContain('− €');
    expect(bridge).not.toContain('NaN');
  },
);
