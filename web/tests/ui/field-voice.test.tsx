import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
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
    onPhase: vi.fn(),
    onLevel: vi.fn(),
    onNotice: vi.fn(),
  };
  return { options, stop, turn: createVoiceTurn(options) };
}

describe('Field dictation', () => {
  it('never requests permission on render and only offers a camera with voice enabled', () => {
    const { options } = setup();
    const markup = renderToStaticMarkup(<Capture {...options} />);
    expect(markup).toContain('Dicter mon bon');
    expect(markup).toContain('Démarrer sans maintenir');
    expect(markup).toContain('Avec caméra');
    expect(markup).not.toContain('checked=');
    const audio = renderToStaticMarkup(<Capture {...options} voice={false} />);
    expect(audio).toContain('Dicter mon bon');
    expect(audio).not.toContain('Avec caméra');
    const unavailable = renderToStaticMarkup(
      <Capture {...options} voice={false} transcribe={false} />,
    );
    expect(unavailable).not.toContain('<button');
    expect(unavailable).toContain('écrire le bon');
    expect(options.openCapture).not.toHaveBeenCalled();
  });

  it('keeps cumulative text through finalization but stops updating the meter on release', async () => {
    const { turn, options, stop } = setup();
    await turn.start();
    const input = options.openCapture.mock.calls[0][0];
    input.onLevel(0.25);
    input.onText('La carte');
    stop.mockImplementationOnce(async () => {
      input.onLevel(0.5);
      input.onText('La carte n’a pas été posée.');
    });
    await Promise.all([turn.stop(), turn.stop()]);
    input.onText('Too late');
    expect(stop).toHaveBeenCalledOnce();
    expect(options.onText.mock.calls).toEqual([['La carte'], ['La carte n’a pas été posée.']]);
    expect(options.onLevel.mock.calls.flat().filter(Boolean)).toEqual([0.25]);
    expect(options.onLevel).toHaveBeenLastCalledWith(0);
    expect(options.onBusy.mock.calls).toEqual([[true], [false]]);
    expect(input.signal.aborted).toBe(false);
  });

  it('aborts an opening request on early release and ignores late callbacks', async () => {
    const { turn, options, stop } = setup();
    const opening = turn.start();
    const input = options.openCapture.mock.calls[0][0];
    await turn.stop();
    await opening;
    input.onText('Too late');
    input.onError('Micro');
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
    input.onError('Caméra indisponible.');
    expect(options.onNotice).toHaveBeenCalledWith('camera');
    expect(input.signal.aborted).toBe(false);
    input.onText('À vérifier.');
    expect(options.onText).toHaveBeenCalledWith('À vérifier.');
    turn.cancel();
    expect(input.signal.aborted).toBe(true);
    expect(options.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('ends a hands-free note at the recording limit and reports silence', async () => {
    vi.useFakeTimers();
    try {
      const { options, stop } = setup();
      const turn = createVoiceTurn({ ...options, voice: false });
      await turn.start();
      expect(options.openCapture.mock.calls[0][0].camera).toBe(false);
      await vi.advanceTimersByTimeAsync(45_000);
      expect(stop).toHaveBeenCalledOnce();
      expect(options.onNotice).toHaveBeenCalledWith('silence');
      expect(options.onBusy).toHaveBeenLastCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
