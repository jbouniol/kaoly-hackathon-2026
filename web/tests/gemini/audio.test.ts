import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import type { LiveConnectParameters, LiveServerMessage } from '@google/genai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE_SECONDS } from '../../src/contracts/call';
import { openCapture } from '../../src/client/live-audio';
import { startCamera } from '../../src/client/camera';

const sdk = vi.hoisted(() => ({ init: vi.fn(), connect: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    live = { connect: sdk.connect };
    constructor(settings: unknown) {
      sdk.init(settings);
    }
  },
}));

const processor = readFileSync(
  new URL('../../public/audio/pcm-worklet.js', import.meta.url),
  'utf8',
);

describe('microphone worklet', () => {
  it.each([44_100, 48_000, 16_000])(
    'resamples %i Hz across render boundaries into mono PCM16LE and reports RMS',
    (sampleRate) => {
      const frames: { pcm: ArrayBuffer; level: number }[] = [];
      let worklet!: { process: (inputs: Float32Array[][]) => boolean };
      runInNewContext(processor, {
        sampleRate,
        AudioWorkletProcessor: class {
          port = { postMessage: (data: (typeof frames)[number]) => frames.push(data) };
        },
        registerProcessor(name: string, Processor: new () => typeof worklet) {
          expect(name).toBe('pcm-input');
          worklet = new Processor();
        },
      });
      for (const amplitude of [0, -0.5, 2]) {
        const input = new Float32Array(sampleRate / 10).fill(amplitude);
        for (let i = 0; i < input.length; i += 128) worklet.process([[input.subarray(i, i + 128)]]);
      }
      expect(frames.reduce((sum, frame) => sum + frame.pcm.byteLength, 0)).toBe(9600);
      expect(frames[0].level).toBe(0);
      expect(frames[5].level).toBe(0.5);
      expect(new DataView(frames[5].pcm).getInt16(0, true)).toBe(-16384);
      expect(new DataView(frames[10].pcm).getInt16(0, true)).toBe(32767);
    },
  );
});

