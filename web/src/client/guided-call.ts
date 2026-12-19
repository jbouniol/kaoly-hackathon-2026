import type { CallHandle, CallLocale, GuidedCallOptions } from '../contracts/call';
import { createGuidePlayback, guideAudioAvailable } from './guide-playback';

const SPEECH_LANG: Record<CallLocale, string> = { en: 'en-US', fr: 'fr-FR' };
const NO_MIC = 'Microphone unavailable. Type your question instead.';
const MAX_IDLE_RESTARTS = 6;

// lib.dom provides result types but not the browser-specific recognizer constructors.
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onstart: () => void;
  onspeechstart: () => void;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}

type RecognitionConstructor = new () => Recognizer;

function recognitionConstructor() {
  if (typeof window === 'undefined') return;
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function guidedSpeechAvailable(): boolean {
  return typeof recognitionConstructor() === 'function' && guideAudioAvailable();
}

export async function openGuidedCall(options: GuidedCallOptions): Promise<CallHandle> {
  const { signal, onLine, onPhase, onNotice } = options;
  signal.throwIfAborted();
  const playback = createGuidePlayback(options);
  const Recognition = options.speech === true ? recognitionConstructor() : undefined;
  if (options.speech && (!guideAudioAvailable() || typeof Recognition !== 'function')) {
    onNotice(NO_MIC);
    throw new Error(NO_MIC);
  }

  let closed = false;
  let muted = false;
  let silent = options.silent === true;
  let locale: CallLocale = options.locale ?? 'en';
  let input: Recognizer | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let idleRestarts = 0;
  let turnSeq = 0;

  function interrupt() {
    if (playback.stop() && !closed) onPhase('listening');
  }

  function say(text: string, lang: CallLocale) {
    if (closed) return;
    onLine('guide', text, true);
    if (silent) {
      onPhase('listening');
      return;
    }
    onPhase('thinking');
    if (!closed) playback.play(text, lang);
  }

  function restartListening() {
    clearTimeout(restart);
    const previous = input;
    input = undefined;
    idleRestarts = 0;
    const resume = () => {
      clearTimeout(restart);
      if (!closed && !muted && !input) listen();
    };
    if (previous) {
      // Wait for the previous recognition session to release the microphone before starting a new one.
      previous.onend = () => {
        previous.onend = () => {};
        resume();
      };
      previous.onerror = () => {};
      previous.abort();
      restart = setTimeout(resume, 150);
      return;
    }
    resume();
  }

  function applyLocale(next: CallLocale, notifyGuide: boolean) {
    if (closed || next === locale) return;
    locale = next;
    if (notifyGuide) options.setGuideLocale?.(next);
    options.onLocale?.(next);
    if (Recognition && !muted) restartListening();
  }

  function ask(question: string) {
    const text = question.trim();
    if (closed || !text) return;
    interrupt();
    const seq = ++turnSeq;
    onLine('user', text, true);
    if (!options.speech && options.askRemote) {
      onPhase('thinking');
      void options
        .askRemote(text, locale)
        .catch(() => null)
        .then((remote) => {
          if (closed || seq !== turnSeq) return;
          const result =
            remote ??
            (options.reply ? options.reply(text) : { text: options.answer(text), locale });
          applyLocale(result.locale, false);
          say(result.text, result.locale);
        });
      return;
    }
    const result = options.reply ? options.reply(text) : { text: options.answer(text), locale };
    applyLocale(result.locale, false);
    say(result.text, result.locale);
  }

  function stopListening() {
    clearTimeout(restart);
    const previous = input;
    input = undefined;
    previous?.abort();
  }

  function hangup() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', hangup);
    stopListening();
    interrupt();
  }

  function microphoneFailed() {
    if (closed) return;
    hangup();
    onNotice(NO_MIC);
    options.onEnd('microphone');
  }

  function listen() {
    if (closed || muted || !Recognition) return;
    try {
      // A fresh recognizer isolates callbacks queued before mute or a browser disconnect.
      const mic = new Recognition();
      input = mic;
      mic.lang = SPEECH_LANG[locale];
      mic.continuous = true;
      mic.interimResults = true;
      mic.onstart = () => {
        if (input !== mic) mic.abort();
        else if (!playback.active()) onPhase('listening');
      };
      mic.onspeechstart = () => {
        // The loudspeaker also triggers speechstart. Wait for non-echo text during a clip.
        if (input === mic && !playback.playingClip()) interrupt();
      };
      // Continuous results keep earlier finals and can revise multiple interim segments.
      let consumed = 0;
      let lastFinal: string | undefined;
      mic.onresult = ({ results }) => {
        if (input !== mic) return;
        // Some engines replace rather than extend the result list between utterances.
        const previous = results[consumed - 1];
        if (!previous?.isFinal || previous[0]?.transcript !== lastFinal) consumed = 0;
        const turn = Array.from(results).slice(consumed);
        const text = turn
          .map((result) => result[0]?.transcript.trim())
          .filter(Boolean)
          .join(' ');
        const final = turn.every((result) => result.isFinal);
        if (final) {
          consumed = results.length;
          lastFinal = results[consumed - 1]?.[0]?.transcript;
        }
        if (!text || playback.isEcho(text)) return;
        if (final) {
          idleRestarts = 0;
          ask(text);
        } else {
          if (playback.playingClip() && text.length < 6) return;
          interrupt();
          onLine('user', text, false);
        }
      };
      mic.onerror = ({ error }) => {
        if (input === mic && error !== 'no-speech') microphoneFailed();
      };
      mic.onend = () => {
        if (input !== mic) return;
        input = undefined;
        if (idleRestarts >= MAX_IDLE_RESTARTS) return microphoneFailed();
        idleRestarts++;
        restart = setTimeout(listen, 250 * idleRestarts);
      };
      mic.start();
    } catch {
      microphoneFailed();
    }
  }

  signal.addEventListener('abort', hangup, { once: true });
  listen();
  say(options.greeting, locale);
  return {
    interrupt,
    ask,
    setLocale(next) {
      applyLocale(next, true);
    },
    setSilent(value) {
      if (closed || silent === value) return;
      silent = value;
      if (silent) interrupt();
    },
    mute(value) {
      if (!Recognition || closed || muted === value) return;
      muted = value;
      if (muted) stopListening();
      else {
        idleRestarts = 0;
        listen();
      }
    },
    camera(enabled) {
      if (enabled && !closed) onNotice('The camera is unavailable on this call.');
    },
    hangup,
  };
}
