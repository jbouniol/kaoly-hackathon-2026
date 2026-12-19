import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Meta, WorkspaceState } from '@/contracts/http';
import { jobs, manifest } from './snapshot';
import { ApiError, emptyState, hasDatabase, readState } from './store';
import { recordOutcome } from './metrics';
import { geminiCapabilities } from './gemini/capabilities';
export { ApiError } from './store';

export type ApiContext = {
  request: Request;
  headers: Headers;
  meta: Meta;
  key: string;
  token: string;
  fresh: boolean;
  state: WorkspaceState;
};

const cookieName = '__Host-simply';
const cookiePattern = new RegExp(`(?:^|;\\s*)${cookieName}=([bp]\\.[\\w-]{43})(?:;|$)`);
const invalid = () => new ApiError(422, 'invalid', 'Check the details you entered.');

export function getJob(id: string) {
  const job = jobs.find((item) => item.id === id);
  if (!job) throw new ApiError(404, 'job_not_found', 'Job not found.');
  return job;
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw invalid();
  return result.data;
}

export function query<T>(request: Request, schema: z.ZodType<T>) {
  const params = new URL(request.url).searchParams;
  if (new Set(params.keys()).size !== params.size) throw invalid();
  return parse(schema, Object.fromEntries(params));
}

export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    throw new ApiError(415, 'json_required', 'Submit the request as JSON.');
  }
  const maxBytes = 64 * 1024;
  const oversized = new ApiError(413, 'too_large', 'Your entry is too long.');
  if (Number(request.headers.get('content-length')) > maxBytes) throw oversized;
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw oversized;
    }
    chunks.push(value);
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw invalid();
  }
  return parse(schema, value);
}

export function newToken(shared: boolean) {
  return `${shared ? 'p' : 'b'}.${randomBytes(32).toString('base64url')}`;
}

export function setCookie(ctx: ApiContext, token: string) {
  ctx.headers.set(
    'Set-Cookie',
    `${cookieName}=${token}; Path=/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax`,
  );
}

export function route(
  operation: string,
  handler: (ctx: ApiContext) => Promise<unknown>,
  options: { readState?: boolean } = {},
) {
  return async (request: Request): Promise<Response> => {
    const started = performance.now();
    const url = new URL(request.url);
    const opening = operation === 'session';
    const configured = hasDatabase();
    const cookie = request.headers.get('cookie')?.match(cookiePattern)?.[1];
    const reset = opening && url.searchParams.get('new') === '1';
    // A browser cookie cannot opt out of a configured durable quota, and an
    // existing shared session must never silently downgrade in an outage.
    const existing = reset || (configured && cookie?.startsWith('b.')) ? undefined : cookie;
    const shared = configured || Boolean(existing?.startsWith('p.'));
    const capabilities = geminiCapabilities();
    const meta: Meta = {
      requestId: randomUUID(),
      snapshotId: manifest.snapshotId,
      storage: shared ? 'postgres' : 'browser',
      mode: 'shadow',
      capabilities: {
        ...capabilities,
        voice: configured && capabilities.voice,
        pair: configured,
        liveInternal: configured && process.env.SIMPLY_LIVE_ENABLED === 'true',
      },
    };
    const headers = new Headers({ 'Cache-Control': 'private, no-store' });
    let status = 200;
    try {
      const mutation = request.method !== 'GET';
      const key = request.headers.get('idempotency-key');
      const origin = request.headers.get('origin');
      if ((mutation || origin !== null) && origin !== url.origin) {
        throw new ApiError(403, 'origin', 'This request must come from the same app.');
      }
      if (
        (mutation && !opening && !key) ||
        (key !== null && !/^[a-zA-Z0-9_.:-]{8,128}$/.test(key))
      ) {
        throw new ApiError(422, 'key_required', 'The request key is missing or invalid.');
      }
      if (shared && !opening && !existing)
        throw new ApiError(401, 'expired', 'Open the workspace to start a session first.');
      const ctx: ApiContext = {
        request,
        headers,
        meta,
        fresh: !existing,
        token: existing ?? newToken(shared),
        key: key ?? meta.requestId,
        state: emptyState(),
      };
      if (shared && !opening && options.readState !== false) ctx.state = await readState(ctx);
      const data = await handler(ctx);
      return Response.json({ data, meta }, { headers });
    } catch (error) {
      const failure =
        error instanceof ApiError
          ? error
          : new ApiError(500, 'internal', 'Service unavailable. Please try again.', true);
      status = failure.status;
      if (status >= 500) {
        console.error('simply.api.error', {
          operation,
          code: failure.code,
          status: failure.status,
        });
      }
      if (status === 429) headers.set('Retry-After', '60');
      if (opening && failure.code === 'expired') {
        headers.set(
          'Set-Cookie',
          `${cookieName}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
        );
      }
      const { code, message, retryable } = failure;
      return Response.json({ error: { code, message, retryable }, meta }, { status, headers });
    } finally {
      recordOutcome(operation, status, started);
    }
  };
}
