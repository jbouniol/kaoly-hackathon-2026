import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { catalogSchema, jobSchema, manifestSchema } from '@/contracts/snapshot';
import { emptyFacts, type CaseFile } from '@/contracts/events';
import { initialPolicy } from '@/contracts/policy';
import { evaluate } from '@/rules';
import { localDuration } from '@/features/field/duration';
import { searchJobs } from '@/features/field/labels';
import { WorkOrder } from '@/features/field/work-order';
import { Shell } from '@/ui/shell';

function read(name: string) {
  return JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf8'));
}
const jobs = jobSchema.array().parse(read('jobs'));
const catalog = catalogSchema.parse(read('catalog'));
const manifest = manifestSchema.parse(read('manifest'));
const dylan = jobs.find((job) => job.id === 'PLAN-2026-0001')!;
const yasmine = jobs.find((job) => job.id === 'PLAN-2026-0157')!;
const initial = {
  job: dylan,
  jobs,
  parts: Object.values(catalog.parts),
  manifest: { ...manifest, profile: 'launch' },
  ready: true,
  notice: null as string | null,
  storage: 'browser',
  policy: initialPolicy,
  capabilities: { pair: false, voice: false, transcribe: false, extract: false },
  events: [],
  actions: [],
  cases: [] as CaseFile[],
};
let desk = initial;
vi.mock('@/client/session', () => ({ useWorkbench: () => desk }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
function render(changes: Partial<typeof initial> = {}) {
  desk = { ...initial, ...changes };
  return renderToStaticMarkup(
    <Shell>
      <WorkOrder />
    </Shell>,
  ).replaceAll(/[\u00a0\u202f]/g, ' ');
}

describe('Field work order', () => {
  it('searches the real schedule by people, day and accentless site names', () => {
    expect(searchJobs(jobs, '')).toHaveLength(190);
    expect(searchJobs(jobs, 'Dylan Venissieux lycee Kalda')).toEqual([dylan]);
    expect(searchJobs(jobs, 'ice maker')).toContain(dylan);
    expect(searchJobs(jobs, 'Yasmine Paris 01/12')).toContain(yasmine);
    expect(searchJobs(jobs, '-0157')).toEqual([yasmine]);
    expect(searchJobs(jobs, 'NotOnSchedule')).toHaveLength(0);
  });
  it('keeps pre-departure evidence and a usable manual path without media or storage servers', () => {
    const html = render();
    for (const label of [
      'Observation · this device',
      'Work order · 23 November',
      'Board already replaced?',
      'Charge to read from nameplate',
      'Comfort expired on 28/02/2025',
      'Ice maker Kalda',
      'View work orders',
      'Type work order',
      '190 scheduled jobs',
    ])
      expect(html).toContain(label);
    for (const privateLabel of [
      dylan.id,
      dylan.clientRef,
      dylan.expectedPart!,
      'Dictate work order',
      'Senior SOS',
      'Pair',
      'Saved on this device',
      'Draft invoice',
    ])
      expect(html).not.toContain(privateLabel);
  });
  it('never exposes a voice-only dead end and gates pairing by actual storage', () => {
    const capabilities = { ...initial.capabilities, transcribe: true, pair: true };
    const html = render({ capabilities });
    expect(html).toContain('Dictate work order');
    expect(html).toContain('Type work order');
    expect(html).not.toContain('With camera');
    expect(html).not.toContain('Pair');
    expect(render({ capabilities, storage: 'postgres' })).toContain('Pair');
  });
  it('shows unknown and failed states without an active mutation or success mark', () => {
    expect(render({ ready: false })).toContain('Opening schedule…');
    expect(render({ ready: false })).not.toContain('Type work order');
    expect(render({ ready: false, notice: 'Unable to open.' })).toContain('Reload schedule');
    expect(render({ manifest: { ...manifest, profile: 'full' } })).toContain('Senior SOS');
  });
  it('separates declared work from an unrelated leak test proposal and links to human review', () => {
    const facts = { ...emptyFacts(), minutes: 61, completed: true };
    const record = {
      id: 'test',
      jobId: yasmine.id,
      facts,
      note: 'Repair completed, 61 min.',
      createdAt: manifest.scheduleAsOf,
      actions: evaluate(yasmine, facts, catalog, 'test'),
    };
    const html = render({ job: yasmine, cases: [record] });
    expect(html).toContain('Saved on this device');
    expect(html).toContain('€217 excl. VAT');
    expect(html).toContain('€145 excl. VAT');
    expect(html).not.toContain('Leak test done');
    expect(html).toContain('Sent to the Operations queue');
    expect(html).toContain('View in Operations queue');
    expect(html).toContain('/operations?case=test');
    expect(html).toContain('Summarize &amp; email');
    expect(render({ cases: [record] })).not.toContain(record.note);
  });
  it('parses minimal French work durations without affecting unsafe clauses', () => {
    expect(localDuration('Durée : 1h30')?.minutes).toBe(90);
    expect(localDuration('Durée : une heure')?.minutes).toBe(60);
    expect(localDuration('Durée : une demi-heure')?.minutes).toBe(30);
    expect(localDuration('45 min sur place')?.minutes).toBe(45);
    expect(localDuration('15h30 sur place')).toBeNull();
  });
});
