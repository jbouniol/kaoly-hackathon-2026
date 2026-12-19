import { afterEach, expect, it, vi } from 'vitest';
import { guidedSpeechAvailable, openGuidedCall } from '@/client/guided-call';
import type { GuidedCallOptions } from '@/contracts/call';
import * as library from '@/client/voice-library';

const greeting = 'Check the nameplate on the machine.';
const reply = 'The refrigerant charge still needs to be confirmed.';
const local = { name: 'Samantha Compact', lang: 'en-US', localService: true };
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
    lang = '';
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
    speechSynthesis: { speak, cancel, getVoices: () => [local] },
  });
  return { controller, options, mics, Mic, speak, cancel, getUserMedia };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('checks both APIs without requesting permission and accepts the prefixed recognizer', async () => {
  expect(guidedSpeechAvailable()).toBe(false);
  const { options, mics, Mic, getUserMedia, speak } = browser();
  expect(guidedSpeechAvailable()).toBe(true);
  Object.assign(window, { SpeechRecognition: undefined });
  expect(guidedSpeechAvailable()).toBe(false);
  await expect(openGuidedCall(options)).rejects.toThrow(/Type your question/);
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

it('uses US English, interrupts on speech start and sends the whole revised turn exactly once', async () => {
  const { options, mics, speak, cancel } = browser();
  const call = await openGuidedCall(options);
  const [mic] = mics;
  expect(mic).toMatchObject({ lang: 'en-US', continuous: true, interimResults: true });
  expect(speak.mock.calls[0][0]).toMatchObject({ lang: 'en-US', text: greeting });
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  mic.onspeechstart();
  expect(cancel).toHaveBeenCalledOnce();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  mic.onresult({ results: [result('How', false)] });
  mic.onresult({ results: [result('How much'), result('stock', false)] });
  expect(options.answer).not.toHaveBeenCalled();
  const first = [result('How much'), result(' refrigerant?')];
  mic.onresult({ results: first });
  mic.onresult({ results: first });
  expect(options.answer.mock.calls).toEqual([['How much refrigerant?']]);
  expect(options.onLine.mock.calls).toEqual([
    ['guide', greeting, true],
    ['user', 'How', false],
    ['user', 'How much stock', false],
    ['user', 'How much refrigerant?', true],
    ['guide', reply, true],
  ]);
  speak.mock.calls[0][0].onend();
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  mic.onresult({ results: [...first, result('And', false)] });
  expect(cancel).toHaveBeenCalledTimes(2);
  mic.onresult({ results: [...first, result('And the contract?')] });
  expect(options.answer).toHaveBeenLastCalledWith('And the contract?');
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
  mic.onresult({ results: [result('check the nameplate', false)] });
  expect(cancel).not.toHaveBeenCalled();
  mic.onspeechstart();
  const echo = result('check the nameplate on the machine');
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
  mics[0].onresult({ results: [result('The nameplate?')] });
  mics[0].onresult({ results: [result('What next', false)] });
  mics[0].onresult({ results: [result('What next?')] });
  expect(options.answer.mock.calls).toEqual([['The nameplate?'], ['What next?']]);
  call.hangup();
});

it('reads keyboard answers aloud without ever starting audio capture or a camera', async () => {
  const { options, mics, speak, cancel, getUserMedia } = browser(false);
  const call = await openGuidedCall(options);
  call.mute(true);
  call.mute(false);
  call.camera(true);
  call.ask(' ');
  call.ask('  How much refrigerant? ');
  expect(cancel).toHaveBeenCalledOnce();
  expect(options.answer).toHaveBeenCalledWith('How much refrigerant?');
  expect(speak.mock.calls[1][0]).toMatchObject({ text: reply, lang: 'en-US' });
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
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/Audio unavailable/));
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  call.hangup();
  Object.assign(window, { speechSynthesis: undefined });
  const silent = await openGuidedCall(options);
  silent.ask('How much refrigerant?');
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
  call.ask('How much refrigerant?');
  expect(options.onLine).toHaveBeenLastCalledWith('guide', reply, true);
  vi.advanceTimersByTime(2100);
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/Audio unavailable/));
  expect(cancel).toHaveBeenCalledOnce();
  speak.mock.calls[1][0].onstart();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  expect(mics).toHaveLength(speech ? 1 : 0);
  call.ask('And the part?');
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
  old.onresult({ results: [result('Too late')] });
  vi.runAllTimers();
  expect(mics).toHaveLength(1);
  expect(options.answer).not.toHaveBeenCalled();
  call.ask('Typed question');
  call.mute(false);
  call.mute(false);
  old.onspeechstart();
  old.onresult({ results: [result('Still too late')] });
  old.onerror({ error: 'aborted' });
  old.onend();
  expect(cancel).toHaveBeenCalledOnce();
  expect(mics).toHaveLength(2);
  mics[1].onresult({ results: [result('Spoken question')] });
  expect(options.answer.mock.calls).toEqual([['Typed question'], ['Spoken question']]);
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
  call.ask('Again');
  call.mute(false);
  mic.onend();
  mic.onerror({ error: 'network' });
  mic.onresult({ results: [result('Too late')] });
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
  expect(options.onNotice).toHaveBeenCalledWith(expect.stringMatching(/Type your question/));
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
  for (const index of [1, 2, 3, 4, 5, 6, 7]) {
    mics[index].onerror({ error: 'no-speech' });
    mics[index].onend();
    vi.runAllTimers();
  }
  expect(mics).toHaveLength(8);
  expect(options.onEnd).toHaveBeenCalledWith('microphone');
  const next = await openGuidedCall(options);
  mics[8].onend();
  next.hangup();
  vi.runAllTimers();
  expect(mics).toHaveLength(9);
});

