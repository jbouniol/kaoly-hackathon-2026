import { Mic, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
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
  onBusy: (active: boolean) => void;
};

const maxTurnSeconds = 45;
const notices = {
  microphone: 'Micro indisponible. Vous pouvez écrire le bon.',
  camera: 'Caméra indisponible. Vous pouvez continuer à dicter.',
  interrupted: 'Dictée interrompue. Vérifiez votre texte ou écrivez le bon.',
  early: 'Le micro n’était pas encore prêt. Essayez « Démarrer » pour dicter sans maintenir.',
  silence: 'Aucune parole reconnue. Réessayez ou écrivez le bon.',
};
type Notice = keyof typeof notices;
type Phase = 'idle' | 'opening' | 'listening' | 'stopping';

type TurnOptions = CaptureProps & {
  camera: boolean;
  onPhase: (phase: Phase) => void;
  onNotice: (notice: Notice) => void;
  onLevel: (level: number) => void;
};

// A normal stop still accepts the final words. Cancellation discards every late callback.
export function createVoiceTurn({
  jobId,
  voice,
  transcribe,
  camera,
  openCapture,
  onText,
  onBusy,
  onPhase,
  onNotice,
  onLevel,
}: TurnOptions) {
  const controller = new AbortController();
  let handle: CaptureHandle | undefined;
  let phase: Phase | undefined;
  let heard = false;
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
  }

  function cancel(notice?: Notice) {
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
          if (phase === 'idle' || !text.trim()) return;
          heard = true;
          onText(text);
        },
        onLevel(level) {
          if (phase === 'listening' && Number.isFinite(level))
            onLevel(Math.max(0, Math.min(1, level)));
        },
        onError(message) {
          if (phase === 'idle') return;
          if (camera && /cam[eé]ra/i.test(message)) {
            onNotice('camera');
            return;
          }
          if (/aucune parole/i.test(message)) return cancel('silence');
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
    return <p className={styles.unavailable}>Dictée indisponible. Vous pouvez écrire le bon.</p>;
  }
  return <VoiceControls key={props.jobId} {...props} />;
}

function VoiceControls(props: CaptureProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [camera, setCamera] = useState(false);
  const level = useRef<HTMLSpanElement>(null);
  const turn = useRef<ReturnType<typeof createVoiceTurn> | null>(null);
  const pointer = useRef<number | null>(null);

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

  function toggle(pointerId: number | null = null) {
    if (props.blocked) return;
    if (turn.current?.active) {
      void turn.current.stop();
      return;
    }
    turn.current?.cancel();
    setNotice(null);
    pointer.current = pointerId;
    turn.current = createVoiceTurn({
      ...props,
      camera,
      onPhase(next) {
        if (next === 'idle') pointer.current = null;
        setPhase(next);
      },
      onNotice(issue) {
        if (issue === 'camera' || issue === 'microphone') setCamera(false);
        setNotice(issue);
      },
      onLevel(value) {
        if (level.current) level.current.style.transform = `scaleX(${value})`;
      },
    });
    void turn.current.start();
  }

  function press(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || pointer.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    toggle(event.pointerId);
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId === pointer.current) void turn.current?.stop();
  }

  const active = phase !== 'idle';
  const stopping = phase === 'stopping';
  const caption = {
    idle: `Maintenez puis relâchez · ${maxTurnSeconds} s max`,
    opening: 'Ouverture du micro…',
    listening: 'Micro ouvert',
    stopping: 'Fin de la dictée…',
  }[phase];

  return (
    <div className={props.paired ? styles.paired : styles.controls}>
      <Button
        type="button"
        variant={active ? 'primary' : 'secondary'}
        className={styles.microphone}
        disabled={stopping || props.blocked}
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => {
          if (event.detail === 0) toggle();
        }}
      >
        {active ? <Square aria-hidden size={24} /> : <Mic aria-hidden size={28} />}
        <span>
          {active ? 'Terminer la dictée' : 'Dicter mon bon'}
          <span aria-hidden className={styles.caption}>
            {props.paired && !active ? `Maintenir · ${maxTurnSeconds} s max` : caption}
          </span>
        </span>
        <span ref={level} aria-hidden className={styles.level} />
      </Button>
      <span className="sr-only" role="status">
        {caption}
      </span>
      <div className={styles.options}>
        <Button
          type="button"
          variant="plain"
          disabled={stopping || props.blocked}
          onClick={() => toggle()}
        >
          {active ? <Square aria-hidden size={16} /> : <Play aria-hidden size={16} />}
          {active ? 'Terminer' : 'Démarrer sans maintenir'}
        </Button>
        {props.voice && (
          <label className={styles.camera}>
            <input
              type="checkbox"
              checked={camera}
              disabled={active || props.blocked}
              onChange={(event) => setCamera(event.target.checked)}
            />
            Avec caméra
          </label>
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
