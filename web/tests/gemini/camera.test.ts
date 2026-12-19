import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraErrorMessage, requestCameraStream, startCamera } from '@/client/camera';

const getUserMedia = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cameraErrorMessage', () => {
  it.each([
    ['NotAllowedError', /denied/i],
    ['PermissionDeniedError', /denied/i],
    ['NotFoundError', /no camera/i],
    ['DevicesNotFoundError', /no camera/i],
    ['NotReadableError', /busy/i],
    ['TrackStartError', /busy/i],
    ['OverconstrainedError', /requested settings/i],
    ['SecurityError', /https/i],
  ])('returns a clear message for %s', (name, pattern) => {
    expect(cameraErrorMessage(new DOMException('fail', name))).toMatch(pattern);
  });

  it('falls back to the default message for unknown errors', () => {
    expect(cameraErrorMessage(new Error('boom'))).toMatch(/camera unavailable/i);
    expect(cameraErrorMessage('boom')).toMatch(/camera unavailable/i);
    expect(cameraErrorMessage(null)).toMatch(/camera unavailable/i);
  });
});

describe('requestCameraStream', () => {
  it('retries with generic video: true on OverconstrainedError', async () => {
    const stream = { getTracks: () => [], getVideoTracks: () => [] };
    getUserMedia
      .mockRejectedValueOnce(new DOMException('constraints', 'OverconstrainedError'))
      .mockResolvedValueOnce(stream);

    await expect(requestCameraStream()).resolves.toBe(stream);
    expect(getUserMedia.mock.calls).toEqual([
      [{ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } } }],
      [{ audio: false, video: true }],
    ]);
  });

  it('rethrows non-OverconstrainedError failures without retrying', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await expect(requestCameraStream()).rejects.toThrow();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
});

describe('startCamera', () => {
  it('skips unchanged frames until mad >= 4 or the 5 s heartbeat elapses', async () => {
    vi.useFakeTimers();
    let brightness = 100;
    let canvasCount = 0;
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }], getVideoTracks: () => [] };
    const video = { videoWidth: 640, videoHeight: 480, readyState: 3, play: vi.fn() };
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag === 'video') return video;
        canvasCount += 1;
        if (canvasCount === 1) {
          return {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: vi.fn() }),
            toDataURL: () => `data:image/jpeg;base64,F${brightness}`,
          };
        }
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            drawImage: vi.fn(),
            getImageData: () => {
              const data = new Uint8ClampedArray(16 * 12 * 4);
              for (let i = 0; i < data.length; i += 4) {
                data[i] = brightness;
                data[i + 1] = brightness;
                data[i + 2] = brightness;
                data[i + 3] = 255;
              }
              return { data };
            },
          }),
        };
      },
    });

    const controller = new AbortController();
    const send = vi.fn();
    const unavailable = vi.fn();
    await startCamera(
      controller.signal,
      send,
      unavailable,
      undefined,
      Promise.resolve(stream as unknown as MediaStream),
    );
    // Initial frame is always sent and empty getVideoTracks() does not throw.
    expect(unavailable).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);

    // Tiny change (mad = 2 < 4) is skipped.
    brightness = 102;
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(1);

    // After 5 seconds total without sending, heartbeat sends anyway.
    vi.advanceTimersByTime(4000);
    expect(send).toHaveBeenCalledTimes(2);

    // Large change (mad = 40 >= 4) sends on the next tick.
    brightness = 142;
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(3);

    controller.abort();
    expect(stop).toHaveBeenCalledOnce();
  });
});
