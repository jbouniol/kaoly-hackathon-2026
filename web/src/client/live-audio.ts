import type { LiveServerMessage } from '@google/genai';
import { NOTE_SECONDS } from '../contracts/call';
import type { Usage } from '../contracts/http';
import {
  RATE,
  connectLive,
  microphone,
  playback,
  post,
  shareCamera,
  takeAudio,
  type LiveChannel,
} from './media';

type CaptureOptions = {
  jobId: string;
  camera: boolean;
  voice?: boolean;
  transcribe?: boolean;
  silent?: boolean;
  signal?: AbortSignal;
  onText: (text: string) => void;
  onLevel: (level: number) => void;
  onError: (message: string) => void;
  onUsage?: (usage: Usage) => void;
};

const MAX_SECONDS = NOTE_SECONDS;
const MAX_BYTES = MAX_SECONDS * RATE * 2;
const UNAVAILABLE = 'Dictation unavailable. You can type your note.';
const CANCELLED = 'Dictation interrupted.';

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

export async function openCapture(options: CaptureOptions): Promise<{ stop: () => Promise<void> }> {
  if (options.signal?.aborted || document.hidden) throw new Error(CANCELLED);
  if (options.voice === false && options.transcribe !== true) throw new Error(UNAVAILABLE);
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    throw new Error('Microphone unavailable. You can type your note.');
  }
  const lifetime = new AbortController();
  const input = new AbortController();
  const camera = new AbortController();
  const { signal } = lifetime;
  const frames: ArrayBuffer[] = [];
  let bytes = 0;
  let allowed = options.transcribe === true;
  let cameraRequested = options.camera && options.voice !== false;
  let session: LiveChannel | undefined;
  let context: AudioContext;
  let player: ReturnType<typeof playback>;
  let limit: ReturnType<typeof setTimeout>;
  let ending: Promise<void> | undefined;
  let transcript = '';
  let inputFinished = false;
  let turnFinished = false;
  let complete: (success: boolean) => void;
  const turn = new Promise<boolean>((resolve) => {
    complete = resolve;
  });

  function releaseInput() {
    if (input.signal.aborted) return;
    clearTimeout(limit);
    input.abort();
    camera.abort();
    options.onLevel(0);
  }

  function disconnect() {
    const current = session;
    session = undefined;
    camera.abort();
    current?.close(signal.aborted ? undefined : options.onUsage);
    complete(false);
  }

  function cancel() {
    if (signal.aborted) return;
    lifetime.abort();
    releaseInput();
    disconnect();
    player?.clear();
    frames.length = 0;
    if (context && context.state !== 'closed') void context.close();
  }

  function fail() {
    if (signal.aborted) return;
    cancel();
    options.onError(
      transcript.trim() ? 'Incomplete dictation. Check the end of your note.' : UNAVAILABLE,
    );
  }

  function cameraUnavailable() {
    if (input.signal.aborted || !cameraRequested) return;
    cameraRequested = false;
    options.onError('Camera unavailable. You can keep dictating without video.');
  }

  function lost() {
    if (!session) return;
    disconnect();
    if (allowed) cameraUnavailable();
    else if (!input.signal.aborted) fail();
  }

  function receive(message: LiveServerMessage) {
    if (!session || signal.aborted) return;
    const content = message.serverContent;
    const transcription = content?.inputTranscription;
    if (transcription) inputFinished = transcription.finished === true;
    if (transcription?.text) {
      transcript += transcription.text;
      options.onText(transcript.trim());
    }
    if (!options.silent) {
      if (content?.interrupted) player.clear();
      else player.play(message);
    }
    // The model turn and input transcription finish independently, in either order.
    if (content?.turnComplete && input.signal.aborted) turnFinished = true;
    if (options.silent && inputFinished && input.signal.aborted && transcript.trim()) {
      complete(true);
    } else if (turnFinished && inputFinished) {
      complete(true);
    }
    if (message.goAway) lost();
  }

  async function connect() {
    session = await connectLive({ jobId: options.jobId }, signal, receive, lost, (available) => {
      allowed = options.transcribe !== false && available;
    });
    if (signal.aborted) return disconnect();
    session.send({ activityStart: {} });
  }

  async function finish() {
    releaseInput();
    let completed = false;
    try {
      if (session) {
        try {
          session.send({ activityEnd: {} });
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
      if (!transcript.trim()) options.onError('No speech detected. Try again or type your note.');
    } catch {
      fail();
    } finally {
      frames.length = 0;
      if (!options.silent && !signal.aborted && player.remaining())
        setTimeout(cancel, player.remaining() + 50);
      else cancel();
    }
  }

  function stop() {
    if (signal.aborted) return Promise.resolve();
    return (ending ??= finish());
  }

  takeAudio(signal, cancel);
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
  let error = 'Microphone unavailable. Allow microphone access or type your note.';
  try {
    context = new AudioContext();
    player = playback(context);
    const mic = await microphone(context, input.signal, fail);
    signal.throwIfAborted();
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
    mic.start((data) => {
      const remaining = MAX_BYTES - bytes;
      const pcm = data.pcm.byteLength > remaining ? data.pcm.slice(0, remaining) : data.pcm;
      if (allowed) frames.push(pcm);
      bytes += pcm.byteLength;
      options.onLevel(data.level);
      if (session) {
        try {
          session.audio(pcm);
        } catch {
          lost();
        }
      }
      if (bytes >= MAX_BYTES) void stop();
    });
    limit = setTimeout(stop, MAX_SECONDS * 1000);
    if (session && cameraRequested) shareCamera(camera.signal, session, cameraUnavailable);
    return { stop };
  } catch {
    if (signal.aborted) throw new Error(CANCELLED);
    cancel();
    throw new Error(error);
  }
}
