import { afterEach, expect, it, vi } from 'vitest';
import { guidedSpeechAvailable, openGuidedCall } from '@/client/guided-call';
import type { GuidedCallOptions } from '@/contracts/call';

const greeting = 'Vérifie la plaque sur la machine.';
const reply = 'La charge reste à confirmer.';
const result = (transcript: string, isFinal = true) => ({ 0: { transcript }, isFinal });

class Utterance {
  lang = '';
  onstart!: () => void;
  onend!: () => void;
  onerror!: () => void;
  constructor(public text: string) {}
}

function browser(speech = true) {
  const controller = new AbortController();
  const options = {
    signal: controller.signal,
    speech,
    greeting,
    answer: vi.fn<(question: string) => string>().mockReturnValue(reply),
    onLine: vi.fn(),
    onPhase: vi.fn(),
    onNotice: vi.fn(),
    onLevel: vi.fn(),
    onEnd: vi.fn(),
  } satisfies GuidedCallOptions;
  const mics: Mic[] = [];
  class Mic {
    constructor() {
      mics.push(this);
    }
    onstart!: () => void;
    onspeechstart!: () => void;
    onresult!: (event: { results: ReturnType<typeof result>[] }) => void;
    onend!: () => void;
    onerror!: (event: { error: string }) => void;
    start = vi.fn(() => this.onstart());
    abort = vi.fn(() => this.onend());
  }
  const speak = vi.fn((utterance: Utterance) => utterance.onstart());
  const cancel = vi.fn(() => speak.mock.calls.at(-1)?.[0].onerror());
  const getUserMedia = vi.fn();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('window', {
    SpeechRecognition: Mic,
    SpeechSynthesisUtterance: Utterance,
    speechSynthesis: { speak, cancel },
  });
  return { controller, options, mics, Mic, speak, cancel, getUserMedia };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('checks both APIs without requesting permission and accepts the prefixed recognizer', async () => {
  expect(guidedSpeechAvailable()).toBe(false);
  const { options, mics, Mic, getUserMedia, speak } = browser();
  expect(guidedSpeechAvailable()).toBe(true);
  Object.assign(window, { SpeechRecognition: undefined });
  expect(guidedSpeechAvailable()).toBe(false);
  await expect(openGuidedCall(options)).rejects.toThrow(/clavier/);
  Object.assign(window, { webkitSpeechRecognition: Mic });
  expect(guidedSpeechAvailable()).toBe(true);
  expect(mics).toHaveLength(0);
  expect(speak).not.toHaveBeenCalled();
  expect(getUserMedia).not.toHaveBeenCalled();
  const call = await openGuidedCall(options);
  expect(mics[0].start).toHaveBeenCalledOnce();
  call.hangup();
  Object.assign(window, { speechSynthesis: undefined });
  expect(guidedSpeechAvailable()).toBe(false);
});

it('uses French, interrupts on speech start and sends the whole revised turn exactly once', async () => {
  const { options, mics, speak, cancel } = browser();
  const call = await openGuidedCall(options);
  const [mic] = mics;
  expect(mic).toMatchObject({ lang: 'fr-FR', continuous: true, interimResults: true });
  expect(speak.mock.calls[0][0]).toMatchObject({ lang: 'fr-FR', text: greeting });
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  mic.onspeechstart();
  expect(cancel).toHaveBeenCalledOnce();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  mic.onresult({ results: [result('Quel', false)] });
  mic.onresult({ results: [result('Quelle'), result('marque', false)] });
  expect(options.answer).not.toHaveBeenCalled();
  const first = [result('Quelle'), result(' charge ?')];
  mic.onresult({ results: first });
  mic.onresult({ results: first });
  expect(options.answer.mock.calls).toEqual([['Quelle charge ?']]);
  expect(options.onLine.mock.calls).toEqual([
    ['guide', greeting, true],
    ['user', 'Quel', false],
    ['user', 'Quelle marque', false],
    ['user', 'Quelle charge ?', true],
    ['guide', reply, true],
  ]);
  speak.mock.calls[0][0].onend();
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  mic.onresult({ results: [...first, result('Et', false)] });
  expect(cancel).toHaveBeenCalledTimes(2);
  mic.onresult({ results: [...first, result('Et le contrat ?')] });
  expect(options.answer).toHaveBeenLastCalledWith('Et le contrat ?');
  call.interrupt();
  expect(cancel).toHaveBeenCalledTimes(3);
  expect(mic.abort).not.toHaveBeenCalled();
  expect(options.onNotice).not.toHaveBeenCalled();
  expect(options.onLevel).not.toHaveBeenCalled();
  call.hangup();
});

it('filters loudspeaker fragments during speech and after cancellation but allows a later repeat', async () => {
  vi.useFakeTimers();
  const { options, mics, cancel } = browser();
  const call = await openGuidedCall(options);
  const [mic] = mics;
  mic.onresult({ results: [result('vérifie la plaque', false)] });
  expect(cancel).not.toHaveBeenCalled();
  mic.onspeechstart();
  const echo = result('verifie la plaque sur la machine');
  mic.onresult({ results: [echo] });
  expect(options.onLine).toHaveBeenCalledOnce();
  expect(options.answer).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2500);
  mic.onresult({ results: [echo, echo] });
  expect(options.answer).toHaveBeenCalledOnce();
  call.hangup();
});