const post = vi.fn<typeof fetch>();
const getMedia = vi.fn();
const close = vi.fn();
const send = vi.fn();
const stopTrack = vi.fn();
const stopAudio = vi.fn();
const createBuffer = vi.fn((channels: number, length: number, rate: number) => ({
  duration: length / rate,
  getChannelData: () => new Float32Array(length),
}));
const stream = {
  getTracks: () => [{ stop: stopTrack }],
  getAudioTracks: () => [new EventTarget()],
};
const options = {
  jobId: 'PLAN-2026-0001',
  camera: false,
  onText: vi.fn(),
  onLevel: vi.fn(),
  onError: vi.fn(),
  onUsage: vi.fn(),
};
const token = {
  token: 'auth_tokens/test',
  model: 'test',
  protocol: 'v1beta',
  expiresAt: '2099-01-01T00:00:00Z',
};
const meta = { requestId: 'req', capabilities: { transcribe: true } };
const usage = {
  id: 'req',
  provider: 'test',
  model: 'test',
  inputTokens: null,
  outputTokens: null,
  seconds: 1,
  costUsd: null,
  origin: 'server',
};
const note = () => Response.json({ data: { text: 'Note', usage }, meta });
let frame: (event: { data: { pcm: ArrayBuffer; level: number } }) => void;
let callbacks: LiveConnectParameters['callbacks'];
const emit = (event: Partial<LiveServerMessage>) => callbacks.onmessage(event as LiveServerMessage);
function record(size = 640) {
  frame({ data: { pcm: new ArrayBuffer(size), level: 0.2 } });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', post);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: getMedia } });
  getMedia.mockResolvedValue(stream);
  sdk.connect.mockImplementation(async (params: LiveConnectParameters) => {
    callbacks = params.callbacks;
    return { setupComplete: {}, close, sendRealtimeInput: send };
  });
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      audioWorklet = { addModule: vi.fn() };
      createBuffer = createBuffer;
      createBufferSource = () => ({ stop: stopAudio, start: vi.fn(), connect: vi.fn() });
      resume() {}
      close() {}
      createMediaStreamSource() {
        return { connect: (node: unknown) => node };
      }
    },
  );
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = {
        close: vi.fn(),
        set onmessage(callback: typeof frame) {
          frame = callback;
        },
      };
      connect() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('streams PTT, plays only PCM parts, and reports the latest counts once', async () => {
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage } }));
  const capture = await openCapture(options);
  expect(sdk.init).toHaveBeenCalledWith({
    apiKey: token.token,
    httpOptions: { apiVersion: 'v1beta' },
  });
  expect(sdk.connect.mock.calls[0][0]).not.toHaveProperty('config');
  record();
  expect(options.onLevel).toHaveBeenCalledWith(0.2);
  expect(send.mock.calls[0][0]).toEqual({ activityStart: {} });
  expect(send.mock.calls[1][0].audio.mimeType).toBe('audio/pcm;rate=16000');
  emit({
    serverContent: { inputTranscription: { text: 'The board' } },
    usageMetadata: { promptTokenCount: 2 },
  });
  const done = capture.stop();
  expect(stopTrack).toHaveBeenCalledTimes(1);
  expect(options.onLevel).toHaveBeenLastCalledWith(0);
  expect(send).toHaveBeenLastCalledWith({ activityEnd: {} });
  const audio = { inlineData: { data: 'AAA=', mimeType: 'audio/pcm;rate=24000' } };
  emit({
    serverContent: {
      inputTranscription: { text: ' not installed', finished: true },
      outputTranscription: { text: 'Question' },
      modelTurn: { parts: [audio, audio] },
    },
    usageMetadata: { promptTokenCount: 7, responseTokenCount: 3 },
  });
  emit({ serverContent: { interrupted: true, turnComplete: true } });
  await Promise.all([done, capture.stop()]);
  expect(createBuffer).toHaveBeenCalledWith(1, 1, 24000);
  expect(stopAudio).toHaveBeenCalledTimes(2);
  expect(options.onText).toHaveBeenLastCalledWith('The board not installed');
  expect(close).toHaveBeenCalledTimes(1);
  expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/live/token', '/api/live/usage']);
  expect(JSON.parse(String(post.mock.calls[1][1]?.body))).toMatchObject({
    requestId: 'req',
    inputTokens: 7,
    outputTokens: 3,
    cachedTokens: null,
    seconds: 0.02,
    jobId: options.jobId,
    latencyMs: expect.any(Number),
    summary: 'Live voice call · 0 s',
  });
  const keys = post.mock.calls.map(([, init]) => {
    expect(init).toMatchObject({ credentials: 'same-origin', method: 'POST' });
    return new Headers(init?.headers).get('Idempotency-Key');
  });
  expect(keys[0]).toMatch(/^[\da-f-]{36}$/);
  expect(keys[1]).not.toBe(keys[0]);
  // Usage reporting runs outside the transcription's critical path.
  await vi.waitFor(() => expect(options.onUsage).toHaveBeenCalledWith(usage));
});

it('waits for late input negation and the separate final marker after turnComplete', async () => {
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage } }));
  const capture = await openCapture(options);
  record();
  const done = capture.stop();
  emit({ serverContent: { inputTranscription: { text: 'Board' }, turnComplete: true } });
  await Promise.resolve();
  expect(close).not.toHaveBeenCalled();
  emit({ serverContent: { inputTranscription: { text: ' not installed', finished: false } } });
  await Promise.resolve();
  expect(close).not.toHaveBeenCalled();
  emit({ serverContent: { inputTranscription: { finished: true } } });
  await done;
  expect(options.onText.mock.calls).toEqual([['Board'], ['Board not installed']]);
  expect(close).toHaveBeenCalledOnce();
  expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/live/token', '/api/live/usage']);
  expect(options.onError).not.toHaveBeenCalled();
});

