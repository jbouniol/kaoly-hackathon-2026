import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { loadWeather, Weather } from '@/features/direction/weather';

const jobs = [
  { id: 'PLAN-2026-0008', branch: 'Gennevilliers' as const },
  { id: 'PLAN-2026-0157', branch: 'Gennevilliers' as const },
  { id: 'PLAN-2026-0001', branch: 'Vénissieux' as const },
];
afterEach(() => {
  vi.restoreAllMocks();
});

it('requests the two sites only on demand, once per site, and keeps the available reading on a partial failure', async () => {
  const reading = {
    branch: 'Gennevilliers',
    temperatureC: 0,
    at: '2026-12-19T09:00:00Z',
    source: 'Open-Meteo',
    url: 'https://open-meteo.com/',
  };
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: reading }))
    .mockResolvedValueOnce(Response.json({ error: { message: 'Indisponible' } }, { status: 503 }));
  const html = renderToStaticMarkup(<Weather jobs={jobs} />);
  expect(html).toContain('Météo actuelle des agences');
  expect(html).not.toContain('°C');
  expect(fetcher).not.toHaveBeenCalled();
  expect(await loadWeather(jobs)).toEqual([
    { branch: 'Gennevilliers', reading },
    { branch: 'Vénissieux', reading: null },
  ]);
  expect(fetcher.mock.calls.map(([path, options]) => [path, options?.method])).toEqual([
    ['/api/weather?id=PLAN-2026-0008', 'GET'],
    ['/api/weather?id=PLAN-2026-0001', 'GET'],
  ]);
});

it('does not reassign a reading to a different agency or query a missing job', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      data: {
        branch: 'Vénissieux',
        temperatureC: 5,
        at: '2026-12-19T09:00:00Z',
        source: 'Open-Meteo',
        url: 'https://open-meteo.com/',
      },
    }),
  );
  expect((await loadWeather(jobs.slice(0, 1))).map((row) => row.reading)).toEqual([null, null]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
