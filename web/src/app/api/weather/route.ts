import { z } from 'zod';
import { jobIdSchema } from '@/contracts/snapshot';
import { ApiError, getJob, query, route } from '@/server/session';

// Approximate town centres only. No job, client or technician identifiers leave the server.
const centres = { Gennevilliers: [48.93, 2.3], Vénissieux: [45.7, 4.89] } as const;
const weather = z.object({
  current: z.object({ time: z.number().int().positive(), temperature_2m: z.number() }),
  current_units: z.object({ time: z.literal('unixtime'), temperature_2m: z.literal('°C') }),
});

export const GET = route(
  'weather',
  async ({ request }) => {
    const { id } = query(request, z.strictObject({ id: jobIdSchema }));
    const { branch } = getJob(id);
    const [latitude, longitude] = centres[branch];
    const endpoint = new URL('https://api.open-meteo.com/v1/forecast');
    endpoint.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: 'temperature_2m',
      timeformat: 'unixtime',
    }).toString();
    const response = await fetch(endpoint, {
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    }).catch(() => null);
    const result = weather.safeParse(response?.ok ? await response.json().catch(() => null) : null);
    if (
      !result.success ||
      Math.abs(Date.now() - result.data.current.time * 1000) > 60 * 60 * 1000
    ) {
      throw new ApiError(503, 'weather_unavailable', 'Current weather is unavailable.', true);
    }
    const { time, temperature_2m: temperatureC } = result.data.current;
    return {
      branch,
      temperatureC,
      at: new Date(time * 1000).toISOString(),
      source: 'Open-Meteo',
      url: 'https://open-meteo.com/',
    };
  },
  { readState: false },
);
