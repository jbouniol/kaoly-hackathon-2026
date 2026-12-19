const DEFAULT_ERROR = 'Camera unavailable. The call will continue without video.';

export function cameraErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  switch (name) {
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

export async function startCamera(
  signal: AbortSignal,
  send: (jpeg: string) => void,
  unavailable: (reason: string) => void,
  onStream?: (stream: MediaStream | null) => void,
) {
  if (signal.aborted) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    unavailable('Camera access is not supported in this browser.');
    return;
  }
  // Request the camera before any await so browsers keep the originating tap gesture.
  const request = navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
  });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute?.('playsinline', '');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    void request.then(
      (opened) => opened.getTracks().forEach((track) => track.stop()),
      () => undefined,
    );
    return unavailable(DEFAULT_ERROR);
  }
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    canvas.width = canvas.height = 0;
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
        const url = canvas.toDataURL('image/jpeg', 0.72);
        if (url.startsWith('data:image/jpeg;base64,')) send(url.split(',')[1]);
      }
      if (!closed) timer = setTimeout(capture, 1000);
    } catch {
      failed();
    }
  }

  try {
    try {
      stream = await request;
    } catch (error) {
      if (signal.aborted) return close();
      if (error instanceof Error && error.name === 'OverconstrainedError') {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } else {
        throw error;
      }
    }
    if (signal.aborted) return close();
    signal.addEventListener('abort', close, { once: true });
    stream.getVideoTracks()[0].onended = () => failed();
    onStream?.(stream);
    video.srcObject = stream;
    await video.play();
    capture();
  } catch (error) {
    if (signal.aborted) return close();
    failed(cameraErrorMessage(error));
  }
}
