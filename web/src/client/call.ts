import {
  CALL_SECONDS,
  MAX_QUESTION_LENGTH,
  type CallEnd,
  type CallOptions,
  type CallHandle,
} from '@/contracts/call';

let endPrevious: (() => void) | undefined;

export function guidedSpeechAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const browser = window as Window & {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  const hasRecognition =
    typeof browser.SpeechRecognition === 'function' ||
    typeof browser.webkitSpeechRecognition === 'function';
  if (!hasRecognition) return false;
  const hasSynthesis =
    typeof window.SpeechSynthesisUtterance === 'function' &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.speechSynthesis?.cancel === 'function';
  return typeof Audio !== 'undefined' || hasSynthesis;
}

/** A call is explicitly scoped to one visible work order. Never switch audio providers silently. */
export async function openCall(options: CallOptions): Promise<CallHandle> {
  if (options.signal.aborted || document.hidden) throw new Error('Call canceled.');
  endPrevious?.();
  const controller = new AbortController();
  const { signal } = controller;
  let handle: CallHandle | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hangup = () => finish('hangup');
  function finish(reason: CallEnd) {
    if (signal.aborted) return;
    clearTimeout(timer);
    if (endPrevious === hangup) endPrevious = undefined;
    controller.abort();
    handle?.hangup();
    options.onEnd(reason);
  }
  endPrevious = hangup;
  options.signal.addEventListener('abort', hangup, { signal, once: true });
  const hide = () => finish('hidden');
  window.addEventListener('pagehide', hide, { signal });
  window.addEventListener('popstate', hide, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) hide();
    },
    { signal },
  );
  const events = {
    signal,
    onEnd: finish,
    onPhase: options.onPhase,
    onLine: options.onLine,
    onLevel: options.onLevel,
    onNotice: options.onNotice,
    onUsage: options.onUsage,
    onLocale: options.onLocale,
    onCamera: options.onCamera,
  };
  try {
    let connected: CallHandle;
    if (options.mode === 'live') {
      const { openLiveCall } = await import('./live-call');
      if (signal.aborted) throw new Error('Call ended.');
      connected = await openLiveCall({ ...events, jobId: options.job.id, camera: options.camera });
    } else {
      const [{ createGuide }, { openGuidedCall }] = await Promise.all([
        import('@/rules/companion'),
        import('./guided-call'),
      ]);
      if (signal.aborted) throw new Error('Call ended.');
      const guide = createGuide(options.job, options.part, options.locale);
      connected = await openGuidedCall({
        ...events,
        speech: options.mode === 'guided',
        silent: options.silent,
        locale: options.locale,
        greeting: guide.greeting,
        answer: guide.answer,
        reply: guide.reply,
        setGuideLocale: guide.setLocale,
        askRemote: options.askRemote,
      });
    }
    if (signal.aborted) {
      connected.hangup();
      throw new Error('Call ended.');
    }
    handle = connected;
    timer = setTimeout(() => finish('timeout'), CALL_SECONDS * 1000);
    return {
      hangup,
      ask: (q) => {
        if (!signal.aborted && q.trim()) connected.ask(q.trim().slice(0, MAX_QUESTION_LENGTH));
      },
      interrupt: () => {
        if (!signal.aborted) connected.interrupt();
      },
      mute: (muted) => {
        if (!signal.aborted) connected.mute(muted);
      },
      camera: (enabled) => {
        if (!signal.aborted && options.mode === 'live') connected.camera(enabled);
      },
      setLocale: (locale) => {
        if (!signal.aborted) connected.setLocale?.(locale);
      },
      setSilent: (silent) => {
        if (!signal.aborted) connected.setSilent?.(silent);
      },
    };
  } catch (error) {
    if (endPrevious === hangup) endPrevious = undefined;
    controller.abort();
    throw error;
  }
}
