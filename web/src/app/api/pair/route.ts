import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { body, newToken, route, setCookie } from '@/server/session';
import { hash, requireDatabase, rpc } from '@/server/store';

export const POST = route('pair', async (ctx) => {
  requireDatabase(ctx);
  const { code } = await body(
    ctx.request,
    z.strictObject({
      code: z
        .string()
        .trim()
        .regex(/^\d{8}$/)
        .optional(),
    }),
  );
  if (code === undefined) {
    const issued = randomInt(100_000_000).toString().padStart(8, '0');
    await rpc(ctx, 'pair_create', { codeHash: hash(issued) }, z.null());
    return { code: issued };
  }
  const next = newToken(true);
  await rpc(ctx, 'pair_redeem', { codeHash: hash(code), nextSession: hash(next) }, z.null());
  setCookie(ctx, next);
  return { code: '' };
});
