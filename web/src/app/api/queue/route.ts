import { z } from 'zod';
import { queueSchema } from '@/contracts/events';
import { query, route } from '@/server/session';

export const GET = route('queue', async (ctx) => {
  const { queue } = query(
    ctx.request,
    z.strictObject({ queue: queueSchema.optional(), since: z.string().max(80).optional() }),
  );
  // Polling replaces the projection, not only its most recent changes.
  return queue
    ? { ...ctx.state, actions: ctx.state.actions.filter((action) => action.queue === queue) }
    : ctx.state;
});
