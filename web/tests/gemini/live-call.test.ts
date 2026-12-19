import type {
  LiveCallbacks,
  LiveConnectParameters,
  LiveServerMessage,
  Session,
} from '@google/genai';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openLiveCall } from '@/client/live-call';
import { CALL_SECONDS, MAX_QUESTION_LENGTH } from '@/contracts/call';

const sdk = vi.hoisted(() => ({ init: vi.fn(), connect: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    live = { connect: sdk.connect };
    constructor(config: unknown) {
      sdk.init(config);
    }
  },
}));

const send = vi.fn<Session['sendRealtimeInput']>();
const session = { setupComplete: {}, sendRealtimeInput: send, close: vi.fn() };
const token = {
  token: 'auth_tokens/test',
  model: 'test',
  protocol: 'v1beta',
  expiresAt: '2099-01-01T00:00:00Z',
};
const meta = { requestId: crypto.randomUUID(), capabilities: { voice: true, transcribe: true } };
const post = vi.fn<typeof fetch>();
const getMedia = vi.fn();
const mic = Object.assign(new EventTarget(), { enabled: true, stop: vi.fn() });
const camera = Object.assign(new EventTarget(), { stop: vi.fn() });
const closeContext = vi.fn();
const start = vi.fn();
const stop = vi.fn();
const gainNodes: {
  gain: {
    value: number;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}[] = [];
const createBuffer = vi.fn((channels: number, length: number, rate: number) => ({
  duration: length / rate,
  getChannelData: () => new Float32Array(length),
}));
const events = {
  jobId: 'PLAN-2026-0001',
  onLine: vi.fn(),
  onPhase: vi.fn(),
  onEnd: vi.fn(),
  onLevel: vi.fn(),
  onNotice: vi.fn(),
  onUsage: vi.fn(),
  onLocale: vi.fn(),
  onCamera: vi.fn(),
};
let controller: AbortController;
let callbacks: LiveCallbacks;
let frame: (event: { data: { level: number; pcm: ArrayBuffer } }) => void;
const open = () => openLiveCall({ ...events, signal: controller.signal });
const emit = (message: Partial<LiveServerMessage>) =>
  callbacks.onmessage(message as LiveServerMessage);
const audio = { inlineData: { data: btoa('\0'.repeat(4800)), mimeType: 'audio/pcm;rate=24000' } };
const play = () => emit({ serverContent: { modelTurn: { parts: [audio, audio] } } });
const speak = (level = 0.01) =>
  frame({ data: { level, pcm: new Int16Array(320).fill(Math.round(level * 32767)).buffer } });

beforeEach(() => {
  vi.resetAllMocks();
  gainNodes.length = 0;
  controller = new AbortController();
  mic.enabled = true;
  getMedia.mockImplementation(async ({ video }) =>
    video
      ? { getTracks: () => [camera], getVideoTracks: () => [camera] }
      : { getTracks: () => [mic], getAudioTracks: () => [mic] },
  );
  sdk.connect.mockImplementation(async (params: LiveConnectParameters) => {
    callbacks = params.callbacks;
    return session;
  });
  post
    .mockResolvedValueOnce(Response.json({ data: token, meta }))
    .mockResolvedValueOnce(Response.json({ data: { usage: { id: meta.requestId } }, meta }));
  vi.stubGlobal('fetch', post);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: getMedia } });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      hidden: false,
      createElement: (tag: string) =>
        tag === 'video'
          ? { videoWidth: 640, videoHeight: 480, readyState: 3, play: vi.fn() }
          : {
              getContext: () => ({ drawImage: vi.fn() }),
              toDataURL: () => 'data:image/jpeg;base64,AA==',
            },
    }),
  );
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      audioWorklet = { addModule: vi.fn() };
      resume = vi.fn();
      close = closeContext;
      createBuffer = createBuffer;
      createGain = () => {
        const node = {
          gain: {
            value: 1,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        gainNodes.push(node);
        return node;
      };
      createBufferSource = () => ({ start, stop, connect: vi.fn(), disconnect: vi.fn() });
      createMediaStreamSource = () => ({ connect: (node: unknown) => node, disconnect: vi.fn() });
    },
  );
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = {
        close: vi.fn(),
        set onmessage(handler: typeof frame) {
          frame = handler;
        },
      };
      connect() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  controller.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const [path] of post.mock.calls)
    expect(['/api/live/token', '/api/live/usage']).toContain(path);
  for (const [packet] of send.mock.calls) {
    expect(packet).not.toHaveProperty('activityStart');
    expect(packet).not.toHaveProperty('activityEnd');
  }
});

