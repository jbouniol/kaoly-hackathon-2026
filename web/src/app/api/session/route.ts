import { after } from 'next/server';
import { z } from 'zod';
import { discoverProfiles } from '@/server/gemini/catalog';
import { body, query, route, setCookie } from '@/server/session';
import { readState } from '@/server/store';

export const POST = route('session', async (ctx) => {
  await body(ctx.request, z.strictObject({}));
  query(ctx.request, z.strictObject({ new: z.literal('1').optional() }));
  const state = ctx.meta.storage === 'postgres' ? await readState(ctx, ctx.fresh) : ctx.state;
  if (ctx.fresh) {
    setCookie(ctx, ctx.token);
    if (process.env.VERCEL_ENV === 'production' && process.env.GEMINI_API_KEY)
      after(discoverProfiles);
  }
  return state;
});
