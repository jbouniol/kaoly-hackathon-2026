import 'server-only';
import { z } from 'zod';
import type { ApiContext } from './session';
import { ApiError, hash, rpc } from './store';
export { hasDatabase } from './store';

const limits = {
  extract: [25, 160],
  transcribe: [15, 100],
  chat: [40, 240],
  summarize: [20, 120],
} as const;
type Resource = keyof typeof limits | 'voice';
// Bounded, process-local backstop for text and short notes only. Provider limits
// are still required: this does not coordinate concurrent serverless instances.
const recent = new Map<keyof typeof limits, { visitor: string; key: string; time: number }[]>();

export async function quota(ctx: ApiContext, resource: Resource): Promise<void> {
  // Scope visitor quota by session token hash instead of raw IP so shared Wi-Fi NAT does not collide.
  const visitor = hash(ctx.token);
  if (ctx.meta.storage === 'postgres') {
    await rpc(ctx, 'quota', { resource, visitor, requestId: ctx.meta.requestId }, z.null());
    return;
  }
  if (resource === 'voice')
    throw new ApiError(503, 'voice_unavailable', 'Record a short voice note or type it instead.');
  const time = Date.now();
  const window = (recent.get(resource) ?? []).filter((item) => time - item.time < 60000);
  const [personal, total] = limits[resource];
  const owned = window.filter((item) => item.visitor === visitor);
  if (
    window.length >= total ||
    owned.length >= personal ||
    owned.some((item) => item.key === ctx.key)
  ) {
    throw new ApiError(429, 'limited', 'Too many requests. Try again in a minute.', true);
  }
  window.push({ visitor, key: ctx.key, time });
  recent.set(resource, window);
}