it('accepts short follow-ups even when the browser resets the continuous result list', async () => {
  const { options, mics } = browser();
  const call = await openGuidedCall(options);
  mics[0].onresult({ results: [result('La plaque ?')] });
  mics[0].onresult({ results: [result('Et après', false)] });
  mics[0].onresult({ results: [result('Et après ?')] });
  expect(options.answer.mock.calls).toEqual([['La plaque ?'], ['Et après ?']]);
  call.hangup();
});

it('reads keyboard answers aloud without ever starting audio capture or a camera', async () => {
  const { options, mics, speak, cancel, getUserMedia } = browser(false);
  const call = await openGuidedCall(options);
  call.mute(true);
  call.mute(false);
  call.camera(true);
  call.ask(' ');
  call.ask('  Quelle charge ? ');
  expect(cancel).toHaveBeenCalledOnce();
  expect(options.answer).toHaveBeenCalledWith('Quelle charge ?');
  expect(speak.mock.calls[1][0]).toMatchObject({ text: reply, lang: 'fr-FR' });
  speak.mock.calls[1][0].onend();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  expect(mics).toHaveLength(0);
  expect(getUserMedia).not.toHaveBeenCalled();
  call.hangup();
});

it('keeps the keyboard exchange readable when speech synthesis is missing or fails', async () => {
  const { options, speak } = browser(false);
  const call = await openGuidedCall(options);
  speak.mock.calls[0][0].onerror();
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/Lecture/));
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  call.hangup();
  Object.assign(window, { speechSynthesis: undefined });
  const silent = await openGuidedCall(options);
  silent.ask('Quelle charge ?');
  expect(options.onLine).toHaveBeenLastCalledWith('guide', reply, true);
  expect(speak).toHaveBeenCalledOnce();
  silent.hangup();
});

it.each([false, true])('recovers when speech never starts (microphone: %s)', async (speech) => {
  vi.useFakeTimers();
  const { options, mics, speak, cancel } = browser(speech);
  const call = await openGuidedCall(options);
  vi.advanceTimersByTime(3000);
  expect(options.onNotice).not.toHaveBeenCalled();
  speak.mock.calls[0][0].onend();
  speak.mockImplementationOnce(() => undefined);
  call.ask('Quelle charge ?');
  expect(options.onLine).toHaveBeenLastCalledWith('guide', reply, true);
  vi.advanceTimersByTime(2100);
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/Lecture/));
  expect(cancel).toHaveBeenCalledOnce();
  speak.mock.calls[1][0].onstart();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  expect(mics).toHaveLength(speech ? 1 : 0);
  call.ask('Et la pièce ?');
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  call.hangup();
});

it('discards stale mic events across mute, keeps keyboard input and requires explicit unmute', async () => {
  vi.useFakeTimers();
  const { options, mics, cancel } = browser();
  const call = await openGuidedCall(options);
  const [old] = mics;
  call.mute(true);
  call.mute(true);
  expect(old.abort).toHaveBeenCalledOnce();
  old.onresult({ results: [result('Trop tard')] });
  vi.runAllTimers();
  expect(mics).toHaveLength(1);
  expect(options.answer).not.toHaveBeenCalled();
  call.ask('Au clavier');
  call.mute(false);
  call.mute(false);
  old.onspeechstart();
  old.onresult({ results: [result('Toujours trop tard')] });
  old.onerror({ error: 'aborted' });
  old.onend();
  expect(cancel).toHaveBeenCalledOnce();
  expect(mics).toHaveLength(2);
  mics[1].onresult({ results: [result('À voix haute')] });
  expect(options.answer.mock.calls).toEqual([['Au clavier'], ['À voix haute']]);
  expect(options.onEnd).not.toHaveBeenCalled();
  call.hangup();
});

it('releases playback and recognition once and ignores late events after abort', async () => {
  vi.useFakeTimers();
  const { options, controller, mics, speak, cancel } = browser();
  const call = await openGuidedCall(options);
  const [mic] = mics;
  controller.abort();
  call.hangup();
  call.ask('Encore');
  call.mute(false);
  mic.onend();
  mic.onerror({ error: 'network' });
  mic.onresult({ results: [result('Trop tard')] });
  speak.mock.calls[0][0].onerror();
  vi.runAllTimers();
  await expect(openGuidedCall(options)).rejects.toMatchObject({ name: 'AbortError' });
  expect(mic.abort).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
  expect(mics).toHaveLength(1);
  expect(options.onNotice).not.toHaveBeenCalled();
  expect(options.onLine).toHaveBeenCalledOnce();
  expect(options.answer).not.toHaveBeenCalled();
});

it('ends explicitly after a permission denial without retrying', async () => {
  vi.useFakeTimers();
  const { options, mics } = browser();
  await openGuidedCall(options);
  mics[0].onerror({ error: 'not-allowed' });
  mics[0].onend();
  vi.runAllTimers();
  expect(mics).toHaveLength(1);
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/clavier/));
  expect(options.onEnd.mock.calls).toEqual([['microphone']]);
});

it('bounds empty restarts and clears a pending restart on mute or hangup', async () => {
  vi.useFakeTimers();
  const { options, mics } = browser();
  const call = await openGuidedCall(options);
  mics[0].onend();
  call.mute(true);
  vi.runAllTimers();
  expect(mics).toHaveLength(1);
  call.mute(false);
  for (const index of [1, 2, 3]) {
    mics[index].onerror({ error: 'no-speech' });
    mics[index].onend();
    vi.runAllTimers();
  }
  expect(mics).toHaveLength(4);
  expect(options.onEnd).toHaveBeenCalledWith('microphone');
  const next = await openGuidedCall(options);
  mics[4].onend();
  next.hangup();
  vi.runAllTimers();
  expect(mics).toHaveLength(5);
});
