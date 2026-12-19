import type { LiveSendRealtimeInputParameters, LiveServerMessage } from '@google/genai';
import type { Meta, Usage } from '../contracts/http';
import { startCamera } from './camera';

export const RATE = 16_000;
const JITTER_BUFFER_S = 0.18;
type Frame = { pcm: ArrayBuffer; level: number };
type Compression = {
  rawChars: number;
  compressedChars: number;
  savedPct: number;
  method: string;
};
type Token = {
  token: string;
  model: string;
  protocol: 'v1beta';
  expiresAt: string;
  compression?: Compression | null;
};
type Receipt = (usage: Usage) => void;
let cancelActive: (() => void) | undefined;

// An ongoing call and a recorded note must never share an open microphone.
export function takeAudio(signal: AbortSignal, cancel: () => void) {
  cancelActive?.();
  cancelActive = cancel;
  signal.addEventListener(
    'abort',
    () => {
      if (cancelActive === cancel) cancelActive = undefined;
    },
    { once: true },
  );
}

// Unlike the JSON client, audio needs multipart bodies and capabilities even on failure.
export async function post<T>(path: string, body: FormData | object, signal?: AbortSignal) {
  const headers = new Headers({ 'Idempotency-Key': crypto.randomUUID() });
  if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const timeout = AbortSignal.timeout(body instanceof FormData ? 28_000 : 16_000);
  const response = await fetch(path, {
    method: 'POST',
    headers,
    mode: 'same-origin',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    keepalive: !signal,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as { data?: T; meta?: Meta };
  return { data: response.ok ? result.data : undefined, meta: result.meta };
}

// Permission and socket setup have no native signal. Reject promptly and release any late grant.
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function microphone(context: AudioContext, signal: AbortSignal, fail: () => void) {
  const setup = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  let worklet: AudioWorkletNode | undefined;
  let sink: GainNode | undefined;
  const [stream] = await abortable(
    Promise.all([
      navigator.mediaDevices
        .getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        })
        .then((stream) => {
          const release = () => {
            worklet?.port.close();
            worklet?.disconnect();
            sink?.disconnect();
            stream.getTracks().forEach((track) => track?.stop());
          };
          if (setup.aborted) release();
          else {
            signal.addEventListener('abort', release, { once: true });
            stream.getAudioTracks()[0]?.addEventListener('ended', fail, { signal });
          }
          return stream;
        }),
      context.resume(),
      context.audioWorklet.addModule('/audio/pcm-worklet.js'),
    ]),
    setup,
  );
  setup.throwIfAborted();
  const source = context.createMediaStreamSource(stream);
  const track = stream.getAudioTracks()[0];
  return {
    mute(muted: boolean) {
      if (track) track.enabled = !muted;
    },
    start(receive: (frame: Frame) => void) {
      signal.throwIfAborted();
      worklet = new AudioWorkletNode(context, 'pcm-input', {
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      worklet.onprocessorerror = fail;
      worklet.port.onmessage = ({ data }: MessageEvent<Frame>) => {
        if (!signal.aborted && track?.enabled !== false) receive(data);
      };
      if (typeof context.createGain === 'function') {
        sink = context.createGain();
        sink.gain.value = 0;
        source.connect(worklet);
        worklet.connect(sink);
        sink.connect(context.destination);
      } else {
        source.connect(worklet);
        worklet.connect(context.destination);
      }
    },
  };
}

export function playback(context: AudioContext, drained?: () => void) {
  let next = 0;
  const sources = new Set<AudioBufferSourceNode>();
  const master = typeof context.createGain === 'function' ? context.createGain() : null;
  if (master) {
    master.gain.value = 1;
    master.connect(context.destination);
  }
  const destination: AudioNode = master ?? context.destination;

  function duck(value: number) {
    if (!master) return;
    const clamped = Math.max(0, Math.min(1, value));
    const now = context.currentTime ?? 0;
    if (
      typeof master.gain.cancelScheduledValues === 'function' &&
      typeof master.gain.setValueAtTime === 'function' &&
      typeof master.gain.linearRampToValueAtTime === 'function'
    ) {
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(clamped, now + 0.04);
    } else {
      master.gain.value = clamped;
    }
  }

  function clear() {
    for (const source of sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* Source may already have ended or stopped. */
      }
    }
    sources.clear();
    next = 0;
  }
  function enqueue(data: string) {
    const raw = atob(data);
    const pcm = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
    if (!pcm.byteLength || pcm.byteLength % 2) return;
    const buffer = context.createBuffer(1, pcm.byteLength / 2, 24_000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    source.onended = () => {
      if (sources.delete(source) && !sources.size) {
        next = 0;
        drained?.();
      }
    };
    const now = context.currentTime;
    next = next > now ? next : now + JITTER_BUFFER_S;
    source.start(next);
    sources.add(source);
    next += buffer.duration;
  }
  function play(message: LiveServerMessage) {
    for (const { inlineData } of message.serverContent?.modelTurn?.parts ?? []) {
      if (inlineData?.data && inlineData.mimeType?.startsWith('audio/pcm'))
        enqueue(inlineData.data);
    }
  }
  return {
    clear,
    play,
    duck,
    active: () => sources.size > 0,
    remaining: () => Math.max(0, next - context.currentTime) * 1000,
  };
}

export type LiveChannel = Awaited<ReturnType<typeof connectLive>>;

export async function connectLive(
  request: { jobId: string; mode?: 'call' },
  signal: AbortSignal,
  receive: (message: LiveServerMessage) => void,
  lost: () => void,
  allowNotes?: (available: boolean) => void,
) {
  const startedAt = Date.now();
  const sdkPromise = import('@google/genai');
  const [{ GoogleGenAI }, { data, meta }] = await Promise.all([
    abortable(sdkPromise, signal),
    post<Token>('/api/live/token', request, signal),
  ]);
  if (meta?.capabilities) allowNotes?.(meta.capabilities.transcribe === true);
  if (
    !data?.token?.startsWith('auth_tokens/') ||
    data.token === 'auth_tokens/' ||
    !data.model ||
    meta?.capabilities?.voice === false ||
    data.protocol !== 'v1beta' ||
    !(Date.parse(data.expiresAt) > Date.now()) ||
    !meta?.requestId
  )
    throw new Error('Connection unavailable.');
  const setup = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  setup.throwIfAborted();
  const ai = new GoogleGenAI({ apiKey: data.token, httpOptions: { apiVersion: data.protocol } });
  let closed = false;
  let bytes = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedTokens: number | null = null;
  const compression = data.compression ?? null;
  function disconnected() {
    if (!closed && !signal.aborted) lost();
  }
  function closedWith(event?: { code?: unknown }) {
    console.info('simply.live.closed', { code: event?.code });
    disconnected();
  }
  const pending = ai.live.connect({
    model: data.model,
    callbacks: {
      onmessage(message) {
        if (closed || signal.aborted) return;
        const usage = message.usageMetadata;
        inputTokens = usage?.promptTokenCount ?? inputTokens;
        outputTokens = usage?.responseTokenCount ?? outputTokens;
        const cached = (usage as { cachedContentTokenCount?: number } | undefined)
          ?.cachedContentTokenCount;
        if (typeof cached === 'number') cachedTokens = cached;
        receive(message);
      },
      onerror: (event) => closedWith(event as { code?: unknown } | undefined),
      onclose: (event) => closedWith(event as { code?: unknown } | undefined),
    },
  });
  const session = await abortable(pending, setup).catch((error: unknown) => {
    // The SDK may finish establishing a socket after the caller has left.
    if (setup.aborted)
      void pending.then(
        (late) => late.close(),
        () => undefined,
      );
    throw error;
  });
  if (setup.aborted || !session.setupComplete) {
    session.close();
    throw new Error('Connection lost.');
  }
  const latencyMs = Math.max(0, Math.round(Date.now() - startedAt));

  function send(input: LiveSendRealtimeInputParameters) {
    if (!closed && !signal.aborted) session.sendRealtimeInput(input);
  }
  return {
    send,
    audio(pcm: ArrayBuffer) {
      if (closed || signal.aborted) return;
      send({
        audio: {
          data: btoa(String.fromCharCode(...new Uint8Array(pcm))),
          mimeType: 'audio/pcm;rate=16000',
        },
      });
      bytes += pcm.byteLength;
    },
    close(onUsage?: Receipt) {
      if (closed) return;
      closed = true;
      session.close();
      const seconds = bytes ? bytes / (RATE * 2) : null;
      const report = {
        requestId: meta.requestId,
        inputTokens,
        outputTokens,
        cachedTokens,
        seconds,
        jobId: request.jobId,
        latencyMs,
        summary: `Live voice call · ${seconds === null ? 0 : Math.round(seconds)} s`,
        ...(compression
          ? {
              rawChars: compression.rawChars,
              compressedChars: compression.compressedChars,
              savedPct: compression.savedPct,
              compressionMethod: compression.method,
            }
          : {}),
      };
      // Receipts outlive the controls, but never include recordings or transcripts.
      void post<{ usage: Usage }>('/api/live/usage', report)
        .then(({ data }) => {
          if (data?.usage) onUsage?.(data.usage);
        })
        .catch(() => {
          /* Telemetry is best-effort. */
        });
    },
  };
}

export function shareCamera(
  signal: AbortSignal,
  channel: LiveChannel,
  unavailable: (reason: string) => void,
  onStream?: (stream: MediaStream | null) => void,
  streamPromise?: Promise<MediaStream>,
) {
  void startCamera(
    signal,
    (jpeg) => {
      if (!signal.aborted) channel.send({ video: { data: jpeg, mimeType: 'image/jpeg' } });
    },
    (reason) => {
      if (!signal.aborted) unavailable(reason);
    },
    onStream,
    streamPromise,
  );
}
