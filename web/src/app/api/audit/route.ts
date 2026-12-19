import { z } from 'zod';
import { query, route } from '@/server/session';
import { requireDatabase } from '@/server/store';

export const GET = route('audit', async (ctx) => {
  requireDatabase(ctx);
  const { caseId, format } = query(
    ctx.request,
    z.strictObject({
      caseId: z.string().min(1).max(200).optional(),
      format: z.literal('json').optional(),
    }),
  );
  if (format === 'json')
    ctx.headers.set('Content-Disposition', 'attachment; filename="brevane-simply-audit-log.json"');
  return ctx.state.events.filter((event) => !caseId || event.caseId === caseId);
});
