import { policySchema } from '@/contracts/policy';
import { changePolicy } from '@/server/review';
import { body, route } from '@/server/session';
import { requireDatabase } from '@/server/store';

export const GET = route('policy', async (ctx) => ctx.state.policy);
export const PATCH = route('policy', async (ctx) => {
  requireDatabase(ctx);
  return changePolicy(ctx, await body(ctx.request, policySchema));
});
