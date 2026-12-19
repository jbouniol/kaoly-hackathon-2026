import { Loader2, Mic, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NOTE_SECONDS } from '@/contracts/call';
import { Button } from '@/ui/primitives/button';
import styles from './capture.module.css';

type CaptureHandle = { stop: () => Promise<void> };
type CaptureProps = {
  jobId: string;
  paired?: boolean;
  blocked?: boolean;
  voice: boolean;
  transcribe: boolean;
  openCapture: (options: {
    jobId: string;
    voice: boolean;
    transcribe: boolean;
    camera: boolean;
    signal: AbortSignal;
    onText: (text: string) => void;
    onLevel: (level: number) => void;
    onError: (message: string) => void;
  }) => Promise<CaptureHandle>;
  onText: (cumulativeText: string) => void;
  onDone?: (finalText: string) => void;
  onBusy: (active: boolean) => void;
};

const maxTurnSeconds = NOTE_SECONDS;
const maxTurnLabel =
  maxTurnSeconds % 60 === 0 ? `${maxTurnSeconds / 60} min max` : `${maxTurnSeconds} s max`;
const maxClock = `${Math.floor(maxTurnSeconds / 60)}:${(maxTurnSeconds % 60).toString().padStart(2, '0')}`;

const notices = {
  microphone: 'Microphone unavailable. Allow access or type the work order.',
  camera: 'Camera unavailable. You can keep dictating.',
  interrupted: 'Dictation interrupted. Try again or type the work order.',
  early: 'Stopped before the microphone was ready. Click again to start.',
  silence: 'No speech detected. Try again or type the work order.',
};
type Notice = keyof typeof notices;
type Phase = 'idle' | 'opening' | 'listening' | 'stopping';

