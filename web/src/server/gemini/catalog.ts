import 'server-only';
import { profiles } from './capabilities';
import { attempt, client } from './provider';

let nextCheck = 0;

// Called after a successful session response. At most one read per warm instance per window.
export async function discoverProfiles(): Promise<void> {
  if (
    process.env.VERCEL !== '1' ||
    process.env.VERCEL_ENV !== 'production' ||
    !process.env.GEMINI_API_KEY?.trim() ||
    Date.now() < nextCheck
  )
    return;
  nextCheck = Date.now() + 15 * 60_000;
  const catalog = await attempt('catalog', async () => {
    const ai = await client('v1beta');
    const page = await ai.models.list({
      config: { pageSize: 1000, abortSignal: AbortSignal.timeout(3000) },
    });
    const listed = new Set(page.page.map((item) => item.name?.replace(/^models\//, '')));
    const complete = listed.size > 0 && !listed.has(undefined) && !page.hasNextPage();
    return { listed, complete };
  });
  const status = Object.fromEntries(
    Object.values(profiles).map((id) => [
      id,
      catalog?.listed.has(id) ? true : catalog?.complete ? false : null,
    ]),
  );
  console.info('simply.catalog', status);
}
