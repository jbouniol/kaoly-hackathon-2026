import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as session } from '@/app/api/session/route';
import { GET as queue } from '@/app/api/queue/route';
import { POST as pair } from '@/app/api/pair/route';
import { PATCH as policy } from '@/app/api/policy/route';
import { initialPolicy } from '@/contracts/policy';
import { emptyState, hash } from '@/server/store';
import { newToken } from '@/server/session';

vi.mock('server-only', () => ({}));
const origin = 'https://simply.example';
const token = newToken(true);
const cookie = `__Host-simply=${token}`;
function write(data: unknown, sessionCookie = cookie, method = 'POST') {
  return new Request(origin, {
    method,
    headers: {
      cookie: sessionCookie,
      origin,
      'content-type': 'application/json',
      'idempotency-key': crypto.randomUUID(),
    },
    body: JSON.stringify(data),
  });
}

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://database.example');
  vi.stubEnv('SUPABASE_SECRET_KEY', crypto.randomUUID());
  vi.stubEnv('GEMINI_API_KEY', undefined);
  vi.stubEnv('SIMPLY_LIVE_ENABLED', undefined);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Shared storage transport', () => {
  it('keeps opaque cookies on the server side and scopes the database read by hash', async () => {
    const rpc = vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: emptyState() }));
    const response = await session(write({}));
    const { meta } = await response.json();
    expect(meta).toMatchObject({
      storage: 'postgres',
      mode: 'shadow',
      capabilities: { pair: true, liveInternal: false },
    });
    const data = String(rpc.mock.calls[0][1]?.body);
    expect(JSON.parse(data)).toMatchObject({
      p_session: hash(token),
      p_snapshot: meta.snapshotId,
      p_op: 'read',
    });
    expect(data).not.toContain(token);
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('keeps the live gate closed even when the store is configured', async () => {
    const rpc = vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: emptyState() }));
    const response = await policy(
      write({ ...initialPolicy, mode: 'live_internal' }, cookie, 'PATCH'),
    );
    expect(response.status).toBe(503);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('rotates the cookie only after successful pairing and never passes a clear code to the database', async () => {
    const rpc = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json({ data: emptyState() }))
      .mockResolvedValueOnce(Response.json({ data: null }));
    const code = '01234567';
    const response = await pair(write({ code }));
    expect((await response.json()).data).toEqual({ code: '' });
    const rotated = response.headers.get('set-cookie')?.split(';')[0].split('=')[1];
    expect(rotated).toMatch(/^p\./);
    expect(rotated).not.toBe(token);
    const rpcBody = JSON.parse(String(rpc.mock.calls[1][1]?.body));
    expect(rpcBody.p_input).toEqual({ codeHash: hash(code), nextSession: hash(rotated!) });
  });

  it('rejects stale sessions, store outages and missing cookies without a silent downgrade', async () => {
    const rpc = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json({ error: 'expired' }))
      .mockRejectedValueOnce(new Error('private server details'));
    const expired = await session(write({}));
    expect(expired.status).toBe(401);
    expect((await expired.json()).error).toMatchObject({
      code: 'expired',
      message: 'Session expired. Start a new demo session.',
    });
    expect(expired.headers.get('set-cookie')).toContain('Max-Age=0');
    const unavailable = await queue(new Request(origin, { headers: { cookie } }));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain('private server details');
    expect((await queue(new Request(origin))).status).toBe(401);
    vi.stubEnv('SUPABASE_SECRET_KEY', undefined);
    expect((await session(write({}))).status).toBe(503);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