it('greets only after setup, then keeps the same full-duplex session across turns', async () => {
  const setup = Promise.withResolvers<typeof session>();
  sdk.connect.mockImplementationOnce((params: LiveConnectParameters) => {
    callbacks = params.callbacks;
    callbacks.onopen?.();
    return setup.promise;
  });
  const opening = open();
  await vi.waitFor(() => expect(sdk.connect).toHaveBeenCalledOnce());
  expect(send).not.toHaveBeenCalled();
  setup.resolve(session);
  const call = await opening;
  expect(sdk.init).toHaveBeenCalledWith({
    apiKey: token.token,
    httpOptions: { apiVersion: 'v1beta' },
  });
  expect(post.mock.calls[0][0]).toBe('/api/live/token');
  expect(JSON.parse(String(post.mock.calls[0][1]?.body))).toEqual({
    jobId: events.jobId,
    mode: 'call',
  });
  expect(send).toHaveBeenCalledWith({
    text: expect.stringMatching(/hello|greet|english|priority|start|question/i),
  });
  expect(getMedia.mock.calls[0][0].audio).toMatchObject({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  });
  // Master playback gain starts at 1; microphone sink gain stays muted at 0 to prevent loopback.
  expect(gainNodes[0]?.gain.value).toBe(1);
  expect(gainNodes[1]?.gain.value).toBe(0);
  play();
  expect(createBuffer).toHaveBeenCalledWith(1, 2400, 24_000);
  expect(start.mock.calls[0][0]).toBeCloseTo(0.18, 5);
  expect(start.mock.calls[1][0]).toBeCloseTo(0.28, 5);
  expect(events.onPhase).toHaveBeenCalledWith('speaking');
  speak();
  expect(events.onLevel).toHaveBeenCalledWith(0.01);
  expect(send).toHaveBeenLastCalledWith({
    audio: { data: expect.any(String), mimeType: 'audio/pcm;rate=16000' },
  });
  expect(atob(send.mock.calls.at(-1)![0].audio!.data!).length).toBe(640);
  emit({ serverContent: { outputTranscription: { text: 'The board' } } });
  emit({
    serverContent: { outputTranscription: { text: '?', finished: true }, turnComplete: true },
  });
  emit({ serverContent: { inputTranscription: { text: 'Board' } } });
  emit({ serverContent: { inputTranscription: { text: ' not installed', finished: true } } });
  emit({
    serverContent: { outputTranscription: { text: 'Got it', finished: true }, turnComplete: true },
  });
  expect(events.onLine.mock.calls).toEqual([
    ['guide', 'The board', false],
    ['guide', 'The board?', true],
    ['user', 'Board', false],
    ['user', 'Board not installed', true],
    ['guide', 'Got it', true],
  ]);
  expect(session.close).not.toHaveBeenCalled();
  expect(sdk.connect).toHaveBeenCalledOnce();
  call.hangup();
});

it('releases the microphone on setup cancellation and closes a late session without greeting', async () => {
  const setup = Promise.withResolvers<typeof session>();
  sdk.connect.mockReturnValueOnce(setup.promise);
  const opening = open();
  await vi.waitFor(() => expect(sdk.connect).toHaveBeenCalledOnce());
  controller.abort();
  await expect(opening).rejects.toThrow('Call canceled');
  expect(mic.stop).toHaveBeenCalledOnce();
  expect(closeContext).toHaveBeenCalledOnce();
  setup.resolve(session);
  await setup.promise;
  expect(session.close).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  expect(events.onPhase).not.toHaveBeenCalled();
});

it('rejects a session without setupComplete before emitting text or audio', async () => {
  sdk.connect.mockResolvedValueOnce({ ...session, setupComplete: undefined });
  await expect(open()).rejects.toThrow('Connection lost');
  expect(mic.stop).toHaveBeenCalledOnce();
  expect(closeContext).toHaveBeenCalledOnce();
  expect(session.close).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
});

it.each(['server', 'interrupt'])(
  'flushes playing and queued audio on %s without cutting input',
  async (reason) => {
    const call = await open();
    speak();
    play();
    expect(start).toHaveBeenCalledTimes(2);
    if (reason === 'server') emit({ serverContent: { interrupted: true } });
    else call.interrupt();
    expect(stop).toHaveBeenCalledTimes(2);
    play();
    emit({ serverContent: { outputTranscription: { text: 'Late', finished: true } } });
    expect(events.onLine).not.toHaveBeenCalledWith('guide', 'Late', true);
    expect(start).toHaveBeenCalledTimes(2);
    speak();
    expect(send.mock.calls.at(-1)![0].audio).toBeDefined();
    expect(mic.enabled).toBe(true);
    emit({ serverContent: { turnComplete: true } });
    play();
    expect(start).toHaveBeenCalledTimes(4);
  },
);

