import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { catalogSchema, jobSchema, manifestSchema } from '@/contracts/snapshot';
import { emptyFacts, type CaseFile } from '@/contracts/events';
import { initialPolicy } from '@/contracts/policy';
import { evaluate } from '@/rules';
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
    expect(searchJobs(jobs, 'Yasmine Paris 01/12')).toContain(yasmine);
    expect(searchJobs(jobs, '-0157')).toEqual([yasmine]);
    expect(searchJobs(jobs, 'AbsentDuPlanning')).toHaveLength(0);
  });
  it('keeps pre-departure evidence and a usable manual path without media or storage servers', () => {
    const html = render();
    for (const label of [
      'Observation · cet appareil',
      'Bon du 23 novembre',
      'Carte déjà remplacée ?',
      'Charge à relever sur la plaque',
      'Confort échu le 28/02/2025',
      'Voir les bons',
      'Saisir mon bon',
      '190 interventions au planning',
    ])
      expect(html).toContain(label);
    for (const privateLabel of [
      dylan.id,
      dylan.clientRef,
      dylan.expectedPart!,
      'Dicter mon bon',
      'SOS Ancien',
      'Associer',
      'Enregistré ici',
      'Brouillon de facturation',
    ])
      expect(html).not.toContain(privateLabel);
  });
  it('never exposes a voice-only dead end and gates pairing by actual storage', () => {
    const capabilities = { ...initial.capabilities, transcribe: true, pair: true };
    const html = render({ capabilities });
    expect(html).toContain('Dicter mon bon');
    expect(html).toContain('Essayer sans micro');
    expect(html).not.toContain('Avec caméra');
    expect(html).not.toContain('Associer');
    expect(render({ capabilities, storage: 'postgres' })).toContain('Associer');
  });
  it('shows unknown and failed states without an active mutation or success mark', () => {
    expect(render({ ready: false })).toContain('Ouverture du planning…');
    expect(render({ ready: false })).not.toContain('Saisir mon bon');
    expect(render({ ready: false, notice: 'Ouverture impossible.' })).toContain(
      'Recharger le planning',
    );
    expect(render({ manifest: { ...manifest, profile: 'full' } })).toContain('SOS Ancien');
  });
  it('separates declared work from an unrelated leak test proposal and links to human review', () => {
    const facts = { ...emptyFacts(), minutes: 61, completed: true };
    const record = {
      id: 'test',
      jobId: yasmine.id,
      facts,
      note: 'Dépannage terminé, 61 min.',
      createdAt: manifest.scheduleAsOf,
      actions: evaluate(yasmine, facts, catalog, 'test'),
    };
    const html = render({ job: yasmine, cases: [record] });
    expect(html).toContain('Enregistré ici');
    expect(html).toContain('217 € HT');
    expect(html).toContain('145 € HT');
    expect(html).not.toContain('Contrôle effectué');
    expect(html).toContain('Voir dans Opérations');
    expect(render({ cases: [record] })).not.toContain(record.note);
  });
});