type TurnOptions = CaptureProps & {
  camera: boolean;
  onPhase: (phase: Phase) => void;
  onNotice: (notice: Notice) => void;
  onLevel: (level: number) => void;
};

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.min(seconds, maxTurnSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// A normal stop still accepts the final words. Cancellation discards every late callback.
export function createVoiceTurn({
  jobId,
  voice,
  transcribe,
  camera,
  openCapture,
  onText,
  onDone,
  onBusy,
  onPhase,
  onNotice,
  onLevel,
}: TurnOptions) {
  const controller = new AbortController();
  let handle: CaptureHandle | undefined;
  let phase: Phase | undefined;
  let latestText = '';
  let heard = false;
  let cancelled = false;
  let limit: ReturnType<typeof setTimeout> | undefined;

  function change(next: Phase) {
    clearTimeout(limit);
    phase = next;
    onPhase(next);
  }

  function finish(notice?: Notice) {
    if (phase === 'idle') return;
    change('idle');
    onLevel(0);
    if (notice) onNotice(notice);
    onBusy(false);
    if (!cancelled && !notice && latestText) {
      onDone?.(latestText);
    }
  }

  function cancel(notice?: Notice) {
    cancelled = true;
    finish(notice);
    controller.abort();
  }

  async function start() {
    if (phase) return;
    change('opening');
    onBusy(true);
    try {
      handle = await openCapture({
        jobId,
        voice,
        transcribe,
        camera: voice && camera,
        signal: controller.signal,
        onText(text) {
          const clean = text.trim();
          if (phase === 'idle' || !clean) return;
          heard = true;
          latestText = clean;
          onText(text);
        },
        onLevel(level) {
          if (phase === 'listening' && Number.isFinite(level))
            onLevel(Math.max(0, Math.min(1, level)));
        },
        onError(message) {
          if (phase === 'idle') return;
          if (camera && /camera/i.test(message)) {
            onNotice('camera');
            return;
          }
          if (/no speech detected/i.test(message)) return cancel('silence');
          cancel(phase === 'opening' ? 'microphone' : 'interrupted');
        },
      });
      if (controller.signal.aborted) return;
      change('listening');
      limit = setTimeout(stop, maxTurnSeconds * 1000);
    } catch {
      cancel('microphone');
    }
  }

  async function stop() {
    if (phase === 'opening') return cancel('early');
    if (phase !== 'listening' || !handle) return;
    change('stopping');
    onLevel(0);
    try {
      await handle.stop();
      finish(heard ? undefined : 'silence');
    } catch {
      cancel('interrupted');
    }
  }

  return {
    start,
    stop,
    cancel,
    get active() {
      return phase !== 'idle';
    },
  };
}

export function Capture(props: CaptureProps) {
  if (!props.voice && !props.transcribe) {
    return (
      <p className={styles.unavailable}>Dictation unavailable. You can type the work order.</p>
    );
  }
  return <VoiceControls key={props.jobId} {...props} />;
}

function VoiceControls(props: CaptureProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const level = useRef<HTMLSpanElement>(null);
  const turn = useRef<ReturnType<typeof createVoiceTurn> | null>(null);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
  }, [props]);

  useEffect(() => {
    if (phase !== 'listening') return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    const leave = () => turn.current?.cancel('interrupted');
    const onVisibility = () => {
      if (document.hidden) leave();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leave);
      turn.current?.cancel();
    };
  }, []);

  function toggle() {
    const current = propsRef.current;
    if (current.blocked) return;
    if (turn.current?.active) {
      if (phase === 'listening') void turn.current.stop();
      return;
    }
    turn.current?.cancel();
    setNotice(null);
    setElapsed(0);
    turn.current = createVoiceTurn({
      jobId: current.jobId,
      voice: current.voice,
      transcribe: current.transcribe,
      camera: false,
      openCapture: (options) => propsRef.current.openCapture(options),
      onText: (text) => propsRef.current.onText(text),
      onDone: (text) => propsRef.current.onDone?.(text),
      onBusy: (busy) => propsRef.current.onBusy(busy),
      onPhase(next) {
        if (next === 'listening') setElapsed(0);
        setPhase(next);
      },
      onNotice(issue) {
        setNotice(issue);
      },
      onLevel(value) {
        if (level.current) level.current.style.transform = `scaleX(${value})`;
      },
    });
    void turn.current.start();
  }

  function discard() {
    turn.current?.cancel();
    setNotice(null);
    setElapsed(0);
  }

  const opening = phase === 'opening';
  const listening = phase === 'listening';
  const stopping = phase === 'stopping';
  const active = phase !== 'idle';

  const label = opening
    ? 'Opening microphone…'
    : listening
      ? 'Stop & transcribe'
      : stopping
        ? 'Transcribing…'
        : 'Dictate work order';

  const caption = opening
    ? 'Allow microphone access if prompted'
    : listening
      ? `${formatClock(elapsed)} / ${maxClock} · Speak in EN or FR`
      : stopping
        ? 'Preparing your work order…'
        : `Click to start · ${maxTurnLabel}`;

  return (
    <div className={props.paired ? styles.paired : styles.controls}>
      <Button
        type="button"
        variant={listening ? 'primary' : 'secondary'}
        className={listening ? `${styles.microphone} ${styles.recording}` : styles.microphone}
        disabled={opening || stopping || props.blocked}
        aria-pressed={listening}
        aria-busy={opening || stopping || undefined}
        onClick={toggle}
      >
        {opening || stopping ? (
          <Loader2 aria-hidden size={22} className="animate-spin" />
        ) : listening ? (
          <Square aria-hidden size={20} fill="currentColor" />
        ) : (
          <Mic aria-hidden size={24} />
        )}
        <span className={styles.copy}>
          <span className={styles.titleRow}>
            {listening && <span className={styles.recDot} aria-hidden />}
            {label}
          </span>
          <span aria-hidden className={styles.caption}>
            {caption}
          </span>
        </span>
        <span ref={level} aria-hidden className={styles.level} />
      </Button>
      <span className="sr-only" role="status">
        {label} — {caption}
      </span>
      <div className={styles.options}>
        {active && !stopping ? (
          <Button type="button" variant="plain" className={styles.cancelBtn} onClick={discard}>
            <X aria-hidden size={15} />
            Cancel
          </Button>
        ) : (
          <p className={styles.hint}>
            {stopping
              ? 'Converting speech into a structured note…'
              : 'Need the camera? Use Call companion.'}
          </p>
        )}
      </div>
      {notice && (notice !== 'camera' || active) && (
        <p role="alert" className={styles.notice}>
          {notices[notice]}
        </p>
      )}
    </div>
  );
}