it.each([true, false])(
  'times out on incomplete input; fallback permission: %s',
  async (transcribe) => {
    vi.useFakeTimers();
    post
      .mockResolvedValueOnce(Response.json({ data: token, meta }))
      .mockResolvedValueOnce(Response.json({ data: { usage } }))
      .mockResolvedValueOnce(note());
    const capture = await openCapture({ ...options, transcribe });
    record();
    const done = capture.stop();
    emit({ serverContent: { inputTranscription: { text: 'Board' }, turnComplete: true } });
    await vi.advanceTimersByTimeAsync(7000);
    await done;
    expect(close).toHaveBeenCalledOnce();
    if (transcribe) {
      expect(post.mock.calls[2][0]).toBe('/api/transcribe');
      expect(options.onText).toHaveBeenLastCalledWith('Note');
      expect(options.onError).not.toHaveBeenCalled();
    } else {
      expect(post).toHaveBeenCalledTimes(2);
      expect(options.onError).toHaveBeenCalledWith(expect.stringContaining('Incomplete dictation'));
    }
  },
);

it('falls back only with permission, respecting the NOTE_SECONDS bound and WAV layout', async () => {
  post
    .mockResolvedValueOnce(Response.json({ meta }, { status: 503 }))
    .mockResolvedValueOnce(note());
  const capture = await openCapture(options);
  record(16_000 * (NOTE_SECONDS + 1) * 2);
  await capture.stop();
  expect(post.mock.calls[1][0]).toBe('/api/transcribe');
  const form = post.mock.calls[1][1]?.body as FormData;
  expect(form.get('jobId')).toBe(options.jobId);
  const file = form.get('audio') as File;
  expect(file.type).toBe('audio/wav');
  expect(file.size).toBe(44 + NOTE_SECONDS * 16_000 * 2);
  const view = new DataView(await file.arrayBuffer());
  expect(view.getUint32(0)).toBe(0x52494646);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16_000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(file.size - 44);
  expect(options.onText).toHaveBeenCalledWith('Note');
  expect(options.onUsage).toHaveBeenCalledWith(usage);
});

it('rejects a non-ephemeral token without attempting Live or unauthorized transcription', async () => {
  post.mockResolvedValue(Response.json({ data: { ...token, token: 'invalid' } }));
  await expect(openCapture(options)).rejects.toThrow('Dictation unavailable');
  expect(sdk.init).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  expect(stopTrack).toHaveBeenCalledTimes(1);
});

it('does not open the camera or request a token for note-only capture', async () => {
  post.mockResolvedValueOnce(note());
  const capture = await openCapture({ ...options, camera: true, voice: false, transcribe: true });
  record();
  await capture.stop();
  expect(getMedia).toHaveBeenCalledTimes(1);
  expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/transcribe']);
});

it('drops unsubmitted recordings on replacement, external abort, pagehide or backgrounding', async () => {
  const noteOnly = { ...options, voice: false, transcribe: true };
  const first = await openCapture(noteOnly);
  record();
  const controller = new AbortController();
  await openCapture({ ...noteOnly, signal: controller.signal });
  await first.stop();
  controller.abort();
  await openCapture(noteOnly);
  window.dispatchEvent(new Event('pagehide'));
  await openCapture(noteOnly);
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event('visibilitychange'));
  expect(stopTrack).toHaveBeenCalledTimes(4);
  expect(post).not.toHaveBeenCalled();
});

it('stops a camera granted after cancellation and never sends its frame', async () => {
  const controller = new AbortController();
  Object.assign(document, { createElement: () => ({ getContext: () => ({}) }) });
  const camera = startCamera(controller.signal, send, options.onError);
  controller.abort();
  await camera;
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  expect(options.onError).not.toHaveBeenCalled();
});

