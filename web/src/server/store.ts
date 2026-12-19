import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { stateSchema, usageSchema, type Usage, type WorkspaceState } from '@/contracts/http';
import { initialPolicy } from '@/contracts/policy';
import type { ApiContext } from './session';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

export function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function hasDatabase() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

export function requireDatabase(ctx: ApiContext) {
  if (ctx.meta.storage !== 'postgres' || !hasDatabase()) {
    throw new ApiError(503, 'browser_only', 'Cette opération nécessite un espace partagé.');
  }
}

export function emptyState(): WorkspaceState {
  return { cases: [], events: [], actions: [], usage: [], policy: { ...initialPolicy } };
}

const failures = {
  expired: [401, 'Session expirée. Ouvrez une nouvelle démonstration.'],
  conflict: [409, 'Ce dossier a changé. Relisez-le avant de valider.'],
  invalid: [422, 'Les informations fournies ne correspondent pas au dossier.'],
  blocked: [422, 'Cette décision est bloquée. Vérifiez les justificatifs.'],
  limited: [429, 'Trop de demandes. Réessayez dans une minute.'],
} as const;

const resultSchema = z.union([
  z.strictObject({ data: z.unknown() }),
  z.strictObject({ error: z.enum(['expired', 'conflict', 'invalid', 'blocked', 'limited']) }),
]);
type Operation =
  | 'open'
  | 'read'
  | 'confirm'
  | 'review'
  | 'policy'
  | 'pair_create'
  | 'pair_redeem'
  | 'usage'
  | 'quota';

export async function rpc<T>(
  ctx: ApiContext,
  operation: Operation,
  input: object,
  schema: z.ZodType<T>,
): Promise<T> {
  requireDatabase(ctx);
  const unavailable = new ApiError(
    503,
    'storage_unavailable',
    'Espace partagé indisponible. Réessayez sans changer de session.',
    true,
  );
  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url?.startsWith('https://') || !secret) throw unavailable;
  const headers = new Headers({ 'Content-Type': 'application/json', apikey: secret });
  if (!secret.startsWith('sb_secret_')) headers.set('Authorization', `Bearer ${secret}`);
  const response = await fetch(new URL('/rest/v1/rpc/simply_rpc', url), {
    method: 'POST',
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({
      p_op: operation,
      p_session: hash(ctx.token),
      p_snapshot: ctx.meta.snapshotId,
      p_request: hash(ctx.key),
      p_input: input,
    }),
  }).catch(() => null);
  if (!response?.ok) throw unavailable;
  const parsed = resultSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw unavailable;
  if ('error' in parsed.data) {
    const code = parsed.data.error;
    const [status, message] = failures[code];
    throw new ApiError(status, code, message, status === 429);
  }
  const data = schema.safeParse(parsed.data.data);
  if (!data.success) throw unavailable;
  return data.data;
}

export async function readState(ctx: ApiContext, open = false) {
  const state = await rpc(ctx, open ? 'open' : 'read', {}, stateSchema);
  ctx.meta.mode = state.policy.mode;
  return state;
}

export async function recordUsage(ctx: ApiContext, usage: Usage): Promise<void> {
  if (ctx.meta.storage === 'postgres') {
    await rpc(ctx, 'usage', { usage: usageSchema.parse(usage) }, z.null());
  }
}
