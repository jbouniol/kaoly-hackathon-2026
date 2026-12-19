import type { LiveServerMessage, Transcription } from '@google/genai';
import {
  CALL_SECONDS,
  MAX_QUESTION_LENGTH,
  type CallEnd,
  type CallHandle,
  type CallLocale,
  type CallPhase,
  type CallSpeaker,
  type LiveCallOptions,
} from '@/contracts/call';
import { requestCameraStream } from './camera';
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
  'Give one crisp opening sentence in English stating the single most important check on this work order and wait silently for the technician. Do not repeat yourself. Switch immediately to French whenever the technician speaks French, and back to English whenever they speak English. Never use any third language.';

const DUCK_GRACE_MS = 400;
const DUCK_HOLD_MS = 260;
const DUCK_RESTORE_MS = 650;
const DUCK_LEVEL = 0.15;
const BARGE_GRACE_MS = 250;
const BARGE_MIN_LEVEL = 0.08;
const BARGE_HOLD_MS = 140;
const BARGE_HANG_MS = 800;
const DISCARD_TIMEOUT_MS = 1500;
const KEEPALIVE_MS = 90_000;
const SILENT_FRAME_BYTES = 640; // 20 ms mono PCM16LE at 16 kHz

const PROPER_NOUNS_RE =
  /\b(?:brévane|vénissieux|glacéo|lycée|régulateur|électronique|kalda|inoxa|pausa|vulcane|frigonord|polarys|gennevilliers)\b/giu;
const FR_DIACRITIC_RE = /[àâäçéèêëîïôùûüœæ]/i;
const FR_CUE_RE =
  /\b(?:bonjour|salut|merci|piece|panne|contrat|fuite|combien|est-ce|c'est|oui|non|verifier|changer|pourquoi|comment|parle|francais|attends|d'accord|carte|dis-moi|peux|quoi|et le|la piece|deja)\b/gi;
const EN_CUE_RE =
  /\b(?:hello|hi|thanks|part|check|contract|leak|board|please|how|what|where|why|is|the|english|speak|already|replaced|should|can you)\b/gi;

function detectLiveLocale(text: string): CallLocale | null {
  const cleaned = text.replace(PROPER_NOUNS_RE, ' ');
  if (FR_DIACRITIC_RE.test(cleaned)) return 'fr';
  const fr = cleaned.match(FR_CUE_RE)?.length ?? 0;
  const en = cleaned.match(EN_CUE_RE)?.length ?? 0;
  if (fr > en) return 'fr';
  if (en > fr) return 'en';
  return null;
}

// Local level monitoring applies temporary soft ducking AND shields the server
// from speaker echo / venue noise during playback so it never cuts off mid-sentence.
// Only sustained speech above the adaptive noise floor is forwarded while speaking;
// server neural VAD (content.interrupted) or explicit Interrupt alone cancels a turn.
function duckDetector() {
  let noise = 0.012;
  let voicedMs = 0;
  let bargeMs = 0;
  let bargeOpenUntil = 0;
  let playbackStartedAt: number | null = null;
  return {
    monitor(level: number, bytes: number, playing: boolean): { duck: boolean; forward: boolean } {
      const now = Date.now();
      if (!playing) {
        playbackStartedAt = null;
        voicedMs = 0;
        bargeMs = 0;
        bargeOpenUntil = 0;
        noise += 0.05 * (Math.min(level, 0.06) - noise);
        return { duck: false, forward: true };
      }
      if (playbackStartedAt === null) playbackStartedAt = now;
      const frameMs = (bytes * 1000) / (RATE * 2);
      const bargeLoud =
        now - playbackStartedAt >= BARGE_GRACE_MS && level > Math.max(BARGE_MIN_LEVEL, noise * 4.5);
      if (bargeLoud) {
        bargeMs += frameMs;
        if (bargeMs >= BARGE_HOLD_MS) bargeOpenUntil = now + BARGE_HANG_MS;
      } else {
        bargeMs = 0;
      }
      const forward = now < bargeOpenUntil;
      const loud = level > Math.max(0.14, noise * 6);
      if (!loud) {
        noise += 0.05 * (Math.min(level, 0.06) - noise);
        voicedMs = 0;
        return { duck: false, forward };
      }
      if (now - playbackStartedAt < DUCK_GRACE_MS) return { duck: false, forward };
      voicedMs += frameMs;
      return { duck: voicedMs >= DUCK_HOLD_MS, forward };
    },
    reset() {
      playbackStartedAt = null;
      voicedMs = 0;
      bargeMs = 0;
      bargeOpenUntil = 0;
    },
  };
}

