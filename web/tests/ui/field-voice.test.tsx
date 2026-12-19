import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NOTE_SECONDS } from '@/contracts/call';
import { Capture, createVoiceTurn } from '@/features/field/capture';

type Options = Parameters<typeof createVoiceTurn>[0];

function setup() {
  const stop = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const options = {
    jobId: 'PLAN-2026-0001',
    voice: true,
    transcribe: true,
    camera: true,
    openCapture: vi.fn<Options['openCapture']>().mockResolvedValue({ stop }),
    onBusy: vi.fn(),
    onText: vi.fn(),
    onDone: vi.fn(),
    onPhase: vi.fn(),
    onLevel: vi.fn(),
    onNotice: vi.fn(),
  };
  return { options, stop, turn: createVoiceTurn(options) };
}

describe('Field dictation', () => {
  it('never requests permission on render and hides the legacy camera checkbox', () => {
    const { options } = setup();
    const markup = renderToStaticMarkup(<Capture {...options} />);
    expect(markup).toContain('Dictate work order');
    expect(markup).toContain('Click to start');
    expect(markup).toContain('2 min max');
    expect(markup).toContain('Need the camera? Use Call companion.');
    expect(markup).not.toContain('With camera');
    const audio = renderToStaticMarkup(<Capture {...options} voice={false} />);
    expect(audio).toContain('Dictate work order');
    expect(audio).not.toContain('With camera');
    const unavailable = renderToStaticMarkup(
      <Capture {...options} voice={false} transcribe={false} />,
    );
    expect(unavailable).not.toContain('<button');
    expect(unavailable).toContain('type the work order');
    expect(options.openCapture).not.toHaveBeenCalled();
  });

  it('keeps cumulative text through finalization but stops updating the meter on release', async () => {
    const { turn, options, stop } = setup();
    await turn.start();
    const input = options.openCapture.mock.calls[0][0];
    input.onLevel(0.25);
    input.onText('The board');
    stop.mockImplementationOnce(async () => {
      input.onLevel(0.5);
      input.onText('The board was not installed.');
    });
    await Promise.all([turn.stop(), turn.stop()]);
    input.onText('Too late');
    expect(stop).toHaveBeenCalledOnce();
    expect(options.onText.mock.calls).toEqual([['The board'], ['The board was not installed.']]);
    expect(options.onLevel.mock.calls.flat().filter(Boolean)).toEqual([0.25]);
    expect(options.onLevel).toHaveBeenLastCalledWith(0);
    expect(options.onBusy.mock.calls).toEqual([[true], [false]]);
    expect(options.onDone).toHaveBeenCalledWith('The board was not installed.');
    expect(input.signal.aborted).toBe(false);
  });

  it('aborts an opening request on early release and ignores late callbacks', async () => {
    const { turn, options, stop } = setup();
    const opening = turn.start();
    const input = options.openCapture.mock.calls[0][0];
    await turn.stop();
    await opening;
    input.onText('Too late');
    input.onError('Microphone');
    expect(input.signal.aborted).toBe(true);
    expect(stop).not.toHaveBeenCalled();
    expect(options.onText).not.toHaveBeenCalled();
    expect(options.onNotice.mock.calls).toEqual([['early']]);
    expect(options.onBusy.mock.calls).toEqual([[true], [false]]);
  });

  it('does not retry a blocked microphone or overwrite a typed note', async () => {
    const { turn, options } = setup();
    options.openCapture.mockRejectedValueOnce(new Error('NotAllowedError'));
    await turn.start();
    expect(options.openCapture).toHaveBeenCalledOnce();
    expect(options.onText).not.toHaveBeenCalled();
    expect(options.onNotice).toHaveBeenCalledWith('microphone');
    expect(options.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('keeps listening after camera refusal and cancels on teardown', async () => {
    const { turn, options } = setup();
    await turn.start();
    const input = options.openCapture.mock.calls[0][0];
    input.onError('Camera unavailable.');
    expect(options.onNotice).toHaveBeenCalledWith('camera');
    expect(input.signal.aborted).toBe(false);
    input.onText('To check.');
    expect(options.onText).toHaveBeenCalledWith('To check.');
    turn.cancel();
    expect(input.signal.aborted).toBe(true);
    expect(options.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('ends a hands-free note at the recording limit and reports silence', async () => {
    vi.useFakeTimers();
    try {
      const { options, stop } = setup();
      const turn = createVoiceTurn({ ...options, camera: false });
      await turn.start();
      expect(options.openCapture.mock.calls[0][0].camera).toBe(false);
      await vi.advanceTimersByTimeAsync((NOTE_SECONDS - 1) * 1000);
      expect(stop).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(stop).toHaveBeenCalledOnce();
      expect(options.onNotice).toHaveBeenCalledWith('silence');
      expect(options.onDone).not.toHaveBeenCalled();
      expect(options.onBusy).toHaveBeenLastCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
