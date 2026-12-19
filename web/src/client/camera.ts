export async function startCamera(
  signal: AbortSignal,
  send: (jpeg: string) => void,
  unavailable: () => void,
) {
  if (signal.aborted) return;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return unavailable();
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
  }

  function failed() {
    if (closed) return;
    close();
    if (!signal.aborted) unavailable();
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
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
    });
    if (signal.aborted) return close();
    signal.addEventListener('abort', close, { once: true });
    stream.getVideoTracks()[0].onended = failed;
    video.srcObject = stream;
    await video.play();
    capture();
  } catch {
    failed();
  }
}
