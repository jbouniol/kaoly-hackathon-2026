import type { LiveServerMessage, Session } from '@google/genai';
import type { Meta, Usage } from '../contracts/http';

type CaptureOptions = {
  jobId: string;
  camera: boolean;
  voice?: boolean;
  transcribe?: boolean;
  signal?: AbortSignal;
  onText: (text: string) => void;
  onLevel: (level: number) => void;
  onError: (message: string) => void;
  onUsage?: (usage: Usage) => void;
};

type Token = { token: string; model: string; protocol: 'v1beta'; expiresAt: string };
const RATE = 16_000;
const MAX_SECONDS = 45;
const MAX_BYTES = MAX_SECONDS * RATE * 2;
const UNAVAILABLE = 'Dictée indisponible. Vous pouvez saisir votre note.';
const CANCELLED = 'Dictée interrompue.';
let cancelActive: (() => void) | undefined;

// Unlike the JSON client, audio needs multipart bodies and capabilities even on failure.
async function post<T>(path: string, body: FormData | object, signal?: AbortSignal) {
  const headers = new Headers({ 'Idempotency-Key': crypto.randomUUID() });
  if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const timeout = AbortSignal.timeout(body instanceof FormData ? 20_000 : 6000);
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
  const result: { data?: T; meta?: Meta } = await response.json();
  return { data: response.ok ? result.data : undefined, meta: result.meta };
}

// Permissions and SDK setup have no native signal. Reject promptly, then release any late grant.
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error(CANCELLED));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function wave(frames: ArrayBuffer[], bytes: number) {
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, bytes + 36, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, RATE, true);
  header.setUint32(28, RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, bytes, true);
  return new File([header.buffer, ...frames], 'note.wav', { type: 'audio/wav' });
}