function clips() {
  const players: Player[] = [];
  const play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  class Player {
    constructor() {
      players.push(this);
    }
    src = '';
    onplaying!: () => void;
    onended!: () => void;
    onerror!: () => void;
    play = play;
    pause = vi.fn();
    removeAttribute = vi.fn();
    load = vi.fn();
  }
  Object.assign(window, { Audio: Player });
  const clip = vi
    .spyOn(library, 'voiceClip')
    .mockImplementation((text) =>
      text === reply ? '/audio/guide/answer.mp3' : '/audio/guide/greeting.mp3',
    );
  return { players, play, clip };
}

it('plays only the current clip, reusing the unlocked element even without synthesis', async () => {
  const { options, mics, speak } = browser();
  options.greeting = 'Visit at 14:00.';
  const { players, play, clip } = clips();
  Object.assign(window, { speechSynthesis: undefined });
  expect(guidedSpeechAvailable()).toBe(true);
  const call = await openGuidedCall(options);
  const [player] = players;
  expect(clip.mock.calls).toEqual([[options.greeting, 'en']]);
  expect(player.src).toBe('/audio/guide/greeting.mp3');
  expect(options.onLine).toHaveBeenCalledWith('guide', 'Visit at 14:00.', true);
  expect(options.onPhase).toHaveBeenLastCalledWith('thinking');
  player.onplaying();
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  mics[0].onspeechstart();
  mics[0].onresult({ results: [result('Visit at two p.m.', false)] });
  expect(player.pause).not.toHaveBeenCalled();
  mics[0].onresult({ results: [result('And the charge', false)] });
  expect(player.pause).toHaveBeenCalledOnce();
  expect(player.removeAttribute).toHaveBeenCalledWith('src');
  expect(player.load).toHaveBeenCalledOnce();
  mics[0].onresult({ results: [result('And the charge?')] });
  expect(players).toHaveLength(1);
  expect(player.src).toBe('/audio/guide/answer.mp3');
  expect(play).toHaveBeenCalledTimes(2);
  player.onplaying();
  player.onended();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  expect(options.onNotice).not.toHaveBeenCalled();
  expect(speak).not.toHaveBeenCalled();
  call.hangup();
});

it('ignores late player events, timers and play rejections across interruptions and turns', async () => {
  vi.useFakeTimers();
  const { options, mics, speak } = browser();
  const { players, play } = clips();
  const pending = Promise.withResolvers<void>();
  play.mockReturnValueOnce(pending.promise);
  const call = await openGuidedCall(options);
  const [player] = players;
  const { onplaying, onerror, onended } = player;
  call.interrupt();
  expect(player.pause).toHaveBeenCalledOnce();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  call.mute(true);
  call.ask('Can you clarify?');
  player.onplaying();
  mics[0].onspeechstart();
  onplaying();
  onerror();
  onended();
  pending.reject(new Error('Cancelled'));
  await Promise.resolve();
  vi.advanceTimersByTime(5000);
  expect(player.pause).toHaveBeenCalledOnce();
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  expect(options.onNotice).not.toHaveBeenCalled();
  expect(speak).not.toHaveBeenCalled();
  call.hangup();
});

