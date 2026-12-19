import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { CALL_SECONDS, type CallHandle, type CallOptions } from '@/contracts/call';
import { jobSchema } from '@/contracts/snapshot';
import { readFileSync } from 'node:fs';
import { openCall } from '@/client/call';
import { openGuidedCall } from '@/client/guided-call';
import { openLiveCall } from '@/client/live-call';
vi.mock('@/client/live-call', () => ({ openLiveCall: vi.fn() }));
vi.mock('@/client/guided-call', () => ({
  openGuidedCall: vi.fn(),
  guidedSpeechAvailable: () => true,
}));
const job = jobSchema.parse(JSON.parse(readFileSync('generated/v1/jobs.json', 'utf8'))[0]);
function options(mode: CallOptions['mode'] = 'guided'): CallOptions {
  return {
    mode,
    job,
    signal: new AbortController().signal,
    onLine: vi.fn(),
    onPhase: vi.fn(),
    onNotice: vi.fn(),
    onEnd: vi.fn(),
    onLevel: vi.fn(),
  };
}
function controls(): CallHandle {
  return {
    interrupt: vi.fn(),
    ask: vi.fn(),
    mute: vi.fn(),
    camera: vi.fn(),
    setSilent: vi.fn(),
    hangup: vi.fn(),
  };
}
let handle: CallHandle;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  handle = controls();
  vi.mocked(openGuidedCall).mockResolvedValue(handle);
  vi.mocked(openLiveCall).mockResolvedValue(handle);
});
afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('Call lifecycle', () => {
  it('answers without a microphone or server when text was requested', async () => {
    const config = options('text');
    const active = await openCall(config);
    expect(openGuidedCall).toHaveBeenCalledWith(expect.objectContaining({ speech: false }));
    expect(openLiveCall).not.toHaveBeenCalled();
    active.camera(true);
    active.ask('   ');
    active.ask('  Where? ');
    expect(handle.camera).not.toHaveBeenCalled();
    expect(handle.ask).toHaveBeenCalledExactlyOnceWith('Where?');
    active.interrupt();
    active.mute(true);
    expect(handle.interrupt).toHaveBeenCalledOnce();
    expect(handle.mute).toHaveBeenCalledWith(true);
    active.hangup();
    active.hangup();
    active.ask('late');
    expect(handle.hangup).toHaveBeenCalledOnce();
    expect(handle.ask).toHaveBeenCalledOnce();
    expect(config.onEnd).toHaveBeenCalledExactlyOnceWith('hangup');
  });
  it('stops live input in background and cannot reopen the camera', async () => {
    const config = options('live');
    const call = await openCall(config);
    call.camera(true);
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    call.camera(true);
    vi.advanceTimersByTime(100_000);
    expect(handle.camera).toHaveBeenCalledOnce();
    expect(handle.hangup).toHaveBeenCalledOnce();
    expect(config.onEnd).toHaveBeenCalledExactlyOnceWith('hidden');
    expect(vi.mocked(openLiveCall).mock.calls[0][0].signal.aborted).toBe(true);
  });
  it('ends an old call before opening another and enforces the duration cap', async () => {
    const previous = options();
    await openCall(previous);
    const next = options();
    await openCall(next);
    expect(previous.onEnd).toHaveBeenCalledExactlyOnceWith('hangup');
    vi.advanceTimersByTime(CALL_SECONDS * 1000);
    expect(next.onEnd).toHaveBeenCalledExactlyOnceWith('timeout');
  });
  it('does not silently switch services if the live connection fails', async () => {
    vi.mocked(openLiveCall).mockRejectedValueOnce(new Error('No session'));
    await expect(openCall(options('live'))).rejects.toThrow('No session');
    expect(openGuidedCall).not.toHaveBeenCalled();
    expect(vi.mocked(openLiveCall).mock.calls[0][0].signal.aborted).toBe(true);
  });
  it('forwards camera to live calls and silent/askRemote to text calls', async () => {
    const live = await openCall({ ...options('live'), camera: true });
    expect(openLiveCall).toHaveBeenCalledWith(expect.objectContaining({ camera: true }));
    live.hangup();

    const askRemote = vi.fn().mockResolvedValue(null);
    const text = await openCall({ ...options('text'), silent: true, askRemote });
    expect(openGuidedCall).toHaveBeenCalledWith(
      expect.objectContaining({ speech: false, silent: true, askRemote }),
    );
    text.setSilent?.(false);
    expect(handle.setSilent).toHaveBeenCalledWith(false);
    text.hangup();
  });
  it('closes a connection granted after navigation', async () => {
    const pending = Promise.withResolvers<CallHandle>();
    vi.mocked(openLiveCall).mockReturnValueOnce(pending.promise);
    const config = options('live');
    const opening = openCall(config);
    await vi.waitFor(() => expect(openLiveCall).toHaveBeenCalledOnce());
    window.dispatchEvent(new Event('popstate'));
    pending.resolve(handle);
    await expect(opening).rejects.toThrow('Call ended');
    expect(handle.hangup).toHaveBeenCalledOnce();
    expect(config.onEnd).toHaveBeenCalledExactlyOnceWith('hidden');
  });
});
