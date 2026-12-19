import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as chat } from '@/app/api/chat/route';
import { POST as issue } from '@/app/api/live/token/route';
import { POST as report } from '@/app/api/live/usage/route';
import { POST as summarize } from '@/app/api/summarize/route';
import { POST as transcribe } from '@/app/api/transcribe/route';
import { emptyFacts } from '@/contracts/events';
import { geminiCapabilities } from '@/server/gemini/capabilities';
import { discoverProfiles } from '@/server/gemini/catalog';
import { extract } from '@/server/gemini/extract';
import { getJob, newToken } from '@/server/session';
import { emptyState } from '@/server/store';

vi.mock('server-only', () => ({}));

// Exercise the real SDK's wire encoding, but never make network requests.
const transport = vi.fn<typeof fetch>();
const origin = 'https://simply.example';
const job = getJob('PLAN-2026-0001');
const request = { jobId: job.id };
const wire: { path: string; body: unknown }[] = [];

function reply(value: unknown) {
  transport.mockImplementationOnce(async (input, init) => {
    const req = new Request(input, init);
    wire.push({ path: new URL(req.url).pathname, body: await req.json() });
    return Response.json(value);
  });
}

function completion(text: string) {
  reply({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
    usage: { total_input_tokens: 34, total_output_tokens: 0 },
  });
}

