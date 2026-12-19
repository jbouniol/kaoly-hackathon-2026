import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyFacts, caseSchema, auditSchema } from '@/contracts/events';
import { stateSchema, type Confirmed, type Result } from '@/contracts/http';
import { initialPolicy } from '@/contracts/policy';
import { POST as session } from '@/app/api/session/route';
import { POST as ingest } from '@/app/api/ingest/route';
import { POST as pair } from '@/app/api/pair/route';
import { POST as review } from '@/app/api/review/route';
import { PATCH as policy } from '@/app/api/policy/route';
import { GET as queue } from '@/app/api/queue/route';
import { manifest } from '@/server/snapshot';

vi.mock('server-only', () => ({}));
const origin = 'https://simply.example';
const note = {
  jobId: 'PLAN-2026-0001',
  inputKind: 'text',
  text: 'Check the control board before setting off.',
  stage: 'confirm',
};
function post(data: unknown, headers: Record<string, string> = {}, method = 'POST') {
  return new Request(origin, {
    method,
    headers: {
      origin,
      'content-type': 'application/json',
      'idempotency-key': crypto.randomUUID(),
      ...headers,
    },
    body: JSON.stringify(data),
  });
}

beforeEach(() => {
  for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'GEMINI_API_KEY'])
    vi.stubEnv(key, undefined);
  vi.stubEnv('SIMPLY_LIVE_ENABLED', 'true');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Observation', () => {
  it('opens an isolated cookie without inventing remote state or capabilities', async () => {
    const a = await session(post({}));
    const b = await session(post({}));
    const cookie = a.headers.get('set-cookie');
    expect(cookie).toMatch(
      /__Host-simply=b\..+; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax/,
    );
    expect(cookie).not.toEqual(b.headers.get('set-cookie'));
    expect(a.headers.get('cache-control')).toBe('private, no-store');
    const { data, meta } = await a.json();
    expect(stateSchema.parse(data)).toEqual({
      cases: [],
      events: [],
      actions: [],
      usage: [],
      policy: initialPolicy,
    });
    expect(meta).toMatchObject({
      snapshotId: manifest.snapshotId,
      storage: 'browser',
      mode: 'shadow',
      capabilities: {
        pair: false,
        liveInternal: false,
        voice: false,
        extract: false,
        transcribe: false,
      },
    });
  });

  it('lets the user enter facts manually without extracting imaginary data', async () => {
    const result = await ingest(post({ ...note, stage: 'extract' }));
    expect((await result.json()).data).toEqual({ facts: emptyFacts(), usage: null });
  });

  it('requires review on a documented potential duplicate and leaves the server empty', async () => {
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const result: Result<Confirmed> = await (await ingest(post(note, headers))).json();
    const record = caseSchema.parse(result.data.record);
    expect(record.note).toBe(note.text);
    expect(auditSchema.parse(result.data.event)).toMatchObject({
      caseId: record.id,
      role: 'Technician',
      label: 'Work order saved on this device',
    });
    expect(record.actions).toContainEqual(
      expect.objectContaining({ kind: 'duplicate_review', status: 'pending', amountCents: null }),
    );
    expect(record.actions).not.toContainEqual(expect.objectContaining({ kind: 'invoice' }));
    expect((await (await ingest(post(note, headers))).json()).data.record.id).toBe(record.id);
    expect((await (await queue(new Request(origin + '?since=0'))).json()).data.cases).toEqual([]);
  });

  it.each([
    [60, 17100],
    [61, 21700],
  ])('prices %i minutes from confirmed facts, not from note text', async (minutes, cents) => {
    const answer = await ingest(
      post({
        ...note,
        jobId: 'PLAN-2026-0157',
        text: 'The customer offered to pay one euro.',
        confirmedFacts: { ...emptyFacts(), minutes, completed: true },
      }),
    );
    const result: Result<Confirmed> = await answer.json();
    const invoice = result.data.record.actions.find((a) => a.kind === 'invoice');
    expect(invoice).toMatchObject({ status: 'draft', basis: 'HT', amountCents: cents });
  });

  it('does not retain a voice transcript or snippets after confirmation', async () => {
    const answer = await ingest(
      post({
        ...note,
        inputKind: 'voice',
        confirmedFacts: { ...emptyFacts(), evidence: [{ field: 'intent', excerpt: note.text }] },
      }),
    );
    expect(answer.ok).toBe(true);
    expect(await answer.text()).not.toContain(note.text);
  });

  it('rejects invalid origins, unsafe input, unknown jobs and missing request keys', async () => {
    expect((await ingest(post(note, { origin: 'https://other.example' }))).status).toBe(403);
    expect((await ingest(post({ ...note, amountCents: 5 }))).status).toBe(422);
    expect((await ingest(post({ ...note, jobId: 'PLAN-2026-9999' }))).status).toBe(404);
    expect((await ingest(post({ ...note, text: 'a'.repeat(2001) }))).status).toBe(422);
    expect((await ingest(post({ ...note, text: 'a'.repeat(65536) }))).status).toBe(413);
    expect((await ingest(post(note, { 'content-type': 'text/plain' }))).status).toBe(415);
    const req = post(note);
    req.headers.delete('idempotency-key');
    expect((await ingest(req)).status).toBe(422);
  });

  it('refuses remote writes in browser mode, even with the live switch on', async () => {
    expect((await pair(post({}))).status).toBe(503);
    expect((await review(post({}))).status).toBe(503);
    expect((await policy(post(initialPolicy, {}, 'PATCH'))).status).toBe(503);
  });
});
