import { reviewSchema } from '@/contracts/events';
import { decide } from '@/server/review';
import { body, route } from '@/server/session';
import { requireDatabase } from '@/server/store';

export const POST = route('review', async (ctx) => {
  requireDatabase(ctx);
  const review = await body(ctx.request, reviewSchema);
  return decide(ctx, review);
});
