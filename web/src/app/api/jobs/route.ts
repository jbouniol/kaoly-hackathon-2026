import { z } from 'zod';
import { branchSchema, jobIdSchema, jobSchema } from '@/contracts/snapshot';
import { getJob, query, route } from '@/server/session';
import { jobs } from '@/server/snapshot';

const filters = z.union([
  z.strictObject({ id: jobIdSchema }),
  z.strictObject({
    q: z.string().trim().max(100).default(''),
    branch: branchSchema.optional(),
    status: jobSchema.shape.status.optional(),
    cursor: z
      .string()
      .regex(/^\d{1,6}$/)
      .default('0'),
  }),
]);
const pageSize = 25;
function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export const GET = route(
  'jobs',
  async ({ request }) => {
    const params = query(request, filters);
    if ('id' in params) return getJob(params.id);
    const offset = Number(params.cursor);
    const search = normalize(params.q);
    const hits = jobs.filter((job) => {
      if (params.branch && params.branch !== job.branch) return false;
      if (params.status && params.status !== job.status) return false;
      return (
        !search ||
        normalize(
          [
            job.id,
            job.clientName,
            job.techName,
            job.asset.type,
            job.asset.brand,
            job.asset.model,
          ].join(' '),
        ).includes(search)
      );
    });
    const items = hits
      .slice(offset, offset + pageSize)
      .map(({ id, branch, priority, date, slot, status, clientName, techName, asset }) => ({
        id,
        branch,
        priority,
        date,
        slot,
        status,
        clientName,
        techName,
        asset: { type: asset.type, brand: asset.brand },
      }));
    return {
      items,
      total: hits.length,
      next: offset + items.length < hits.length ? offset + items.length : null,
    };
  },
  { readState: false },
);
