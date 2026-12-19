import { catalogSchema, metricSchema } from '@/contracts/snapshot';
import { Bridge } from '@/features/direction/bridge';
import { Workload } from '@/features/direction/workload';
import { inspectLink } from '@/features/direction/crosswalk';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { blankState, localReview, projectActions } from '@/client/observation';
import { emptyFacts, type Candidate } from '@/contracts/events';
import type { Usage } from '@/contracts/http';
import { jobSchema, manifestSchema, type Group, type Metric } from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import { Branches } from '@/features/direction/branches';
import { Cash } from '@/features/direction/cash';
import { latestDecision } from '@/features/direction/decision';
import {
  contribution,
  fixedFee,
  initialScenario,
  processingCost,
  workingCapital,
} from '@/features/direction/economics';
import { Offer } from '@/features/direction/offer';
import { euros } from '@/rules/common';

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
  it('deduplicates processing and does not report a zero cost for an incomplete record', () => {
    const row: Usage = {
      id: 'request',
      provider: '',
      model: '',
      inputTokens: null,
      outputTokens: null,
      seconds: null,
      costUsd: 0.13,
      origin: 'server',
    };
    expect(processingCost([]).usd).toBeNull();
    expect(processingCost([row, row]).usd).toBe(0.13);
    expect(processingCost([row, { ...row, id: 'unknown', costUsd: null }]).usd).toBeNull();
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
  it('shows the launch schedule and price without claiming any customer match', () => {
    const launch = { ...work, groups: [], candidates: [] };
    const schedule = renderToStaticMarkup(<Branches work={launch} />);
    expect(schedule).toContain('190');
    expect(schedule).toContain('Gennevilliers');
    expect(schedule).toContain('Vénissieux');
    expect(schedule).not.toContain('Match confirmed');
    const terms = renderToStaticMarkup(<Offer work={launch} />);
    expect(terms).toContain(euros(5_630_000));
    expect(terms).toContain(euros(9_630_000));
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
    const bridge = renderToStaticMarkup(<Bridge metrics={metrics} parts={parts} />);
    expect(bridge).toContain(euros(31_294_962));
    expect(bridge).toContain('Kit contents and method');
    expect(bridge).not.toContain('NaN');
  },
);
