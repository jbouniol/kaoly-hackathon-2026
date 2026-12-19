import { z } from 'zod';
import { jobIdSchema } from '@/contracts/snapshot';
import { getJob, query, route } from '@/server/session';
import { loadHistory, manifest } from '@/server/snapshot';

export const GET = route(
  'sos',
  async ({ request }) => {
    const { id } = query(request, z.strictObject({ id: jobIdSchema }));
    const job = getJob(id);
    if (!job.asset.type) return [];
    const history = await loadHistory();
    const matches = history.filter(
      (item) =>
        item.type === job.asset.type &&
        item.date <= manifest.financeCutoff &&
        item.id !== job.parentVisitId &&
        item.sources.length &&
        item.resolution.trim(),
    );
    // Prefer the same symptom, then the expected part and the equipment brand.
    return matches
      .map((item) => ({
        item,
        score:
          (item.symptom && item.symptom === job.parentVisit?.symptom ? 4 : 0) +
          (job.expectedPart && item.partRefs.includes(job.expectedPart) ? 2 : 0) +
          (item.brand && item.brand === job.asset.brand ? 1 : 0),
      }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.item.date.localeCompare(a.item.date) ||
          a.item.id.localeCompare(b.item.id),
      )
      .slice(0, 3)
      .map((match) => match.item);
  },
  { readState: false },
);
