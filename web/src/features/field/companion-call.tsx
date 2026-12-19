'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowUpRight,
  Hand,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  SendHorizontal,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { openCall, guidedSpeechAvailable } from '@/client/call';
import { useWorkbench } from '@/client/session';
import {
  CALL_SECONDS,
  type CallEnd,
  type CallHandle,
  type CallLocale,
  type CallMode,
  type CallPhase,
  type CallSpeaker,
} from '@/contracts/call';
import type { Part } from '@/contracts/snapshot';
import type { StorageMode } from '@/contracts/policy';
import { assetTypeLabel } from '@/rules/common';
import { companionQuestions } from '@/rules/companion';
import { Button } from '@/ui/primitives/button';
import styles from './companion-call.module.css';

type Line = { speaker: CallSpeaker; text: string; final: boolean };

// A final update can arrive after the other speaker has already started a new line.
export function updateTranscript(lines: Line[], next: Line): Line[] {
  const index = lines.findLastIndex((line) => line.speaker === next.speaker);
  const last = lines[index];
  const text = next.text.trim();
  if (last && !last.final) {
    if (!text && !next.final) return lines;
    const updated = lines.slice();
    updated[index] = { ...next, text: text || last.text };
    return updated;
  }
  if (!text) return lines;
  // A repeated final is a new utterance once the other participant has taken a turn.
  if (next.final && last?.text === text && !lines.slice(index + 1).some((line) => line.final))
    return lines;
  return [...lines, { ...next, text }].slice(-6);
}

const modes: Record<CallMode, string> = {
  live: 'Free-form conversation',
  guided: 'Work order voice guide',
  text: 'Guide without microphone',
};
const phases: Record<CallPhase, string> = {
  listening: 'Listening',
  speaking: 'Companion is speaking',
  thinking: 'Thinking',
};
const endings: Record<CallEnd, string> = {
  hangup: 'Call ended.',
  timeout: 'Call ended: maximum duration reached.',
  hidden: 'Call stopped after leaving the work order.',
  connection: 'Connection lost. Try again or continue without microphone.',
  microphone: 'Microphone unavailable. You can type your questions.',
};

function clock(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}
function Duration() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const interval = window.setInterval(
      () => setElapsed(Math.min(CALL_SECONDS, Math.floor((performance.now() - start) / 1000))),
      1000,
    );
    return () => window.clearInterval(interval);
  }, []);
  return (
    <span role="timer" aria-label="Call duration">
      {clock(elapsed)} / {clock(CALL_SECONDS)}
    </span>
  );
}

export function Consent({ mode, start }: { mode: CallMode; start: (mode: CallMode) => void }) {
  return (
    <div className={styles.consent}>
      <h3>{modes[mode]}</h3>
      {mode === 'live' ? (
        <p>
          Speak freely about this job. Audio, camera frames (1 frame/s), and technical details from
          the work order are sent to the voice service. You can turn off the camera at any time.
        </p>
      ) : (
        <>
          <p>
            This guide uses the work order and replies in English or French. Ask a question about
            the unit, stock, or contract.
          </p>
          {mode === 'guided' ? (
            <p>
              Your browser’s speech recognition listens in one language at a time and may send your
              voice to its transcription service. Use the EN / FR button to switch the microphone.
            </p>
          ) : (
            <p>
              Choose or type a question. The guide reads its reply aloud if your device supports it.
            </p>
          )}
        </>
      )}
      <p className={styles.confidentiality}>
        This conversation does not change your note or the work order. Messages disappear when the
        call ends.
      </p>
      {mode !== 'text' && (
        <Button type="button" onClick={() => start(mode)}>
          <PhoneCall aria-hidden size={20} />
          Start call
        </Button>
      )}
      <Button
        type="button"
        variant={mode === 'text' ? 'primary' : 'secondary'}
        onClick={() => start('text')}
      >
        <MicOff aria-hidden size={19} />
        Continue without microphone
      </Button>
    </div>
  );
}

export function trackTranscript(
  node: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>,
) {
  let following = true;
  let previousTop = 0;
  let manual = false;
  return {
    startReview() {
      manual = true;
    },
    follow() {
      if (!following) return;
      node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight);
      previousTop = node.scrollTop;
    },
    onScroll() {
      const gap = node.scrollHeight - node.clientHeight - node.scrollTop;
      // The player controls resize the transcript and can clamp scrollTop without user input.
      if (gap <= 6) {
        following = true;
        manual = false;
      } else if (manual && node.scrollTop < previousTop) {
        following = false;
      }
      previousTop = node.scrollTop;
    },
  };
}