export async function openLiveCall(options: LiveCallOptions): Promise<CallHandle> {
  if (options.signal.aborted || document.hidden) throw new Error('Call canceled.');
  // Start the camera synchronously before the first await to preserve the user tap gesture.
  let preCamera: Promise<MediaStream> | undefined;
  let preCameraAttached = false;
  if (options.camera) {
    const pending = requestCameraStream();
    void pending.catch(() => undefined);
    preCamera = pending;
  }

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const partial = { user: '', guide: '' };
  let lastGuideFinal = '';
  let userSpokeSinceGuide = true;
  const ducker = duckDetector();
  let context: AudioContext | undefined;
  let player: ReturnType<typeof playback>;
  let channel: LiveChannel | undefined;
  let camera: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let discardTimer: ReturnType<typeof setTimeout> | undefined;
  let duckRestoreTimer: ReturnType<typeof setTimeout> | undefined;
  let keepaliveTimer: ReturnType<typeof setInterval> | undefined;
  let phase: CallPhase | undefined;
  let detectedLocale: CallLocale | null = null;
  let cleaned = false;
  let ready = false;
  let muted = false;
  let ducked = false;
  let activeTurn = false;
  let discard = false;
  let questionPending = false;

  function clearDiscardTimer() {
    clearTimeout(discardTimer);
    discardTimer = undefined;
  }

  function clearKeepalive() {
    clearInterval(keepaliveTimer);
    keepaliveTimer = undefined;
  }

  function restoreDuck() {
    clearTimeout(duckRestoreTimer);
    duckRestoreTimer = undefined;
    if (ducked) {
      ducked = false;
      player?.duck(1);
    }
    ducker.reset();
  }

  function change(next: CallPhase) {
    if (signal.aborted || next === phase) return;
    phase = next;
    options.onPhase(next);
  }

  function syncLocale(text: string) {
    const next = detectLiveLocale(text);
    if (next && next !== detectedLocale) {
      detectedLocale = next;
      options.onLocale?.(next);
    }
  }

  function line(speaker: CallSpeaker, update: Transcription) {
    if (signal.aborted) return;
    const value = partial[speaker] + (update.text ?? '');
    const final = update.finished === true;
    partial[speaker] = final ? '' : value;
    const trimmed = value.trim();
    if (trimmed) {
      if (speaker === 'user') {
        userSpokeSinceGuide = true;
      } else if (final && trimmed === lastGuideFinal && !userSpokeSinceGuide) {
        return;
      }
      if (speaker === 'guide' && final) {
        lastGuideFinal = trimmed;
        userSpokeSinceGuide = false;
      }
      options.onLine(speaker, trimmed, final);
      syncLocale(trimmed);
    }
  }

  function finish(reason: CallEnd) {
    if (cleaned) return;
    cleaned = true;
    lifetime.abort();
    clearTimeout(deadline);
    clearDiscardTimer();
    clearKeepalive();
    restoreDuck();
    camera?.abort();
    if (preCamera && !preCameraAttached) {
      preCameraAttached = true;
      void preCamera.then(
        (stream) => stream.getTracks().forEach((track) => track?.stop()),
        () => undefined,
      );
    }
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
    // Only server VAD (content.interrupted) or an explicit Interrupt click stops the active turn.
    if (activeTurn || server) {
      discard = true;
      clearDiscardTimer();
      discardTimer = setTimeout(() => {
        discard = false;
        discardTimer = undefined;
      }, DISCARD_TIMEOUT_MS);
    }
    restoreDuck();
    player.duck(1);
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
      if (partial.user.trim()) line('user', { finished: true });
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
      clearDiscardTimer();
      activeTurn = questionPending;
      questionPending = discard = false;
      if (!player.active()) {
        restoreDuck();
        change(activeTurn ? 'thinking' : 'listening');
      }
    }
  }

  function setCamera(enabled: boolean, streamPromise?: Promise<MediaStream>) {
    if (signal.aborted || !channel || enabled === !!camera) {
      void streamPromise?.then(
        (stream) => stream.getTracks().forEach((track) => track?.stop()),
        () => undefined,
      );
      return;
    }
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
      streamPromise,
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
    // Resume inside the user's gesture, before awaiting the token and socket in parallel.
    context = new AudioContext();
    player = playback(context, () => {
      restoreDuck();
      if (!activeTurn) change('listening');
    });
    const failed: { reason: CallEnd | null } = { reason: null };
    const micResult = microphone(context, signal, () => finish('microphone'))
      .then((value) => ({ ok: true as const, value }))
      .catch((error: unknown) => {
        if (!failed.reason) failed.reason = 'microphone';
        lifetime.abort();
        return { ok: false as const, error };
      });
    const connResult = connectLive(
      { jobId: options.jobId, mode: 'call' },
      signal,
      receive,
      connectionLost,
    )
      .then((value) => ({ ok: true as const, value }))
      .catch((error: unknown) => {
        if (!failed.reason) failed.reason = 'connection';
        lifetime.abort();
        return { ok: false as const, error };
      });
    const [micOutcome, connOutcome] = await Promise.all([micResult, connResult]);
    if (connOutcome.ok) channel = connOutcome.value;
    if (!micOutcome.ok) {
      failure = failed.reason ?? 'microphone';
      throw micOutcome.error;
    }
    if (!connOutcome.ok) {
      failure = failed.reason ?? 'connection';
      throw connOutcome.error;
    }
    if (signal.aborted) {
      failure = failed.reason ?? 'connection';
      signal.throwIfAborted();
    }
    const mic = micOutcome.value;
    const connected = connOutcome.value;
    failure = 'microphone';
    mic.start(({ pcm, level }) => {
      if (signal.aborted || muted) return;
      options.onLevel(level);
      const { duck, forward } = ducker.monitor(level, pcm.byteLength, player.active());
      if (duck) {
        if (!ducked) {
          ducked = true;
          player.duck(DUCK_LEVEL);
        }
        clearTimeout(duckRestoreTimer);
        duckRestoreTimer = setTimeout(() => {
          ducked = false;
          player.duck(1);
        }, DUCK_RESTORE_MS);
      }
      try {
        connected.audio(forward ? pcm : new ArrayBuffer(pcm.byteLength));
      } catch {
        connectionLost();
      }
    });
    failure = 'connection';
    activeTurn = true;
    connected.send({ text: greeting });
    signal.throwIfAborted();
    ready = true;
    if (preCamera) {
      preCameraAttached = true;
      setCamera(true, preCamera);
    }
    deadline = setTimeout(() => finish('timeout'), CALL_SECONDS * 1000);
    change('thinking');
    return {
      hangup,
      camera: (enabled) => setCamera(enabled),
      interrupt: () => interrupt(false),
      setLocale(next) {
        if (signal.aborted) return;
        detectedLocale = next;
        options.onLocale?.(next);
        if (activeTurn || player.active()) interrupt(false);
        const prompt =
          next === 'fr'
            ? 'On continue en français pour la suite de cet appel. Confirme brièvement en quelques mots.'
            : 'Let us continue in English for the rest of this call. Confirm briefly in a few words.';
        restoreDuck();
        clearDiscardTimer();
        discard = false;
        activeTurn = true;
        try {
          connected.send({ text: prompt });
          change('thinking');
        } catch {
          connectionLost();
        }
      },
      ask(question) {
        const text = question.trim();
        if (signal.aborted || !text) return;
        if (text.length > MAX_QUESTION_LENGTH)
          return options.onNotice(
            `Keep your question to ${MAX_QUESTION_LENGTH} characters or fewer.`,
          );
        restoreDuck();
        player.duck(1);
        player.clear();
        clearDiscardTimer();
        discard = false;
        questionPending = false;
        line('guide', { finished: true });
        line('user', { finished: true });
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
        if (!value) {
          clearKeepalive();
          return;
        }
        restoreDuck();
        options.onLevel(0);
        clearKeepalive();
        keepaliveTimer = setInterval(() => {
          if (signal.aborted || !muted) return;
          try {
            connected.audio(new ArrayBuffer(SILENT_FRAME_BYTES));
          } catch {
            connectionLost();
          }
        }, KEEPALIVE_MS);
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