it('never drops playback on a local mic spike, soft-ducks on sustained loud speech and restores', async () => {
  vi.useFakeTimers();
  await open();
  play();
  // Hair-trigger 0.035 RMS noise burst must never stop playback, duck, or leak echo to server VAD.
  for (let i = 0; i < 6; i++) speak(0.035);
  expect(stop).not.toHaveBeenCalled();
  const gatedBytes = atob(send.mock.calls.at(-1)![0].audio!.data!);
  expect(gatedBytes).toBe('\0'.repeat(640));
  // Inside the 400 ms grace period, even loud speech does not duck yet.
  for (let i = 0; i < 15; i++) speak(0.4);
  expect(gainNodes[0].gain.linearRampToValueAtTime).not.toHaveBeenCalled();
  // Past the grace period, >= 260 ms (13 frames of 20 ms) of loud speech forwards real PCM and soft-ducks to 0.15.
  vi.advanceTimersByTime(450);
  for (let i = 0; i < 13; i++) speak(0.4);
  expect(atob(send.mock.calls.at(-1)![0].audio!.data!)).not.toBe('\0'.repeat(640));
  expect(stop).not.toHaveBeenCalled();
  expect(gainNodes[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
    0.15,
    expect.any(Number),
  );
  // Without a server interruption, playback gain restores to 1 after 650 ms.
  vi.advanceTimersByTime(650);
  expect(gainNodes[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, expect.any(Number));
  // Incoming audio is still accepted without being swallowed.
  play();
  expect(start).toHaveBeenCalledTimes(4);
});

it('auto-clears local discard after 1500 ms if the server never emits turnComplete', async () => {
  vi.useFakeTimers();
  const call = await open();
  play();
  call.interrupt();
  play();
  expect(start).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1500);
  play();
  expect(start).toHaveBeenCalledTimes(4);
});

it('clears local audio on ask() without swallowing the reply', async () => {
  const call = await open();
  play();
  const question = 'Which part should I check?';
  call.ask(question);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(events.onLine).toHaveBeenCalledWith('user', question, true);
  expect(send).toHaveBeenCalledWith({ text: question });
  play();
  emit({ serverContent: { outputTranscription: { text: 'Check the board.', finished: true } } });
  expect(start).toHaveBeenCalledTimes(4);
  expect(events.onLine).toHaveBeenCalledWith('guide', 'Check the board.', true);
});

it('rejects questions longer than MAX_QUESTION_LENGTH', async () => {
  const call = await open();
  send.mockClear();
  call.ask('a'.repeat(MAX_QUESTION_LENGTH + 1));
  expect(send).not.toHaveBeenCalled();
  expect(events.onNotice).toHaveBeenCalledWith(
    expect.stringContaining(String(MAX_QUESTION_LENGTH)),
  );
});

it('can interrupt the next spoken question before the first response audio arrives', async () => {
  const call = await open();
  emit({ serverContent: { turnComplete: true } });
  emit({ serverContent: { inputTranscription: { text: 'Which part?', finished: true } } });
  expect(events.onPhase).toHaveBeenLastCalledWith('thinking');
  call.interrupt();
  expect(events.onPhase).toHaveBeenLastCalledWith('listening');
  play();
  emit({ serverContent: { waitingForInput: true } });
  play();
  emit({
    serverContent: {
      outputTranscription: { text: 'Interrupted reply', finished: true },
      turnComplete: true,
    },
  });
  expect(start).not.toHaveBeenCalled();
  expect(events.onLine.mock.calls).toEqual([['user', 'Which part?', true]]);
  emit({ serverContent: { inputTranscription: { text: 'What about stock?', finished: true } } });
  play();
  expect(start).toHaveBeenCalledTimes(2);
  expect(events.onPhase).toHaveBeenLastCalledWith('speaking');
});

it('starts the camera synchronously before awaiting and syncs EN/FR locale from transcripts', async () => {
  const opening = openLiveCall({ ...events, camera: true, signal: controller.signal });
  // Camera getUserMedia fires synchronously before any await.
  expect(getMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  const call = await opening;
  await vi.waitFor(() => expect(events.onCamera).toHaveBeenCalled());
  emit({
    serverContent: { inputTranscription: { text: 'Bonjour, où est la pièce ?', finished: true } },
  });
  expect(events.onLocale).toHaveBeenLastCalledWith('fr');
  emit({
    serverContent: { outputTranscription: { text: 'Hello, check the board.', finished: true } },
  });
  expect(events.onLocale).toHaveBeenLastCalledWith('en');
  call.hangup();
  expect(camera.stop).toHaveBeenCalledOnce();
});

it('sends a silent keepalive frame every 90 s while muted and clears it on unmute', async () => {
  vi.useFakeTimers();
  const call = await open();
  send.mockClear();
  call.mute(true);
  expect(send).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(90_000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(atob(send.mock.calls[1][0].audio!.data!).length).toBe(640);
  call.mute(false);
  send.mockClear();
  vi.advanceTimersByTime(120_000);
  expect(send).not.toHaveBeenCalled();
  call.hangup();
});

it('disables the microphone, sends one stream end and resumes without reconnecting', async () => {
  const call = await open();
  speak();
  send.mockClear();
  call.mute(true);
  call.mute(true);
  expect(mic.enabled).toBe(false);
  speak();
  expect(send.mock.calls).toEqual([[{ audioStreamEnd: true }]]);
  call.mute(false);
  expect(mic.enabled).toBe(true);
  speak();
  expect(send.mock.calls.at(-1)![0].audio).toBeDefined();
  expect(sdk.connect).toHaveBeenCalledOnce();
});

it('sends at most one JPEG per second only between camera opt-in and opt-out', async () => {
  const call = await open();
  expect(getMedia).toHaveBeenCalledOnce();
  vi.useFakeTimers();
  call.camera(true);
  // getUserMedia must fire synchronously inside the tap handler to keep the user gesture.
  expect(getMedia).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(0);
  const videos = () => send.mock.calls.filter(([packet]) => packet.video);
  expect(videos()).toEqual([[{ video: { data: 'AA==', mimeType: 'image/jpeg' } }]]);
  expect(events.onCamera).toHaveBeenCalledWith(
    expect.objectContaining({ getTracks: expect.any(Function) }),
  );
  vi.advanceTimersByTime(1999);
  expect(videos()).toHaveLength(2);
  call.camera(false);
  expect(camera.stop).toHaveBeenCalledOnce();
  expect(events.onCamera).toHaveBeenLastCalledWith(null);
  vi.advanceTimersByTime(2000);
  expect(videos()).toHaveLength(2);
  expect(mic.stop).not.toHaveBeenCalled();
});

it('reports a specific notice when camera access is denied without ending the call', async () => {
  const call = await open();
  getMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
  call.camera(true);
  await vi.waitFor(() =>
    expect(events.onNotice).toHaveBeenCalledWith(
      expect.stringMatching(/camera access was denied/i),
    ),
  );
  expect(events.onEnd).not.toHaveBeenCalled();
  expect(mic.stop).not.toHaveBeenCalled();
  call.hangup();
});

it('closes once, reports latest counts without summing, ignores late input and output', async () => {
  const call = await open();
  speak();
  emit({ usageMetadata: { promptTokenCount: 10, responseTokenCount: 2 } });
  emit({ usageMetadata: { promptTokenCount: 15, responseTokenCount: 3 } });
  call.hangup();
  call.hangup();
  expect(events.onEnd.mock.calls).toEqual([['hangup']]);
  expect(session.close).toHaveBeenCalledOnce();
  expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/live/token', '/api/live/usage']);
  expect(session.close.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[1]);
  expect(JSON.parse(String(post.mock.calls[1][1]?.body))).toMatchObject({
    requestId: meta.requestId,
    inputTokens: 15,
    outputTokens: 3,
    cachedTokens: null,
    seconds: 0.02,
    jobId: events.jobId,
    latencyMs: expect.any(Number),
    summary: 'Live voice call · 0 s',
  });
  const count = send.mock.calls.length;
  speak();
  play();
  emit({ serverContent: { inputTranscription: { text: 'Late', finished: true } } });
  call.ask('Again?');
  expect(send).toHaveBeenCalledTimes(count);
  expect(start).not.toHaveBeenCalled();
  expect(events.onLine).not.toHaveBeenCalled();
});

it.each(['abort', 'error', 'goAway', 'hidden', 'timeout'])(
  'releases every resource on %s',
  async (reason) => {
    if (reason === 'timeout') vi.useFakeTimers();
    const call = await open();
    play();
    if (reason === 'abort') controller.abort();
    if (reason === 'error') callbacks.onerror?.(new Event('error') as ErrorEvent);
    if (reason === 'goAway') emit({ goAway: {} });
    if (reason === 'hidden') {
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }
    if (reason === 'timeout') vi.advanceTimersByTime(CALL_SECONDS * 1000);
    expect(mic.stop).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(closeContext).toHaveBeenCalledOnce();
    expect(session.close).toHaveBeenCalledOnce();
    if (reason === 'abort') expect(events.onEnd).not.toHaveBeenCalled();
    else
      expect(events.onEnd.mock.calls).toEqual([
        [reason === 'error' || reason === 'goAway' ? 'connection' : reason],
      ]);
    call.hangup();
    expect(post.mock.calls.map(([path]) => path)).toEqual(['/api/live/token', '/api/live/usage']);
  },
);

it('fails closed on microphone denial without a note fallback or an ingest', async () => {
  getMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
  await expect(open()).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  expect(closeContext).toHaveBeenCalledOnce();
});
