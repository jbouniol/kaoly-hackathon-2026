import type { GuidedCallOptions } from '@/contracts/call';
import { spokenText, voiceClip } from '@/client/voice-library';

const NO_VOICE = 'Lecture vocale indisponible. Les réponses restent visibles à l’écran.';
const START_TIMEOUT_MS = 2000;
const ECHO_TAIL_MS = 1800;
const SMALL_NUMBERS =
  'zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf vingt'.split(
    ' ',
  );

function synthesis() {
  if (typeof window === 'undefined' || typeof window.SpeechSynthesisUtterance !== 'function')
    return;
  const output = window.speechSynthesis;
  if (typeof output?.speak === 'function' && typeof output.cancel === 'function') return output;
}

export function guideAudioAvailable() {
  return typeof window !== 'undefined' && (typeof window.Audio === 'function' || !!synthesis());
}

function voiceRank(voice: SpeechSynthesisVoice) {
  const label = `${voice.name} ${voice.voiceURI}`;
  if (voice.localService !== true || !/^fr([-_]fr)?$/i.test(voice.lang)) return -1;
  if (/novelty|eloquence|grandma|grandpa|boing|whisper|zarvox|bubbles/i.test(label)) return -1;
  if (/neural|natural|naturel|premium/i.test(label)) return 4;
  if (/enhanced|améliorée?|siri/i.test(label)) return 3;
  return /compact|thomas/i.test(label) ? 1 : 2;
}

function words(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\b\d{1,2}\b/g, (digits) => SMALL_NUMBERS[Number(digits)] ?? digits)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface Attempt {
  clip: boolean;
  spoken?: string;
  deadline?: ReturnType<typeof setTimeout>;
  release?: (cancel: boolean) => void;
}

export function createGuidePlayback({
  onNotice,
  onPhase,
}: Pick<GuidedCallOptions, 'onNotice' | 'onPhase'>) {
  let audio: HTMLAudioElement | undefined;
  let current: Attempt | undefined;
  let tail = '';
  let echoUntil = 0;

  function stop(cancel = true) {
    if (!current) return false;
    const previous = current;
    current = undefined;
    clearTimeout(previous.deadline);
    if (previous.spoken !== undefined) {
      tail = previous.spoken;
      echoUntil = performance.now() + ECHO_TAIL_MS;
    }
    previous.release?.(cancel);
    return true;
  }

  function play(text: string) {
    const speech = spokenText(text);
    const url = voiceClip(text);

    function attempt(clip: string | null): void {
      const turn: Attempt = { clip: !!clip };
      current = turn;
      function started() {
        if (current !== turn || turn.spoken !== undefined) return;
        clearTimeout(turn.deadline);
        turn.spoken = words(speech);
        onPhase('speaking');
      }
      function finish(failed: boolean) {
        if (current !== turn) return;
        stop(failed);
        // Never repeat a sentence the technician has already started hearing.
        if (failed && clip && turn.spoken === undefined) return attempt(null);
        if (failed) onNotice(NO_VOICE);
        onPhase('listening');
      }
      const fail = () => finish(true);
      const failedToStart = () => {
        if (turn.spoken === undefined) fail();
      };
      const end = () => finish(false);
      turn.deadline = setTimeout(failedToStart, START_TIMEOUT_MS);
      try {
        if (clip) {
          // Keep the element unlocked by the initial user gesture, not the previous resource.
          const player = (audio ??= new window.Audio());
          turn.release = () => {
            player.onplaying = player.onended = player.onerror = null;
            player.pause();
            player.removeAttribute('src');
            player.load();
          };
          player.onplaying = started;
          player.onended = end;
          player.onerror = fail;
          player.src = clip;
          player.play()?.catch(failedToStart);
          return;
        }
        const output = synthesis();
        if (!output) return fail();
        const voices = output.getVoices?.() ?? [];
        const best = voices
          .filter((voice) => voiceRank(voice) >= 0)
          .sort((a, b) => voiceRank(b) - voiceRank(a))[0];
        if (!best) return fail();
        const utterance = new window.SpeechSynthesisUtterance(speech);
        utterance.lang = 'fr-FR';
        utterance.voice = best;
        utterance.onstart = started;
        utterance.onend = end;
        utterance.onerror = fail;
        turn.release = (cancel) => {
          if (cancel) output.cancel();
        };
        output.speak(utterance);
      } catch {
        fail();
      }
    }

    // Only play assets from the local library. Never send guide text to a synthesis endpoint.
    attempt(url && /^\/(?![\\/])[^\\]+\.mp3$/i.test(url) ? url : null);
  }

  // Web Speech has no acoustic reference. Filter only current speech and its recognition tail.
  function isEcho(text: string) {
    const heard = words(spokenText(text));
    if (!heard) return false;
    return [current?.spoken, performance.now() < echoUntil ? tail : ''].some(
      (spoken) =>
        spoken &&
        (` ${spoken} `.startsWith(` ${heard} `) ||
          (heard.split(' ').length >= 4 && ` ${spoken} `.includes(` ${heard} `))),
    );
  }

  return {
    play,
    stop,
    isEcho,
    active: () => !!current,
    playingClip: () => !!current?.clip && current.spoken !== undefined,
  };
}