it.each(['barge-in', 'abort'])(
  'does not fall back after %s while loading a clip',
  async (action) => {
    vi.useFakeTimers();
    const { options, controller, mics, speak } = browser();
    const { players } = clips();
    const call = await openGuidedCall(options);
    const { onplaying, onerror, pause } = players[0];
    if (action === 'abort') controller.abort();
    else mics[0].onspeechstart();
    onplaying();
    onerror();
    vi.runAllTimers();
    expect(pause).toHaveBeenCalledOnce();
    expect(options.onPhase).not.toHaveBeenCalledWith('speaking');
    expect(speak).not.toHaveBeenCalled();
    call.hangup();
  },
);

it.each(['timeout', 'reject', 'error'])(
  'uses the best installed English voice on clip %s',
  async (failure) => {
    vi.useFakeTimers();
    const { options, speak } = browser(false);
    options.greeting = 'Visit at 14:00.';
    const { players, play } = clips();
    const voice = { name: 'Serena Premium', lang: 'en-GB', localService: true };
    Object.assign(window.speechSynthesis, {
      getVoices: () => [
        { ...voice, localService: false },
        { ...voice, lang: 'fr-FR' },
        { ...voice, name: 'Boing Natural' },
        { ...voice, name: 'Samantha Compact' },
        voice,
      ],
    });
    if (failure === 'reject') play.mockRejectedValueOnce(new Error('Blocked'));
    const call = await openGuidedCall(options);
    if (failure === 'error') players[0].onerror();
    if (failure === 'timeout') vi.advanceTimersByTime(2100);
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(speak).toHaveBeenCalledOnce();
    expect(speak.mock.calls[0][0]).toMatchObject({
      text: 'Visit at 2 PM.',
      lang: 'en-GB',
      voice,
    });
    expect(options.onLine.mock.calls).toEqual([['guide', options.greeting, true]]);
    expect(options.onNotice).not.toHaveBeenCalled();
    call.hangup();
  },
);

it('never replays a clip through speech synthesis after playback started', async () => {
  const { options, speak } = browser(false);
  const { players } = clips();
  const call = await openGuidedCall(options);
  players[0].onplaying();
  players[0].onerror();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  expect(options.onNotice).toHaveBeenCalledOnce();
  expect(speak).not.toHaveBeenCalled();
  call.hangup();
});

it('uses the compact voice as a last resort and never fetches a remote clip or selects a remote voice', async () => {
  const { options, speak } = browser(false);
  const { clip, players } = clips();
  clip.mockReturnValueOnce('//example.invalid/guide.mp3').mockReturnValue(null);
  const remote = { ...local, name: 'Online Natural', localService: false };
  const voices = [remote, local];
  Object.assign(window.speechSynthesis, { getVoices: () => voices });
  const call = await openGuidedCall(options);
  expect(players).toHaveLength(0);
  expect(speak.mock.calls[0][0]).toMatchObject({ voice: local });
  voices.pop();
  call.ask('And the contract?');
  expect(speak).toHaveBeenCalledOnce();
  expect(options.onLine).toHaveBeenLastCalledWith('guide', reply, true);
  expect(options.onNotice).toHaveBeenCalledOnce();
  call.hangup();
});

it('keeps playing through speaker echo but stops on a distinct final question or manual tap', async () => {
  const { options, mics } = browser();
  options.greeting = 'The work order lists a charge of 3 kilos of refrigerant in this unit.';
  const { players } = clips();
  const call = await openGuidedCall(options);
  const [mic] = mics;
  const [player] = players;
  player.onplaying();
  mic.onspeechstart();
  mic.onresult({ results: [result('a charge of three kilos', false)] });
  const echo = result('a charge of three kilos of refrigerant in this unit');
  mic.onresult({ results: [echo] });
  expect(player.pause).not.toHaveBeenCalled();
  expect(options.onPhase).toHaveBeenLastCalledWith('speaking');
  expect(options.answer).not.toHaveBeenCalled();
  mic.onspeechstart();
  mic.onresult({ results: [echo, result('Why three kilos?')] });
  expect(player.pause).toHaveBeenCalledOnce();
  expect(options.answer).toHaveBeenCalledWith('Why three kilos?');
  player.onplaying();
  call.interrupt();
  expect(player.pause).toHaveBeenCalledTimes(2);
  expect(mic.abort).not.toHaveBeenCalled();
  call.hangup();
});

