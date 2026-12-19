import type { LiveServerMessage, Transcription } from '@google/genai';
import {
  CALL_SECONDS,
  type CallEnd,
  type CallHandle,
  type CallPhase,
  type CallSpeaker,
  type LiveCallOptions,
} from '@/contracts/call';
import {
  connectLive,
  microphone,
  playback,
  RATE,
  shareCamera,
  takeAudio,
  type LiveChannel,
} from './media';

const greeting =
  'In one short sentence in English, tell me the priority for this job and suggest the best first check.';

// This detector only cuts local playback. Server VAD alone decides when an utterance ends.
function speechDetector() {
  let noise = 0.012;
  let voicedMs = 0;
  return (level: number, bytes: number, playing: boolean) => {
    const loud = level > Math.max(0.035, noise * 3);
    // Learn the background before playback, without tracking speech peaks as noise.
    if (!playing || !loud) noise += 0.05 * (Math.min(level, 0.06) - noise);
    voicedMs = playing && loud ? voicedMs + (bytes * 1000) / (RATE * 2) : 0;
    return voicedMs >= 80;
  };
}

export async function openLiveCall(options: LiveCallOptions): Promise<CallHandle> {
  if (options.signal.aborted || document.hidden) throw new Error('Call canceled.');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const partial = { user: '', guide: '' };
  const speaking = speechDetector();
  let context: AudioContext | undefined;
  let player: ReturnType<typeof playback>;
  let channel: LiveChannel | undefined;
  let camera: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout>;
  let phase: CallPhase | undefined;
  let ready = false;
  let muted = false;
  let activeTurn = false;
  let discard = false;
  let questionPending = false;

  function change(next: CallPhase) {
    if (signal.aborted || next === phase) return;
    phase = next;
    options.onPhase(next);
  }

  function line(speaker: CallSpeaker, update: Transcription) {
    if (signal.aborted) return;
    const value = partial[speaker] + (update.text ?? '');
    const final = update.finished === true;
    partial[speaker] = final ? '' : value;
    if (value.trim()) options.onLine(speaker, value.trim(), final);
  }

  function finish(reason: CallEnd) {
    if (signal.aborted) return;
    lifetime.abort();
    clearTimeout(deadline);
    camera?.abort();
    options.onCamera?.(null);
    player?.clear();
    channel?.close(options.onUsage);
    if (context && context.state !== 'closed') void context.close();
    partial.guide = partial.user = '';
    if (ready && !options.signal.aborted) {
      options.onLevel(0);
      options.onEnd(reason);
    }
  }

  function interrupt(server = false) {
    if (signal.aborted) return;
    // The server orders interrupted -> turnComplete. Ignore all remaining output
    // from that turn, not the microphone or the next utterance.
    if (activeTurn || server) discard = true;
    player.clear();
    line('guide', { finished: true });
    change('listening');
  }

  function receive(message: LiveServerMessage) {
    if (!channel || signal.aborted) return;
    if (message.goAway) return finish('connection');
    const content = message.serverContent;
    if (!content) return;
    if (content.interrupted) interrupt(true);
    if (content.inputTranscription) {
      if (content.inputTranscription.finished) {
        // A reply can be interrupted while it is still being prepared, before audio arrives.
        activeTurn = true;
        if (discard) questionPending = true;
      }
      line('user', content.inputTranscription);
      if (!player.active()) change(content.inputTranscription.finished ? 'thinking' : 'listening');
    }
    if (!discard && (content.modelTurn || content.outputTranscription)) {
      activeTurn = true;
      if (content.outputTranscription) line('guide', content.outputTranscription);
      try {
        player.play(message);
      } catch {
        return finish('connection');
      }
      if (player.active()) change('speaking');
    }
    if (content.turnComplete || (!discard && content.waitingForInput)) {
      if (!discard) line('guide', { finished: true });
      activeTurn = questionPending;
      questionPending = discard = false;
      if (!player.active()) change(activeTurn ? 'thinking' : 'listening');
    }
  }

  function setCamera(enabled: boolean) {
    if (signal.aborted || !channel || enabled === !!camera) return;
    if (!enabled) {
      camera?.abort();
      camera = undefined;
      options.onCamera?.(null);
      return;
    }
    const current = new AbortController();
    camera = current;
    shareCamera(
      current.signal,
      channel,
      (reason) => {
        if (current.signal.aborted) return;
        setCamera(false);
        options.onNotice(reason);
      },
      (stream) => {
        if (!current.signal.aborted) options.onCamera?.(stream);
      },
    );
  }

  const hangup = () => finish('hangup');
  const connectionLost = () => finish('connection');
  const hidden = () => finish('hidden');
  takeAudio(signal, hangup);
  options.signal.addEventListener('abort', hangup, { once: true, signal });
  window.addEventListener('pagehide', hidden, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) hidden();
    },
    { signal },
  );

  let failure: CallEnd = 'microphone';
  try {
    // Resume inside the user's gesture, before requesting the short-lived grant.
    context = new AudioContext();
    player = playback(context, () => {
      if (!activeTurn) change('listening');
    });
    const mic = await microphone(context, signal, () => finish('microphone'));
    signal.throwIfAborted();
    failure = 'connection';
    channel = await connectLive(
      { jobId: options.jobId, mode: 'call' },
      signal,
      receive,
      connectionLost,
    );
    if (signal.aborted) {
      channel.close();
      signal.throwIfAborted();
    }
    const connected = channel;
    failure = 'microphone';
    mic.start(({ pcm, level }) => {
      if (signal.aborted || muted) return;
      options.onLevel(level);
      if (speaking(level, pcm.byteLength, player.active())) interrupt();
      try {
        connected.audio(pcm);
      } catch {
        connectionLost();
      }
    });
    failure = 'connection';
    activeTurn = true;
    connected.send({ text: greeting });
    signal.throwIfAborted();
    ready = true;
    deadline = setTimeout(() => finish('timeout'), CALL_SECONDS * 1000);
    change('thinking');
    return {
      hangup,
      camera: setCamera,
      interrupt: () => interrupt(),
      ask(question) {
        const text = question.trim();
        if (signal.aborted || !text) return;
        if (text.length > 2000)
          return options.onNotice('Keep your question to 2,000 characters or fewer.');
        interrupt();
        line('user', { finished: true });
        questionPending = discard;
        activeTurn = true;
        try {
          connected.send({ text });
        } catch {
          return connectionLost();
        }
        line('user', { text, finished: true });
        change('thinking');
      },
      mute(value) {
        if (signal.aborted || value === muted) return;
        muted = value;
        mic.mute(value);
        if (!value) return;
        options.onLevel(0);
        try {
          connected.send({ audioStreamEnd: true });
        } catch {
          connectionLost();
        }
      },
    };
  } catch {
    finish(failure);
    if (options.signal.aborted) throw new Error('Call canceled.');
    throw new Error(
      failure === 'microphone'
        ? 'Microphone unavailable. Check your permissions and try again.'
        : 'Connection lost. Try starting the call again.',
    );
  }
}
