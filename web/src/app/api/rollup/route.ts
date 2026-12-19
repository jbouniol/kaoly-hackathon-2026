import { route } from '@/server/session';
import { rollup } from '@/server/rollup';

export const GET = route('rollup', async (ctx) =>
  rollup(ctx.meta.storage === 'postgres' ? ctx.state : null),
);