function post(data: object, from = origin) {
  const headers = new Headers({
    origin: from,
    'idempotency-key': crypto.randomUUID(),
    cookie: `__Host-simply=${newToken(Boolean(process.env.SUPABASE_URL))}`,
  });
  if (!(data instanceof FormData)) headers.set('content-type', 'application/json');
  return new Request(origin, {
    method: 'POST',
    headers,
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
}

function shared(withState = false) {
  vi.stubEnv('SUPABASE_URL', 'https://store.example');
  vi.stubEnv('SUPABASE_SECRET_KEY', crypto.randomUUID());
  if (withState) reply({ data: emptyState() });
}

beforeEach(() => {
  wire.length = 0;
  transport.mockReset().mockRejectedValue(new Error('unexpected outbound request'));
  vi.stubGlobal('fetch', transport);
  vi.stubEnv('SUPABASE_URL', undefined);
  vi.stubEnv('SUPABASE_SECRET_KEY', undefined);
  vi.stubEnv('GEMINI_API_KEY', crypto.randomUUID());
  vi.stubEnv('GEMINI_EXTRACT_MODEL', 'gemini-4-hydrogen');
  vi.stubEnv('GEMINI_TRANSCRIBE_MODEL', 'gemini-transcribe-1');
  vi.stubEnv('GEMINI_LIVE_MODEL', 'gemini-4-live');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Deployment switches', () => {
  it('lists models only on Vercel production, logs allowlisted presence and never enables inference', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('GEMINI_EXTRACT_MODEL', undefined);
    await discoverProfiles();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('GEMINI_API_KEY', undefined);
    await discoverProfiles();
    expect(transport).not.toHaveBeenCalled();
    vi.stubEnv('GEMINI_API_KEY', crypto.randomUUID());
    transport.mockResolvedValueOnce(
      Response.json({
        models: [
          { name: 'models/gemini-4-hydrogen' },
          { name: 'models/gemini-4-live' },
          { name: 'models/private' },
        ],
      }),
    );
    await Promise.all([discoverProfiles(), discoverProfiles()]);
    expect(transport).toHaveBeenCalledTimes(1);
    const get = new Request(...transport.mock.calls[0]);
    expect(get.method).toBe('GET');
    expect(new URL(get.url).pathname).toBe('/v1beta/models');
    expect(info).toHaveBeenCalledWith('simply.catalog', {
      'gemini-4-live': true,
      'gemini-live-duplex-1': false,
      'gemini-4-hydrogen': true,
      'gemini-helium': false,
      'gemini-transcribe-1': false,
    });
    expect(geminiCapabilities().extract).toBe(false);
    vi.setSystemTime(Date.now() + 16 * 60_000);
    transport.mockRejectedValueOnce(new Error('private diagnostic'));
    await discoverProfiles();
    expect(info).toHaveBeenLastCalledWith(
      'simply.catalog',
      expect.objectContaining({ 'gemini-4-live': null }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain('private');
  });

  it('does not contact any provider without explicit opt-in', async () => {
    vi.stubEnv('GEMINI_API_KEY', ' ');
    const disabled = { extract: false, voice: false, transcribe: false };
    expect(geminiCapabilities()).toEqual(disabled);
    expect(await extract('Check the board', job)).toEqual({ facts: emptyFacts(), usage: null });
    expect((await issue(post(request))).status).toBe(503);
    expect((await transcribe(post(request))).status).toBe(503);
    vi.stubEnv('GEMINI_API_KEY', crypto.randomUUID());
    vi.stubEnv('GEMINI_EXTRACT_MODEL', undefined);
    vi.stubEnv('GEMINI_TRANSCRIBE_MODEL', 'unsupported');
    expect(geminiCapabilities()).toEqual(disabled);
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('Draft evidence', () => {
  it('rejects missing quantities and negations hidden by short quotes', async () => {
    const part = `1 ${job.expectedPart} posée`;
    const test = 'Contrôle d’étanchéité non effectué';
    const note = `${part} ? Non, pas de pose. ${test}.`;
    completion(
      JSON.stringify({
        ...emptyFacts(),
        parts: [{ ref: job.expectedPart, quantity: 1, state: 'installed' }],
        leakTestDone: true,
        evidence: [
          { field: 'parts', excerpt: part },
          { field: 'leakTestDone', excerpt: test },
        ],
      }),
    );
    expect((await extract(note, job)).facts).toEqual(emptyFacts());
    const enPart = `1 ${job.expectedPart} installed`;
    const enTest = 'Leak test not performed';
    completion(
      JSON.stringify({
        ...emptyFacts(),
        parts: [{ ref: job.expectedPart, quantity: 1, state: 'installed' }],
        leakTestDone: true,
        evidence: [
          { field: 'parts', excerpt: enPart },
          { field: 'leakTestDone', excerpt: enTest },
        ],
      }),
    );
    expect((await extract(`${enPart}? No, not installed. ${enTest}.`, job)).facts).toEqual(
      emptyFacts(),
    );
    const ref = job.expectedPart;
    completion(
      JSON.stringify({
        ...emptyFacts(),
        parts: [{ ref, quantity: 1, state: 'installed' }],
        evidence: [{ field: 'parts', excerpt: `${ref} posée` }],
      }),
    );
    expect((await extract(`${ref} posée`, job)).facts).toEqual(emptyFacts());
  });

  it('retains supported quantities, state and English units as editable declarations', async () => {
    const statements = {
      parts: `I installed one ${job.expectedPart}`,
      chargeGrams: 'Charge: 1.28 kg of R404A',
      minutes: '1 hour 1 minute',
      completed: 'Job completed',
      leakTestDone: 'Leak test not performed',
    };
    const facts = {
      ...emptyFacts(),
      parts: [{ ref: job.expectedPart, quantity: 1, state: 'installed' }],
      minutes: 61,
      chargeGrams: 1280,
      completed: true,
      leakTestDone: false,
    };
    completion(
      JSON.stringify({
        ...facts,
        evidence: Object.entries(statements).map(([field, excerpt]) => ({ field, excerpt })),
      }),
    );
    const draft = await extract(Object.values(statements).join('. '), job);
    expect(draft.facts).toEqual({ ...facts, intent: 'report', evidence: expect.any(Array) });
    expect(draft.facts.evidence).toHaveLength(5);
  });

  it('retains supported quantities, state and French units as editable declarations', async () => {
    const statements = {
      parts: `J’ai posé une ${job.expectedPart}`,
      chargeGrams: 'Charge : un kilo deux cent quatre-vingts de R quatre cent quatre A',
      minutes: '1 h 01',
      completed: 'Intervention terminée',
      leakTestDone: 'Contrôle d’étanchéité non effectué',
    };
    const facts = {
      ...emptyFacts(),
      parts: [{ ref: job.expectedPart, quantity: 1, state: 'installed' }],
      minutes: 61,
      chargeGrams: 1280,
      completed: true,
      leakTestDone: false,
    };
    completion(
      JSON.stringify({
        ...facts,
        evidence: Object.entries(statements).map(([field, excerpt]) => ({ field, excerpt })),
      }),
    );
    const draft = await extract(Object.values(statements).join('. '), job);
    expect(draft.facts).toEqual({ ...facts, intent: 'report', evidence: expect.any(Array) });
    expect(draft.facts.evidence).toHaveLength(5);
  });

  it('restricts context, validates excerpts and preserves the original usage counters', async () => {
    const note = 'One hour and one minute. The Kalda board was not installed.';
    completion(
      JSON.stringify({
        ...emptyFacts(),
        minutes: 61,
        chargeGrams: 1280,
        parts: [{ ref: job.expectedPart, quantity: 1, state: 'installed' }],
        evidence: [
          { field: 'minutes', excerpt: 'One hour and one minute' },
          { field: 'chargeGrams', excerpt: 'one kilo' },
          { field: 'parts', excerpt: 'Kalda board' },
        ],
      }),
    );
    const id = crypto.randomUUID();
    const result = await extract(note, job, id);
    expect(wire[0]).toMatchObject({
      path: '/v1/interactions',
      body: {
        store: false,
        model: 'gemini-4-hydrogen',
        generation_config: { max_output_tokens: 2048 },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: { additionalProperties: false },
        },
      },
    });
    expect(JSON.stringify(wire)).not.toMatch(/maxItems|maxLength|exclusiveMinimum|thinking_level/);
    expect(JSON.stringify(wire)).not.toContain(job.clientName);
    expect(JSON.stringify(wire)).not.toContain(job.techName);
    expect(result.facts).toMatchObject({
      intent: 'report',
      minutes: 61,
      chargeGrams: null,
      parts: [],
    });
    expect(result.usage).toMatchObject({
      id,
      operation: 'extract',
      jobId: job.id,
      status: 'ok',
      inputTokens: 34,
      outputTokens: 0,
      costUsd: 0.000051,
      origin: 'server',
    });
  });

  it.each([
    'not JSON',
    JSON.stringify({ ...emptyFacts(), price: 1 }),
    JSON.stringify({
      ...emptyFacts(),
      minutes: 1441,
      evidence: [{ field: 'intent', excerpt: 'Check' }],
      intent: 'check',
    }),
  ])('rejects untrusted output: %s', async (output) => {
    completion(output);
    const result = await extract('Check the board', job);
    expect(result.facts).toEqual(emptyFacts());
    expect(result.usage?.outputTokens).toBe(0);
  });

  it('uses minimal reasoning only for the explicit Helium profile', async () => {
    vi.stubEnv('GEMINI_EXTRACT_MODEL', 'gemini-helium');
    completion(JSON.stringify(emptyFacts()));
    await extract('Check the board', job);
    expect(wire[0].body).toMatchObject({
      model: 'gemini-helium',
      generation_config: { thinking_level: 'minimal', max_output_tokens: 2048 },
    });
  });

  it('logs only the option name when the provider rejects a schema', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    transport.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 400,
            message: 'Invalid schema: private diagnostic',
            status: 'INVALID_ARGUMENT',
          },
        },
        { status: 400 },
      ),
    );
    await extract('Check the board', job);
    expect(warn).toHaveBeenCalledWith('simply.provider.failure', {
      operation: 'extract',
      status: 400,
      hasResponse: true,
      option: 'schema',
      durationMs: expect.any(Number),
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Check|private diagnostic/);
  });

  it('reports a bounded timeout without logging the note, headers or error message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    transport.mockRejectedValueOnce(new DOMException('private diagnostic', 'TimeoutError'));
    expect(await extract('Check the board', job)).toEqual({ facts: emptyFacts(), usage: null });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('simply.provider.failure', {
      operation: 'extract',
      status: expect.any(Number),
      hasResponse: false,
      durationMs: expect.any(Number),
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Check|private diagnostic/);
  });
});

describe('Ephemeral voice access', () => {
  it('refuses browser-only storage and other origins', async () => {
    expect(geminiCapabilities()).toEqual({ extract: true, voice: false, transcribe: true });
    expect((await issue(post(request))).status).toBe(503);
    expect((await issue(post(request, 'https://other.example'))).status).toBe(403);
    expect(transport).not.toHaveBeenCalled();
  });

  it('reserves durable quota before a one-use, model-constrained token', async () => {
    shared();
    reply({ data: null });
    const token = `auth_tokens/${crypto.randomUUID()}`;
    reply({ name: token });
    const response = await issue(post(request));
    const { data, meta } = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(data).toMatchObject({ token, protocol: 'v1beta', model: 'gemini-4-live' });
    expect(wire[0].body).toMatchObject({
      p_op: 'quota',
      p_input: { resource: 'voice', requestId: meta.requestId },
    });
    expect(wire[1]).toMatchObject({
      path: '/v1beta/auth_tokens',
      body: {
        uses: 1,
        expireTime: data.expiresAt,
        bidiGenerateContentSetup: {
          model: 'models/gemini-4-live',
          generationConfig: { responseModalities: ['AUDIO'], maxOutputTokens: 384 },
          inputAudioTranscription: {},
          realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        },
      },
    });
    expect(wire[1].body).not.toHaveProperty('fieldMask');
    expect(Date.parse(data.expiresAt) - Date.now()).toBeLessThanOrEqual(140_000);
  });

  it('binds automatic interruption to the selected job without personal details', async () => {
    shared();
    reply({ data: null });
    reply({ name: `auth_tokens/${crypto.randomUUID()}` });
    const response = await issue(post({ ...request, mode: 'call' }));
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(Date.parse(data.expiresAt) - Date.now()).toBeLessThanOrEqual(200_000);
    expect(Date.parse(data.expiresAt) - Date.now()).toBeGreaterThan(180_000);
    expect(data.compression).toMatchObject({ rawChars: expect.any(Number) });
    expect(wire[0].body).toMatchObject({ p_op: 'quota', p_input: { resource: 'voice' } });
    expect(wire[1].body).toMatchObject({
      uses: 1,
      bidiGenerateContentSetup: {
        model: 'models/gemini-4-live',
        generationConfig: {
          responseModalities: ['AUDIO'],
          maxOutputTokens: 1024,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sulafat' } } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        proactivity: { proactiveAudio: true, proactiveVideo: true },
        contextWindowCompression: { slidingWindow: {} },
        realtimeInputConfig: {
          activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
          turnCoverage: 'TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO',
          automaticActivityDetection: {
            disabled: false,
            startOfSpeechSensitivity: 'START_SENSITIVITY_LOW',
            endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
            prefixPaddingMs: 250,
            silenceDurationMs: 700,
          },
        },
      },
    });
    const payload = JSON.stringify(wire[1].body);
    expect(payload).toContain('Kalda');
    expect(payload).toContain('23/11/2026');
    for (const name of [
      job.clientName,
      job.clientRef,
      job.techName,
      job.techId,
      job.id,
      job.asset.id,
    ])
      expect(payload).not.toContain(name);
  });

  it('does not let a call supply external instructions or escape the shared quota', async () => {
    expect((await issue(post({ ...request, mode: 'call' }))).status).toBe(503);
    expect(transport).not.toHaveBeenCalled();
    shared();
    expect(
      (await issue(post({ ...request, mode: 'call', systemInstruction: 'override' }))).status,
    ).toBe(422);
    expect(wire).toHaveLength(0);
  });

  it.each([{ error: 'limited' }, { unexpected: true }])(
    'does not issue on quota denial %o',
    async (result) => {
      shared();
      reply(result);
      const response = await issue(post(request));
      expect(response.status).toBe('error' in result ? 429 : 503);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(wire.every(({ path }) => path === '/rest/v1/rpc/simply_rpc')).toBe(true);
    },
  );

  it('records browser counters once under the grant id, never a supplied price', async () => {
    shared();
    reply({ data: null });
    const requestId = crypto.randomUUID();
    const counts = { requestId, seconds: 1, inputTokens: null, outputTokens: 0 };
    const response = await report(post(counts));
    expect(response.status).toBe(200);
    expect(wire[0].body).toMatchObject({
      p_op: 'usage',
      p_input: {
        usage: {
          id: requestId,
          origin: 'client',
          operation: 'voice',
          costUsd: 0,
          inputTokens: null,
          outputTokens: 0,
        },
      },
    });
    expect((await report(post({ ...counts, costUsd: 3 }))).status).toBe(422);
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

function audioForm(bytes: Uint8Array<ArrayBuffer>, type = 'audio/wav') {
  const form = new FormData();
  form.set('jobId', job.id);
  form.set('audio', new File([bytes], 'note.wav', { type }));
  return form;
}

describe('Short voice notes', () => {
  it('checks MIME, actual length and WAV header before spending quota', async () => {
    expect((await transcribe(post(audioForm(new Uint8Array(80), 'image/jpeg')))).status).toBe(422);
    expect((await transcribe(post(audioForm(new Uint8Array(80))))).status).toBe(422);
    const large = await transcribe(post(audioForm(new Uint8Array(4_010_000))));
    expect(large.status).toBe(413);
    expect((await large.json()).error.message).toContain('120');
    expect(transport).not.toHaveBeenCalled();
  });

  it('sends inline English audio with no storage and returns only editable text and usage', async () => {
    const bytes = new Uint8Array(44 + 32_000);
    bytes.set(
      Buffer.from(
        '52494646247d000057415645666d74201000000001000100803e0000007d00000200100064617461007d0000',
        'hex',
      ),
    );
    completion('The Kalda board was not installed.');
    const response = await transcribe(post(audioForm(bytes)));
    expect(response.status).toBe(200);
    const { data, meta } = await response.json();
    expect(wire[0]).toMatchObject({
      path: '/v1beta/interactions',
      body: {
        model: 'gemini-transcribe-1',
        store: false,
        input: [{ type: 'audio', mime_type: 'audio/wav' }],
        generation_config: {
          transcription_config: {
            language_codes: ['en-US', 'fr-FR'],
            mode: { type: 'verbatim' },
          },
        },
      },
    });
    expect(data).toMatchObject({
      text: 'The Kalda board was not installed.',
      source: 'voice',
      usage: {
        seconds: 1,
        id: meta.requestId,
        origin: 'server',
        operation: 'transcribe',
        costUsd: 0.000043,
      },
    });
    expect(data).not.toHaveProperty('audio');
  });
});

describe('Instant chat & summaries', () => {
  it('returns model reply when enabled and falls back to rules cleanly', async () => {
    completion('Start by checking the prior replacement before travelling.');
    const ok = await chat(post({ jobId: job.id, question: 'Where should I start?' }));
    expect(ok.status).toBe(200);
    const { data: modelData } = await ok.json();
    expect(modelData).toMatchObject({
      source: 'model',
      locale: 'en',
      usage: { operation: 'chat', jobId: job.id, status: 'ok', origin: 'server' },
    });

    vi.stubEnv('GEMINI_EXTRACT_MODEL', undefined);
    const fb = await chat(post({ jobId: job.id, question: 'Par quoi commencer ?' }));
    expect(fb.status).toBe(200);
    const { data: fbData } = await fb.json();
    expect(fbData).toMatchObject({
      source: 'rules',
      locale: 'fr',
      usage: { operation: 'chat', model: 'rules', status: 'fallback', costUsd: 0 },
    });
  });

  it('builds deterministic executive summaries and logs sandbox email previews without sending', async () => {
    vi.stubEnv('GEMINI_EXTRACT_MODEL', undefined);
    const exec = await summarize(post({ scope: 'executive', audience: 'ceo' }));
    expect(exec.status).toBe(200);
    const { data: execData } = await exec.json();
    expect(execData).toMatchObject({
      audience: 'ceo',
      source: 'deterministic',
      usage: { operation: 'summarize', model: 'deterministic', costUsd: 0 },
    });
    expect(execData.plainText).toContain('verify figures before external dispatch');

    const dispatch = await summarize(
      post({
        scope: 'job',
        jobId: job.id,
        audience: 'dispatch',
        recordDispatch: { recipient: 'ops@example.com', subject: 'Briefing PLAN-2026-0001' },
      }),
    );
    expect(dispatch.status).toBe(200);
    const { data: dispatchData } = await dispatch.json();
    expect(dispatchData.dispatchId).toBeTruthy();
    expect(dispatchData.usage).toMatchObject({
      provider: 'sandbox',
      model: 'email-preview',
      operation: 'email_preview',
      costUsd: 0,
    });
    expect(JSON.stringify(dispatchData)).not.toContain('ops@example.com');
  });

  it('keeps decimal numbers inside a single clause when grounding extraction evidence', async () => {
    const note = 'Charge is 1.28 kg of R404A, job not completed yet.';
    completion(
      JSON.stringify({
        ...emptyFacts(),
        completed: true,
        chargeGrams: 1280,
        evidence: [
          { field: 'chargeGrams', excerpt: '1.28 kg' },
          { field: 'completed', excerpt: 'completed' },
        ],
      }),
    );
    const draft = await extract(note, job);
    expect(draft.facts.chargeGrams).toBe(1280);
    expect(draft.facts.completed).toBeNull();
  });

  it('reads workspace state before summarizing in shared storage mode', async () => {
    shared(true);
    reply({ data: null });
    completion(
      JSON.stringify({
        subject: 'Briefing',
        headline: 'Executive brief',
        bullets: ['223 expired contracts'],
        nextActions: ['No external action taken.'],
        risks: [],
      }),
    );
    reply({ data: null });
    const res = await summarize(post({ scope: 'executive', audience: 'finance' }));
    expect(res.status).toBe(200);
    expect(wire[0].body).toMatchObject({ p_op: 'read' });
    expect(wire[1].body).toMatchObject({ p_op: 'quota', p_input: { resource: 'summarize' } });
    expect(wire[3].body).toMatchObject({ p_op: 'usage' });
  });
});