it('stays text-only until an English voice is explicitly reported as local on a later turn', async () => {
  const { options, speak } = browser(false);
  const voices = vi
    .fn()
    .mockReturnValueOnce([])
    .mockReturnValueOnce([{ name: 'Ava Premium', lang: 'en-US' }])
    .mockReturnValue([local]);
  Object.assign(window.speechSynthesis, { getVoices: voices });
  const call = await openGuidedCall(options);
  expect(options.onLine).toHaveBeenCalledWith('guide', greeting, true);
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');
  call.ask('The part?');
  expect(speak).not.toHaveBeenCalled();
  call.ask('What about stock?');
  expect(voices).toHaveBeenCalledTimes(3);
  expect(speak).toHaveBeenCalledOnce();
  expect(speak.mock.calls[0][0]).toMatchObject({ voice: local, text: reply });
  call.hangup();
});

it('switches clip lookup and speech recognition language safely when reply or caller changes locale', async () => {
  vi.useFakeTimers();
  const { options, mics } = browser();
  const { clip } = clips();
  const onLocale = vi.fn();
  const setGuideLocale = vi.fn();
  const call = await openGuidedCall({
    ...options,
    onLocale,
    setGuideLocale,
    reply: (q) =>
      q.includes('pièce')
        ? { text: 'Il en reste 3 à Paris.', locale: 'fr' }
        : { text: reply, locale: 'en' },
  });
  expect(mics[0].lang).toBe('en-US');
  // Simulate async browser abort before firing onend.
  mics[0].abort.mockImplementationOnce(() => {});
  call.ask('Où est la pièce ?');
  expect(onLocale).toHaveBeenLastCalledWith('fr');
  expect(clip).toHaveBeenLastCalledWith('Il en reste 3 à Paris.', 'fr');
  expect(mics).toHaveLength(1);
  mics[0].onend();
  expect(mics).toHaveLength(2);
  expect(mics[1].lang).toBe('fr-FR');
  // Fallback timer also restarts if a browser skips onend after abort().
  mics[1].abort.mockImplementationOnce(() => {});
  call.setLocale?.('en');
  expect(setGuideLocale).toHaveBeenCalledWith('en');
  expect(onLocale).toHaveBeenLastCalledWith('en');
  expect(mics).toHaveLength(2);
  vi.advanceTimersByTime(150);
  expect(mics).toHaveLength(3);
  expect(mics[2].lang).toBe('en-US');
  call.hangup();
});

it('ignores short interim transcripts (< 6 chars) while a clip is playing', async () => {
  const { options, mics } = browser();
  const { players } = clips();
  const call = await openGuidedCall(options);
  players[0].onplaying();
  mics[0].onresult({ results: [result('uh oh', false)] });
  expect(players[0].pause).not.toHaveBeenCalled();
  mics[0].onresult({ results: [result('Where is stock', false)] });
  expect(players[0].pause).toHaveBeenCalledOnce();
  call.hangup();
});

it('skips playback in silent mode and supports askRemote with stale-turn protection', async () => {
  const { options, speak } = browser(false);
  const first = Promise.withResolvers<{ text: string; locale: 'en' | 'fr' } | null>();
  const second = Promise.withResolvers<{ text: string; locale: 'en' | 'fr' } | null>();
  const askRemote = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockRejectedValueOnce(new Error('offline'));
  const call = await openGuidedCall({ ...options, silent: true, askRemote });
  expect(speak).not.toHaveBeenCalled();
  expect(options.onPhase).toHaveBeenLastCalledWith('listening');

  call.ask('First question');
  expect(options.onPhase).toHaveBeenLastCalledWith('thinking');
  call.ask('Second question');
  first.resolve({ text: 'Stale reply', locale: 'en' });
  await Promise.resolve();
  await Promise.resolve();
  expect(options.onLine).not.toHaveBeenCalledWith('guide', 'Stale reply', true);

  second.resolve({ text: 'Réponse directe', locale: 'fr' });
  await vi.waitFor(() =>
    expect(options.onLine).toHaveBeenCalledWith('guide', 'Réponse directe', true),
  );
  expect(speak).not.toHaveBeenCalled();

  call.setSilent?.(false);
  call.ask('Fallback question');
  await vi.waitFor(() => expect(options.onLine).toHaveBeenCalledWith('guide', reply, true));
  call.hangup();
});
