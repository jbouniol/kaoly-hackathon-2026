import { CALL_SECONDS, type CallEnd, type CallOptions, type CallHandle } from '@/contracts/call';
import { createGuide } from '@/rules/companion';
import { openGuidedCall } from './guided-call';
import { openLiveCall } from './live-call';
export { guidedSpeechAvailable } from './guided-call';

let endPrevious: (() => void) | undefined;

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
    const guide =
      options.mode === 'live' ? undefined : createGuide(options.job, options.part, options.locale);
    const connected =
      options.mode === 'live'
        ? await openLiveCall({ ...events, jobId: options.job.id })
        : await openGuidedCall({
            ...events,
            speech: options.mode === 'guided',
            locale: options.locale,
            greeting: guide!.greeting,
            answer: guide!.answer,
            reply: guide!.reply,
            setGuideLocale: guide!.setLocale,
          });
    if (signal.aborted) {
      connected.hangup();
      throw new Error('Call ended.');
    }
    handle = connected;
    timer = setTimeout(() => finish('timeout'), CALL_SECONDS * 1000);
    return {
      hangup,
      ask: (q) => {
        if (!signal.aborted && q.trim()) connected.ask(q.trim().slice(0, 500));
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
    };
  } catch (error) {
    if (endPrevious === hangup) endPrevious = undefined;
    controller.abort();
    throw error;
  }
}
