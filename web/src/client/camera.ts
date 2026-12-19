const DEFAULT_ERROR = 'Camera unavailable. The call will continue without video.';
const UNSUPPORTED_ERROR = 'Camera access is not supported in this browser.';
const DIFF_WIDTH = 16;
const DIFF_HEIGHT = 12;
const DIFF_THRESHOLD = 4;
const HEARTBEAT_MS = 5000;

function errorName(error: unknown): string {
  if (error instanceof Error) return error.name;
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return String((error as { name: unknown }).name);
  }
  return '';
}

function stopStream(stream: MediaStream | undefined) {
  stream?.getTracks().forEach((track) => track?.stop());
}

export function cameraErrorMessage(error: unknown): string {
  switch (errorName(error)) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera access was denied. Allow camera permission in your browser settings.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera is busy in another app. Close it and try again.';
    case 'OverconstrainedError':
      return 'The camera could not match the requested settings.';
    case 'SecurityError':
      return 'Camera access requires a secure HTTPS connection.';
    default:
      return DEFAULT_ERROR;
  }
}

export async function requestCameraStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(UNSUPPORTED_ERROR);
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
    });
  } catch (error) {
    if (errorName(error) === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    throw error;
  }
}

export async function startCamera(
  signal: AbortSignal,
  send: (jpeg: string) => void,
  unavailable: (reason: string) => void,
  onStream?: (stream: MediaStream | null) => void,
  streamPromise?: Promise<MediaStream>,
) {
  if (signal.aborted) {
    void streamPromise?.then(stopStream, () => undefined);
    return;
  }
  if (!streamPromise && !navigator.mediaDevices?.getUserMedia) {
    unavailable(UNSUPPORTED_ERROR);
    return;
  }
  // Request the camera before any await so browsers keep the originating tap gesture.
  const request = streamPromise ?? requestCameraStream();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute?.('playsinline', '');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    void request.then(stopStream, () => undefined);
    return unavailable(DEFAULT_ERROR);
  }
  const candidateScratch = document.createElement('canvas');
  const scratch = candidateScratch === canvas ? null : candidateScratch;
  if (scratch) {
    scratch.width = DIFF_WIDTH;
    scratch.height = DIFF_HEIGHT;
  }
  const scratchCtx = scratch?.getContext?.('2d') ?? null;
  let previousLuma: Uint8ClampedArray | null = null;
  let lastSentAt = 0;
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;

  function nextLumaIfChanged(): { send: boolean; luma: Uint8ClampedArray | null; now: number } {
    const now = Date.now();
    if (!scratchCtx || typeof scratchCtx.getImageData !== 'function') {
      return { send: true, luma: null, now };
    }
    scratchCtx.drawImage(canvas, 0, 0, DIFF_WIDTH, DIFF_HEIGHT);
    const image = scratchCtx.getImageData(0, 0, DIFF_WIDTH, DIFF_HEIGHT);
    const pixels = DIFF_WIDTH * DIFF_HEIGHT;
    if (!image?.data || image.data.length < pixels * 4) {
      return { send: true, luma: null, now };
    }
    const current = new Uint8ClampedArray(pixels);
    let diff = 0;
    for (let i = 0; i < pixels; i++) {
      const offset = i * 4;
      const luma = Math.round(
        0.299 * image.data[offset] +
          0.587 * image.data[offset + 1] +
          0.114 * image.data[offset + 2],
      );
      current[i] = luma;
      if (previousLuma) diff += Math.abs(luma - previousLuma[i]);
    }
    const changed =
      !previousLuma || diff / pixels >= DIFF_THRESHOLD || now - lastSentAt >= HEARTBEAT_MS;
    return { send: changed, luma: current, now };
  }

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    clearTimeout(timer);
    stopStream(stream);
    video.srcObject = null;
    canvas.width = canvas.height = 0;
    if (scratch) scratch.width = scratch.height = 0;
    previousLuma = null;
    onStream?.(null);
  }

  function failed(reason = DEFAULT_ERROR) {
    if (closed) return;
    close();
    if (!signal.aborted) unavailable(reason);
  }

  function capture() {
    if (closed) return;
    try {
      const { videoWidth: width, videoHeight: height } = video;
      if (video.readyState >= 2 && width && height) {
        const scale = Math.min(1, 640 / Math.max(width, height));
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        context!.drawImage(video, 0, 0, canvas.width, canvas.height);
        const decision = nextLumaIfChanged();
        if (decision.send) {
          const url = canvas.toDataURL('image/jpeg', 0.72);
          if (url.startsWith('data:image/jpeg;base64,')) {
            if (decision.luma) previousLuma = decision.luma;
            lastSentAt = decision.now;
            send(url.split(',')[1]);
          }
        }
      }
      if (!closed) timer = setTimeout(capture, 1000);
    } catch {
      failed();
    }
  }

  try {
    stream = await request;
    if (signal.aborted) return close();
    signal.addEventListener('abort', close, { once: true });
    const track = stream.getVideoTracks()[0];
    if (track) track.onended = () => failed();
    onStream?.(stream);
    video.srcObject = stream;
    await video.play();
    capture();
  } catch (error) {
    if (signal.aborted) return close();
    failed(cameraErrorMessage(error));
  }
}
