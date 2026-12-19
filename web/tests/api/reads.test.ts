import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as jobs } from '@/app/api/jobs/route';
import { GET as sos } from '@/app/api/sos/route';
import { GET as weather } from '@/app/api/weather/route';
import { GET as rollup } from '@/app/api/rollup/route';
import { GET as audit } from '@/app/api/audit/route';
import { historySchema, jobSchema } from '@/contracts/snapshot';
import { manifest } from '@/server/snapshot';

vi.mock('server-only', () => ({}));
const query = (params = '') => new Request(`https://simply.example/?${params}`);
const id = 'id=PLAN-2026-0001';

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', undefined);
  vi.stubEnv('SUPABASE_SECRET_KEY', undefined);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Snapshot reads', () => {
  it('paginates all jobs, filters the schedule and rejects ambiguous query keys', async () => {
    let next = 0;
    const seen = new Set<string>();
    do {
      const { data } = await (await jobs(query('cursor=' + next))).json();
      expect(data.total).toBe(190);
      for (const job of data.items) seen.add(job.id);
      next = data.next;
    } while (next !== null);
    expect(seen.size).toBe(190);
    expect((await (await jobs(query('status=en_cours'))).json()).data.total).toBe(16);
    expect((await jobs(query('q=dylan&q=yasmine'))).status).toBe(422);
    expect((await jobs(query('cursor=-1'))).status).toBe(422);
    expect((await jobs(query(id + '&q=dylan'))).status).toBe(422);
  });

  it('returns only sourced, resolved precedents available at the finance cutoff', async () => {
    const job = jobSchema.parse((await (await jobs(query(id))).json()).data);
    const matches = historySchema.array().parse((await (await sos(query(id))).json()).data);
    if (manifest.profile === 'full') expect(matches.length).toBeGreaterThan(0);
    expect(matches.length).toBeLessThanOrEqual(3);
    for (const match of matches) {
      expect(match.type).toBe(job.asset.type);
      expect(match.sources.length).toBeGreaterThan(0);
      expect(match.resolution.trim()).not.toBe('');
      expect(match.date <= manifest.financeCutoff).toBe(true);
    }
  });

  it('never implies an empty remote audit log or zero local decisions', async () => {
    const { data } = await (await rollup(query())).json();
    expect(data.workspace).toBeNull();
    expect(data.historical).not.toContainEqual(
      expect.objectContaining({ evidenceKind: 'scenario' }),
    );
    expect((await audit(query())).status).toBe(503);
  });

  it('requests weather only for a public town centre and rejects stale conditions', async () => {
    const now = Math.floor(Date.now() / 1000);
    const reply = (time: number) =>
      Response.json({
        current: { time, temperature_2m: 0 },
        current_units: { time: 'unixtime', temperature_2m: '°C' },
      });
    const upstream = vi
      .mocked(fetch)
      .mockResolvedValueOnce(reply(now))
      .mockResolvedValueOnce(reply(now - 7200));
    const { data } = await (await weather(query(id))).json();
    expect(data).toMatchObject({
      branch: 'Vénissieux',
      temperatureC: 0,
      source: 'Open-Meteo',
      at: new Date(now * 1000).toISOString(),
    });
    const endpoint = new URL(String(upstream.mock.calls[0][0]));
    expect(endpoint.origin).toBe('https://api.open-meteo.com');
    expect([...endpoint.searchParams.keys()]).toEqual([
      'latitude',
      'longitude',
      'current',
      'timeformat',
    ]);
    const stale = await weather(query(id));
    expect(stale.status).toBe(503);
    expect((await stale.json()).error).toMatchObject({
      code: 'weather_unavailable',
      message: 'Current weather is unavailable.',
    });
    expect((await weather(query(id + '&latitude=9'))).status).toBe(422);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