function playback(context: AudioContext) {
  let next = 0;
  const sources = new Set<AudioBufferSourceNode>();
  function clear() {
    for (const source of sources) source.stop();
    sources.clear();
    next = 0;
  }
  function enqueue(data: string) {
    const raw = atob(data);
    const pcm = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
    const buffer = context.createBuffer(1, pcm.byteLength / 2, 24_000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => sources.delete(source);
    sources.add(source);
    next = Math.max(next, context.currentTime);
    source.start(next);
    next += buffer.duration;
  }
  return { clear, enqueue, remaining: () => Math.max(0, next - context.currentTime) * 1000 };
}

export async function openCapture(options: CaptureOptions): Promise<{ stop: () => Promise<void> }> {
  cancelActive?.();
  if (options.signal?.aborted || document.hidden) throw new Error(CANCELLED);
  if (options.voice === false && options.transcribe !== true) throw new Error(UNAVAILABLE);
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new Error('Micro indisponible. Vous pouvez saisir votre note.');
  }
  const lifetime = new AbortController();
  const input = new AbortController();
  const camera = new AbortController();
  const { signal } = lifetime;
  const frames: ArrayBuffer[] = [];
  let bytes = 0;
  let allowed = options.transcribe === true;
  let cameraRequested = options.camera && options.voice !== false;
  let microphone: MediaStream | undefined;
  let worklet: AudioWorkletNode | undefined;
  let session: Session | undefined;
  let context: AudioContext;
  let player: ReturnType<typeof playback>;
  let limit: ReturnType<typeof setTimeout>;
  let ending: Promise<void> | undefined;
  let transcript = '';
  let inputFinished = false;
  let turnFinished = false;
  let requestId: string | undefined;
  let sent = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let complete: (success: boolean) => void;
  const turn = new Promise<boolean>((resolve) => {
    complete = resolve;
  });

  function releaseInput() {
    if (input.signal.aborted) return;
    clearTimeout(limit);
    input.abort();
    camera.abort();
    worklet?.port.close();
    worklet?.disconnect();
    microphone?.getTracks().forEach((track) => track.stop());
    options.onLevel(0);
  }

  function disconnect() {
    const current = session;
    session = undefined;
    camera.abort();
    current?.close();
    complete(false);
    if (!requestId) return;
    const report = {
      requestId,
      inputTokens,
      outputTokens,
      seconds: sent ? sent / (RATE * 2) : null,
    };
    requestId = undefined;
    // A completed note may unmount the controls before its usage receipt arrives.
    const onUsage = signal.aborted ? undefined : options.onUsage;
    void post<{ usage: Usage }>('/api/live/usage', report)
      .then(({ data }) => {
        if (data?.usage) onUsage?.(data.usage);
      })
      .catch(() => {
        /* Missing telemetry must not discard a valid note. */
      });
  }

  function cancel() {
    if (signal.aborted) return;
    lifetime.abort();
    releaseInput();
    disconnect();
    player?.clear();
    frames.length = 0;
    if (context && context.state !== 'closed') void context.close();
    if (cancelActive === cancel) cancelActive = undefined;
  }

  function fail() {
    if (signal.aborted) return;
    cancel();
    options.onError(
      transcript.trim() ? 'Dictée incomplète. Vérifiez la fin de votre note.' : UNAVAILABLE,
    );
  }

  function cameraUnavailable() {
    if (input.signal.aborted || !cameraRequested) return;
    cameraRequested = false;
    options.onError('Caméra indisponible. La dictée continue sans image.');
  }

  function lost() {
    if (!session) return;
    disconnect();
    if (allowed) cameraUnavailable();
    else if (!input.signal.aborted) fail();
  }

  function receive(message: LiveServerMessage) {
    if (!session || signal.aborted) return;
    const { serverContent: content, usageMetadata: usage } = message;
    inputTokens = usage?.promptTokenCount ?? inputTokens;
    outputTokens = usage?.responseTokenCount ?? outputTokens;
    const transcription = content?.inputTranscription;
    if (transcription) inputFinished = transcription.finished === true;
    if (transcription?.text) {
      transcript += transcription.text;
      options.onText(transcript.trim());
    }
    if (content?.interrupted) player.clear();
    else {
      for (const { inlineData } of content?.modelTurn?.parts ?? []) {
        if (inlineData?.data && inlineData.mimeType?.startsWith('audio/pcm')) {
          player.enqueue(inlineData.data);
        }
      }
    }
    // The model turn and input transcription finish independently, in either order.
    if (content?.turnComplete && input.signal.aborted) turnFinished = true;
    if (turnFinished && inputFinished) complete(true);
    if (message.goAway) lost();
  }

  async function connect() {
    const { data, meta } = await post<Token>('/api/live/token', { jobId: options.jobId }, signal);
    if (meta?.capabilities)
      allowed = options.transcribe !== false && meta.capabilities.transcribe === true;
    if (
      !data?.token?.startsWith('auth_tokens/') ||
      data.token === 'auth_tokens/' ||
      !data.model ||
      meta?.capabilities?.voice === false ||
      data.protocol !== 'v1beta' ||
      !(Date.parse(data.expiresAt) > Date.now()) ||
      !meta?.requestId
    )
      throw new Error(UNAVAILABLE);
    const setup = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    const { GoogleGenAI } = await abortable(import('@google/genai'), setup);
    setup.throwIfAborted();
    const ai = new GoogleGenAI({ apiKey: data.token, httpOptions: { apiVersion: data.protocol } });
    const pending = ai.live.connect({
      model: data.model,
      callbacks: {
        onmessage: receive,
        onerror: lost,
        onclose: lost,
      },
    });
    await abortable(
      pending.then((connected) => {
        if (setup.aborted) return connected.close();
        session = connected;
        requestId = meta.requestId;
        session.sendRealtimeInput({ activityStart: {} });
      }),
      setup,
    );
  }

  async function finish() {
    releaseInput();
    let completed = false;
    try {
      if (session) {
        try {
          session.sendRealtimeInput({ activityEnd: {} });
        } catch {
          lost();
        }
        const timeout = setTimeout(() => complete(false), 7000);
        completed = await turn;
        clearTimeout(timeout);
        disconnect();
      }
      if (signal.aborted) return;
      // A dropped Live stream may have transcribed only the beginning of the note.
      if ((!completed || !transcript.trim()) && allowed && bytes) {
        const form = new FormData();
        form.set('jobId', options.jobId);
        form.set('audio', wave(frames, bytes));
        const { data } = await post<{ text: string; usage: Usage }>(
          '/api/transcribe',
          form,
          signal,
        );
        if (signal.aborted) return;
        if (!data) return fail();
        if (data.usage) options.onUsage?.(data.usage);
        if (!data.text.trim() && transcript.trim()) return fail();
        transcript = data.text.trim();
        if (transcript) options.onText(transcript);
      } else if (!completed && (bytes || transcript.trim())) return fail();
      if (!transcript.trim())
        options.onError('Aucune parole reconnue. Réessayez ou saisissez votre note.');
    } catch {
      fail();
    } finally {
      frames.length = 0;
      if (!signal.aborted && player.remaining()) setTimeout(cancel, player.remaining() + 50);
      else cancel();
    }
  }

  function stop() {
    if (signal.aborted) return Promise.resolve();
    return (ending ??= finish());
  }

  cancelActive = cancel;
  options.signal?.addEventListener('abort', cancel, { once: true, signal });
  window.addEventListener('pagehide', cancel, { signal });
  window.addEventListener('popstate', cancel, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) cancel();
    },
    { signal },
  );
  let error = 'Micro indisponible. Autorisez son accès ou saisissez votre note.';
  try {
    context = new AudioContext();
    player = playback(context);
    const setup = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    await abortable(
      Promise.all([
        context.resume(),
        context.audioWorklet.addModule('/audio/pcm-worklet.js'),
        navigator.mediaDevices
          .getUserMedia({ audio: { channelCount: 1, echoCancellation: true }, video: false })
          .then((stream) => {
            if (setup.aborted) return stream.getTracks().forEach((track) => track.stop());
            microphone = stream;
            stream.getAudioTracks()[0].addEventListener('ended', fail, { signal: input.signal });
          }),
      ]),
      setup,
    );
    signal.throwIfAborted();
    if (!microphone) throw new Error(error);
    const source = context.createMediaStreamSource(microphone);
    error = UNAVAILABLE;
    if (options.voice !== false) {
      try {
        await connect();
      } catch {
        disconnect();
        if (!allowed) throw new Error(UNAVAILABLE);
        cameraUnavailable();
      }
    }
    signal.throwIfAborted();
    worklet = new AudioWorkletNode(context, 'pcm-input', {
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    worklet.onprocessorerror = fail;
    worklet.port.onmessage = ({ data }: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      if (input.signal.aborted) return;
      const remaining = MAX_BYTES - bytes;
      const pcm = data.pcm.byteLength > remaining ? data.pcm.slice(0, remaining) : data.pcm;
      if (allowed) frames.push(pcm);
      bytes += pcm.byteLength;
      options.onLevel(data.level);
      if (session) {
        try {
          const encoded = btoa(String.fromCharCode(...new Uint8Array(pcm)));
          session.sendRealtimeInput({ audio: { data: encoded, mimeType: 'audio/pcm;rate=16000' } });
          sent += pcm.byteLength;
        } catch {
          lost();
        }
      }
      if (bytes >= MAX_BYTES) void stop();
    };
    source.connect(worklet).connect(context.destination);
    limit = setTimeout(stop, MAX_SECONDS * 1000);
    if (session && cameraRequested) {
      void import('./camera')
        .then(({ startCamera }) =>
          startCamera(
            camera.signal,
            (jpeg) => {
              session?.sendRealtimeInput({ video: { data: jpeg, mimeType: 'image/jpeg' } });
            },
            cameraUnavailable,
          ),
        )
        .catch(cameraUnavailable);
    }
    return { stop };
  } catch {
    if (signal.aborted) throw new Error(CANCELLED);
    cancel();
    throw new Error(error);
  }
}