it('releases a microphone granted after the pending prompt was cancelled', async () => {
  const controller = new AbortController();
  let grant!: (value: typeof stream) => void;
  getMedia.mockReturnValueOnce(
    new Promise((resolve) => {
      grant = resolve;
    }),
  );
  const opening = openCapture({ ...options, signal: controller.signal });
  controller.abort();
  await expect(opening).rejects.toThrow('Dictation interrupted');
  grant(stream);
  await Promise.resolve();
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(post).not.toHaveBeenCalled();
});

it('ends Live immediately on abort without submitting the fallback note', async () => {
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage } }));
  const controller = new AbortController();
  const capture = await openCapture({ ...options, signal: controller.signal });
  record();
  controller.abort();
  emit({ serverContent: { inputTranscription: { text: 'Too late' } } });
  await capture.stop();
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(options.onText).not.toHaveBeenCalled();
  expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/live/token', '/api/live/usage']);
});

it('keeps a late usage receipt after completed controls unmount', async () => {
  let receipt!: (response: Response) => void;
  post.mockResolvedValueOnce(Response.json({ data: token, meta })).mockReturnValueOnce(
    new Promise((resolve) => {
      receipt = resolve;
    }),
  );
  const controller = new AbortController();
  const capture = await openCapture({ ...options, signal: controller.signal });
  record();
  const done = capture.stop();
  emit({
    serverContent: { inputTranscription: { text: 'Done', finished: true }, turnComplete: true },
  });
  await done;
  controller.abort();
  expect(post.mock.calls[1][1]?.signal?.aborted).toBe(false);
  receipt(Response.json({ data: { usage } }));
  await vi.waitFor(() => expect(options.onUsage).toHaveBeenCalledWith(usage));
});

it('replaces a partial transcript with the full permitted note on connection loss', async () => {
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage } }))
    .mockResolvedValueOnce(note());
  const capture = await openCapture(options);
  record();
  emit({ serverContent: { inputTranscription: { text: 'Start' } }, goAway: {} });
  record();
  await capture.stop();
  expect(close).toHaveBeenCalledOnce();
  expect(options.onText.mock.calls).toEqual([['Start'], ['Note']]);
  const form = post.mock.calls[2][1]?.body as FormData;
  expect((form.get('audio') as File).size).toBe(44 + 1280);
});

it('warns that a camera was refused without stopping the microphone', async () => {
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage } }));
  Object.assign(document, { createElement: () => ({ getContext: () => ({}) }) });
  getMedia.mockResolvedValueOnce(stream).mockRejectedValueOnce(new Error('denied'));
  const capture = await openCapture({ ...options, camera: true });
  await vi.waitFor(() =>
    expect(options.onError).toHaveBeenCalledWith(expect.stringMatching(/camera/i)),
  );
  expect(stopTrack).not.toHaveBeenCalled();
  record();
  expect(send.mock.calls[1][0].audio).toBeDefined();
  const done = capture.stop();
  emit({
    serverContent: { inputTranscription: { text: 'Done', finished: true }, turnComplete: true },
  });
  await done;
  expect(stopTrack).toHaveBeenCalledOnce();
});

it('limits JPEGs to one per second, preserves aspect ratio and closes the camera on abort', async () => {
  vi.useFakeTimers();
  const video = { videoWidth: 1920, videoHeight: 1080, readyState: 3, play: vi.fn() };
  const canvas = {
    getContext: () => ({ drawImage: vi.fn() }),
    toDataURL: () => 'data:image/jpeg;base64,AA==',
  };
  Object.assign(document, { createElement: (tag: string) => (tag === 'canvas' ? canvas : video) });
  getMedia.mockResolvedValueOnce({ ...stream, getVideoTracks: () => [{}] });
  const controller = new AbortController();
  await startCamera(controller.signal, send, options.onError);
  expect(canvas).toMatchObject({ width: 640, height: 360 });
  expect(send).toHaveBeenCalledWith('AA==');
  vi.advanceTimersByTime(1999);
  expect(send).toHaveBeenCalledTimes(2);
  controller.abort();
  vi.advanceTimersByTime(3000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(stopTrack).toHaveBeenCalledOnce();
});