function Transcript({ lines }: { lines: Line[] }) {
  const container = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLOListElement>(null);
  const tracker = useRef<ReturnType<typeof trackTranscript> | null>(null);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node || !content.current) return;
    const scroll = trackTranscript(node);
    tracker.current = scroll;
    // The controls resize the viewport independently of the streaming text.
    const observer = new ResizeObserver(scroll.follow);
    observer.observe(node);
    observer.observe(content.current);
    return () => {
      observer.disconnect();
      tracker.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    tracker.current?.follow();
  }, [lines]);
  return (
    <div
      ref={container}
      className={styles.transcript}
      role="region"
      aria-label="Call transcript"
      tabIndex={0}
      onPointerDown={() => tracker.current?.startReview()}
      onWheel={() => tracker.current?.startReview()}
      onKeyDown={(event) => {
        if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) tracker.current?.startReview();
      }}
      onScroll={() => tracker.current?.onScroll()}
    >
      <ol ref={content}>
        {lines.map((line, index) => (
          <li key={index} data-speaker={line.speaker}>
            <strong>{line.speaker === 'user' ? 'You' : 'Companion'}</strong>
            <p>{line.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function callMode(voice: boolean, storage: StorageMode, guided: boolean): CallMode {
  if (voice && storage === 'postgres') return 'live';
  return guided ? 'guided' : 'text';
}

interface Props {
  part?: Part;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CompanionCall({ part, disabled, open, onOpenChange }: Props) {
  const { storage, capabilities } = useWorkbench();
  const [preferred, setPreferred] = useState<CallMode>('text');
  const [ended, setEnded] = useState<CallEnd | null>(null);
  function change(value: boolean) {
    if (value) {
      if (disabled) return;
      setEnded(null);
      setPreferred(callMode(capabilities.voice, storage, guidedSpeechAvailable()));
    }
    onOpenChange(value);
  }
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <Button className={styles.trigger} disabled={disabled} type="button">
          <PhoneCall size={24} aria-hidden />
          Call companion
        </Button>
      </Dialog.Trigger>
      {ended && (
        <p role="status" className="text-sm text-muted">
          {endings[ended]}
        </p>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className={`bs-overlay ${styles.overlay}`}>
          <CallSheet
            part={part}
            preferred={preferred}
            onExit={(reason) => {
              setEnded(reason);
              change(false);
            }}
          />
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const detailQuestions: Record<CallLocale, string> = {
  en: 'More details',
  fr: 'Plus de détails',
};

export function QuickQuestions({
  questions,
  hasReply,
  locale = 'en',
  ask,
}: {
  questions: string[];
  hasReply: boolean;
  locale?: CallLocale;
  ask: (value: string) => void;
}) {
  const detailLabel = detailQuestions[locale];
  return (
    <div className={styles.questions} role="group" aria-label="Questions about this work order">
      {questions.map((value, index) => {
        const detail = index === 0 && hasReply;
        return (
          <button type="button" key={value} onClick={() => ask(detail ? detailLabel : value)}>
            {detail ? detailLabel : value}
            <ArrowUpRight size={18} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

function canInterrupt(phase: CallPhase | null) {
  return phase === 'speaking' || phase === 'thinking';
}

interface CallKeysProps {
  mode: CallMode;
  phase: CallPhase | null;
  muted: boolean;
  camera: boolean;
  locale?: CallLocale;
  toggleLocale?: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  interrupt: () => void;
}
export function CallKeys({
  mode,
  phase,
  muted,
  camera,
  locale = 'en',
  toggleLocale,
  toggleMute,
  toggleCamera,
  interrupt,
}: CallKeysProps) {
  const showLocale = mode !== 'live' && !!toggleLocale;
  if (mode === 'text' && !canInterrupt(phase) && !showLocale) return null;
  return (
    <div className={styles.keys}>
      {mode !== 'text' && (
        <Button variant="secondary" type="button" aria-pressed={muted} onClick={toggleMute}>
          {muted ? <MicOff aria-hidden size={18} /> : <Mic aria-hidden size={18} />}
          {muted ? 'Unmute' : 'Mute microphone'}
        </Button>
      )}
      {canInterrupt(phase) && (
        <Button variant="secondary" type="button" onClick={interrupt}>
          <Hand aria-hidden size={18} />
          Interrupt
        </Button>
      )}
      {showLocale && (
        <Button
          variant="secondary"
          type="button"
          aria-pressed={locale === 'fr'}
          aria-label={
            locale === 'en' ? 'Switch voice language to French' : 'Switch voice language to English'
          }
          onClick={toggleLocale}
        >
          {locale === 'en' ? 'EN · Switch to FR' : 'FR · Switch to EN'}
        </Button>
      )}
      {mode === 'live' && (
        <Button variant="secondary" type="button" aria-pressed={camera} onClick={toggleCamera}>
          {camera ? <VideoOff aria-hidden size={18} /> : <Video aria-hidden size={18} />}
          {camera ? 'Turn off camera' : 'Turn on camera'}
        </Button>
      )}
    </div>
  );
}

function CameraPreview({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    node.srcObject = stream;
    void node.play?.()?.catch(() => undefined);
    return () => {
      node.srcObject = null;
    };
  }, [stream]);
  return (
    <div className={styles.preview}>
      <video ref={video} autoPlay muted playsInline aria-label="Live camera preview" />
      <span>Camera active · 1 frame/s</span>
    </div>
  );
}

type Session = { controller: AbortController; handle?: CallHandle };

function CallSheet({
  part,
  preferred,
  onExit,
}: {
  part?: Part;
  preferred: CallMode;
  onExit: (reason: CallEnd) => void;
}) {
  const { job, recordUsage } = useWorkbench();
  const [mode, setMode] = useState<CallMode | null>(null);
  const [phase, setPhase] = useState<CallPhase | null>(null);
  const [connected, setConnected] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [notice, setNotice] = useState('');
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [locale, setLocale] = useState<CallLocale>('en');
  const [question, setQuestion] = useState('');
  const session = useRef<Session | null>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode) status.current?.focus({ preventScroll: true });
  }, [mode]);

  useEffect(() => {
    // The on-screen keyboard changes the visual viewport, not always the layout viewport.
    const viewport = window.visualViewport;
    const overlay = root.current?.parentElement;
    function fit() {
      if (!viewport || !overlay) return;
      overlay.style.height = `${viewport.height}px`;
      overlay.style.top = `${viewport.offsetTop}px`;
    }
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      const call = session.current;
      session.current = null;
      call?.controller.abort();
      call?.handle?.hangup();
    };
  }, []);

  function end(reason: CallEnd) {
    const call = session.current;
    if (!call) return;
    session.current = null;
    call.controller.abort();
    if (reason === 'hangup') call.handle?.hangup();
    if (reason === 'connection' || reason === 'microphone') {
      setNotice(endings[reason]);
      setMode(null);
      setConnected(false);
      setPhase(null);
      setLines([]);
      setQuestion('');
      setCamera(false);
      setCameraStream(null);
      setMuted(false);
    } else onExit(reason);
  }
  async function start(nextMode: CallMode) {
    if (session.current) return;
    const call: Session = { controller: new AbortController() };
    session.current = call;
    const { signal } = call.controller;
    setNotice('');
    setMode(nextMode);
    try {
      const handle = await openCall({
        mode: nextMode,
        locale,
        job,
        part,
        signal,
        onUsage: recordUsage,
        onLocale(next) {
          if (!signal.aborted) setLocale(next);
        },
        onCamera(stream) {
          if (!signal.aborted) setCameraStream(stream);
        },
        onPhase(value) {
          if (!signal.aborted) setPhase(value);
        },
        onLine(speaker, text, final) {
          if (!signal.aborted)
            setLines((previous) => updateTranscript(previous, { speaker, text, final }));
        },
        onLevel(value) {
          if (!signal.aborted && meter.current && Number.isFinite(value))
            meter.current.style.transform = `scaleX(${Math.max(0, Math.min(value, 1))})`;
        },
        onNotice(message) {
          if (signal.aborted) return;
          if (
            /camera.*(?:denied|unavailable|found|busy|supported|https|settings|refused|stopped|off)/i.test(
              message,
            )
          ) {
            setCamera(false);
            setCameraStream(null);
          }
          setNotice(message);
        },
        onEnd(reason) {
          if (!signal.aborted) end(reason);
        },
      });
      if (signal.aborted) {
        handle.hangup();
        return;
      }
      call.handle = handle;
      setConnected(true);
      if (nextMode === 'live') {
        setCamera(true);
        handle.camera(true);
      }
    } catch (error) {
      const microphoneFailed =
        error instanceof Error && /micro|NotAllowedError/i.test(error.message);
      if (!signal.aborted) end(microphoneFailed ? 'microphone' : 'connection');
    }
  }
  function ask(text: string) {
    const value = text.trim();
    if (!value || !session.current?.handle) return;
    session.current.handle.ask(value);
  }
  const listening = phase === 'listening';
  const silent = mode === 'text' || muted;
  const state = !connected
    ? 'Starting call…'
    : listening && silent
      ? muted
        ? 'Microphone muted'
        : 'Ask a question'
      : phase
        ? phases[phase]
        : 'Call connected';
  return (
    <Dialog.Content
      className={styles.sheet}
      data-active={!!mode}
      ref={root}
      onInteractOutside={(e) => {
        if (mode) e.preventDefault();
      }}
      onEscapeKeyDown={(e) => {
        if (mode) {
          e.preventDefault();
          end('hangup');
        }
      }}
    >
      <div className={styles.head}>
        <Dialog.Title>
          <PhoneCall aria-hidden size={18} />
          Companion
        </Dialog.Title>
        {connected ? <Duration /> : <span>{clock(CALL_SECONDS)} max</span>}
        {!mode && (
          <Dialog.Close asChild>
            <Button type="button" variant="plain" aria-label="Close">
              <X aria-hidden size={20} />
            </Button>
          </Dialog.Close>
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.site}>
          <h2>{job.clientName}</h2>
          <Dialog.Description>
            {assetTypeLabel(job.asset.type)} {job.asset.brand} · {job.branch}
          </Dialog.Description>
        </div>
        {notice && (
          <p role="alert" className={styles.notice}>
            {notice}
          </p>
        )}
        {!mode ? (
          <Consent mode={preferred} start={start} />
        ) : (
          <>
            <div className={styles.state} role="status" tabIndex={-1} ref={status}>
              <div>
                {phase === 'speaking' ? (
                  <Volume2 aria-hidden size={22} />
                ) : silent ? (
                  <MicOff aria-hidden size={22} />
                ) : (
                  <Mic aria-hidden size={22} />
                )}
                <strong>{state}</strong>
                <span>{modes[mode]}</span>
              </div>
              {mode === 'live' && (
                <div className={styles.meter} aria-hidden>
                  <span ref={meter} />
                </div>
              )}
              {connected && canInterrupt(phase) && (
                <p>
                  {!silent
                    ? 'Speak to interrupt, or tap “Interrupt”.'
                    : 'Tap “Interrupt” to stop the reply.'}
                </p>
              )}
            </div>
            {cameraStream && <CameraPreview stream={cameraStream} />}
            {lines.length > 0 && <Transcript lines={lines} />}
            {connected && (
              <>
                <QuickQuestions
                  questions={companionQuestions(job, locale)}
                  hasReply={phase === 'speaking' || lines.some((line) => line.speaker === 'guide')}
                  locale={locale}
                  ask={ask}
                />
                <form
                  className={styles.ask}
                  onSubmit={(event) => {
                    event.preventDefault();
                    ask(question);
                    setQuestion('');
                  }}
                >
                  <input
                    className="bs-input"
                    type="text"
                    autoComplete="off"
                    maxLength={500}
                    aria-label="Ask a question"
                    placeholder="Ask another question…"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={!question.trim()}
                    aria-label="Send question"
                  >
                    <SendHorizontal aria-hidden size={20} />
                  </Button>
                </form>
              </>
            )}
          </>
        )}
      </div>
      {mode && (
        <footer className={styles.footer}>
          {connected && (
            <CallKeys
              mode={mode}
              phase={phase}
              muted={muted}
              camera={camera}
              locale={locale}
              toggleLocale={() => {
                const next: CallLocale = locale === 'en' ? 'fr' : 'en';
                setLocale(next);
                session.current?.handle?.setLocale?.(next);
              }}
              interrupt={() => session.current?.handle?.interrupt()}
              toggleMute={() => {
                setMuted(!muted);
                session.current?.handle?.mute(!muted);
                if (meter.current) meter.current.style.transform = 'scaleX(0)';
              }}
              toggleCamera={() => {
                setNotice('');
                setCamera(!camera);
                session.current?.handle?.camera(!camera);
              }}
            />
          )}
          <Button type="button" className={styles.hangup} onClick={() => end('hangup')}>
            <PhoneOff aria-hidden size={20} />
            Hang up
          </Button>
        </footer>
      )}
    </Dialog.Content>
  );
}
