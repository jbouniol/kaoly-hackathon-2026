import type { CallHandle, GuidedCallOptions } from '../contracts/call';

const LANGUAGE = 'fr-FR';
const NO_MIC = 'Micro indisponible. Vous pouvez poser votre question au clavier.';
const NO_VOICE = 'Lecture vocale indisponible. Les réponses restent visibles à l’écran.';
const ECHO_TAIL_MS = 1800;
const VOICE_START_TIMEOUT_MS = 2000;
const MAX_IDLE_RESTARTS = 2;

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

function speechOutput() {
  if (typeof window === 'undefined' || typeof window.SpeechSynthesisUtterance !== 'function')
    return;
  const output = window.speechSynthesis;
  if (typeof output?.speak === 'function' && typeof output.cancel === 'function') return output;
}

export function guidedSpeechAvailable(): boolean {
  return typeof recognitionConstructor() === 'function' && !!speechOutput();
}

function words(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Web Speech exposes no audio reference for acoustic echo cancellation. Reject matching
// fragments only during playback and its short recognition tail, not later repetitions.
function isEcho(text: string, spoken: string) {
  const heard = words(text);
  if (!heard) return false;
  // Short follow-ups such as “la pièce ?” may deliberately reuse words from the guide.
  return (
    ` ${spoken} `.startsWith(` ${heard} `) ||
    (heard.split(' ').length >= 4 && ` ${spoken} `.includes(` ${heard} `))
  );
}

export async function openGuidedCall(options: GuidedCallOptions): Promise<CallHandle> {
  const { signal, onLine, onPhase, onNotice } = options;
  signal.throwIfAborted();
  const output = speechOutput();
  const Recognition = options.speech === true ? recognitionConstructor() : undefined;
  if (options.speech && (!output || typeof Recognition !== 'function')) {
    onNotice(NO_MIC);
    throw new Error(NO_MIC);
  }

  let closed = false;
  let muted = false;
  let input: Recognizer | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let idleRestarts = 0;
  let playing: SpeechSynthesisUtterance | undefined;
  let voiceDeadline: ReturnType<typeof setTimeout> | undefined;
  let spoken = '';
  let echoUntil = 0;

  function finishPlayback(cancel: boolean) {
    if (!playing) return;
    clearTimeout(voiceDeadline);
    playing = undefined;
    echoUntil = performance.now() + ECHO_TAIL_MS;
    if (cancel) output?.cancel();
    if (!closed) onPhase('listening');
  }

  function interrupt() {
    finishPlayback(true);
  }

  function say(text: string) {
    if (closed) return;
    onLine('guide', text, true);
    if (closed) return;
    if (!output) {
      onPhase('listening');
      return;
    }
    try {
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = LANGUAGE;
      playing = utterance;
      utterance.onstart = () => {
        if (playing !== utterance) return;
        clearTimeout(voiceDeadline);
        spoken = words(text);
        onPhase('speaking');
      };
      utterance.onend = () => {
        if (playing === utterance) finishPlayback(false);
      };
      const unavailable = () => {
        if (playing !== utterance) return;
        interrupt();
        onNotice(NO_VOICE);
      };
      utterance.onerror = unavailable;
      // Some WebViews accept speak() but never report either start or failure.
      voiceDeadline = setTimeout(unavailable, VOICE_START_TIMEOUT_MS);
      output.speak(utterance);
    } catch {
      if (playing) interrupt();
      else onPhase('listening');
      onNotice(NO_VOICE);
    }
  }

  function ask(question: string) {
    const text = question.trim();
    if (closed || !text) return;
    interrupt();
    onLine('user', text, true);
    onPhase('thinking');
    say(options.answer(text));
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
      mic.lang = LANGUAGE;
      mic.continuous = true;
      mic.interimResults = true;
      mic.onstart = () => {
        if (input !== mic) mic.abort();
        else if (!playing) onPhase('listening');
      };
      mic.onspeechstart = () => {
        if (input === mic) interrupt();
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
        if (!text || ((playing || performance.now() < echoUntil) && isEcho(text, spoken))) return;
        if (final) {
          idleRestarts = 0;
          ask(text);
        } else {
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
  if (!output) onNotice(NO_VOICE);
  listen();
  say(options.greeting);
  return {
    interrupt,
    ask,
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
      if (enabled && !closed) onNotice('La caméra n’est pas disponible pendant cet appel.');
    },
    hangup,
  };
}
