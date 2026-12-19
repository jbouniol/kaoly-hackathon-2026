'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowUpRight,
  Hand,
  Mail,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  SendHorizontal,
  TriangleAlert,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { openCall, guidedSpeechAvailable } from '@/client/call';
import { useWorkbench } from '@/client/session';
import {
  CALL_SECONDS,
  MAX_QUESTION_LENGTH,
  type CallEnd,
  type CallHandle,
  type CallLine,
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
import { SummaryEmailModal } from '@/ui/summary-email';
import styles from './companion-call.module.css';

type LineInput = { speaker: CallSpeaker; text: string; final: boolean; id?: string };
type SavedTurn = { speaker: CallSpeaker; text: string };

const MAX_TRANSCRIPT_LINES = 60;
const WAVE_WEIGHTS = [0.35, 0.65, 0.9, 0.55, 1, 0.7, 0.85, 0.5, 0.3];

let lineSequence = 0;
function createLineId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  lineSequence += 1;
  return `line-${lineSequence}`;
}

// A final update can arrive after the other speaker has already started a new line.
export function updateTranscript(lines: CallLine[], next: LineInput): CallLine[] {
  const index = lines.findLastIndex((line) => line.speaker === next.speaker);
  const last = lines[index];
  const text = next.text.trim();
  if (last && !last.final) {
    if (!text && !next.final) return lines;
    const updated = lines.slice();
    updated[index] = {
      ...last,
      speaker: next.speaker,
      text: text || last.text,
      final: next.final,
    };
    return updated;
  }
  if (!text) return lines;
  // A repeated final is a new utterance once the other participant has taken a turn.
  if (next.final && last?.text === text && !lines.slice(index + 1).some((line) => line.final))
    return lines;
  return [
    ...lines,
    { id: next.id ?? createLineId(), speaker: next.speaker, text, final: next.final },
  ].slice(-MAX_TRANSCRIPT_LINES);
}

const modes: Record<CallMode, string> = {
  live: 'Free-form conversation',
  guided: 'Work order voice guide',
  text: 'Instant text chat',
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
  connection: 'Connection lost. Try again or continue in text chat.',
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

export function Consent({
  mode,
  voiceMode,
  start,
}: {
  mode: CallMode;
  voiceMode?: CallMode;
  start: (mode: CallMode) => void;
}) {
  const callOption: CallMode | null =
    mode !== 'text' ? mode : voiceMode && voiceMode !== 'text' ? voiceMode : null;
  return (
    <div className={styles.consent}>
      <h3>{modes[mode]}</h3>
      {mode === 'live' ? (
        <p>
          Speak freely in English or French about this job. Audio, camera frames (1 frame/s), and
          technical details from the work order are sent to the voice service. You can turn off the
          camera at any time.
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
              Choose or type a question in English or French. Replies stay silent by default; you
              can turn on Read aloud at any time.
            </p>
          )}
        </>
      )}
      <p className={styles.confidentiality}>
        This conversation does not change your note or the work order. You can summarize and email
        the exchange before leaving.
      </p>
      {callOption && (
        <Button type="button" onClick={() => start(callOption)}>
          <PhoneCall aria-hidden size={20} />
          Start call
        </Button>
      )}
      <Button
        type="button"
        variant={callOption ? 'secondary' : 'primary'}
        onClick={() => start('text')}
      >
        <MessageSquareText aria-hidden size={19} />
        Instant text chat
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
    endReview() {
      manual = false;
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

function Transcript({ lines }: { lines: CallLine[] }) {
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
      onPointerUp={() => tracker.current?.endReview()}
      onPointerCancel={() => tracker.current?.endReview()}
      onWheel={() => tracker.current?.startReview()}
      onKeyDown={(event) => {
        if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) tracker.current?.startReview();
      }}
      onScroll={() => tracker.current?.onScroll()}
    >
      <ol ref={content}>
        {lines.map((line) => (
          <li key={line.id} data-speaker={line.speaker}>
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
  initialMode?: CallMode;
}

export function CompanionCall({ part, disabled, open, onOpenChange, initialMode }: Props) {
  const { job, storage, capabilities } = useWorkbench();
  const [ended, setEnded] = useState<CallEnd | null>(null);
  const [lastTranscript, setLastTranscript] = useState<SavedTurn[]>([]);
  const voiceMode = open ? callMode(capabilities.voice, storage, guidedSpeechAvailable()) : 'text';
  const preferred = initialMode ?? voiceMode;

  function change(value: boolean) {
    if (value) {
      if (disabled) return;
      setEnded(null);
      setLastTranscript([]);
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
      {!open && ended && (
        <div role="status" className={styles.ended}>
          <p className="text-sm text-muted">{endings[ended]}</p>
          {lastTranscript.length > 0 && (
            <SummaryEmailModal
              scope="call"
              jobId={job.id}
              transcript={lastTranscript}
              trigger={
                <Button type="button" variant="secondary" className={styles.endedAction}>
                  <Mail aria-hidden size={16} />
                  Summarize &amp; email
                </Button>
              }
            />
          )}
        </div>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className={`bs-overlay ${styles.overlay}`}>
          <CallSheet
            part={part}
            preferred={preferred}
            voiceMode={voiceMode}
            autoStartText={initialMode === 'text'}
            onExit={(reason, transcript) => {
              setEnded(reason);
              setLastTranscript(transcript);
              onOpenChange(false);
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
  silent?: boolean;
  locale?: CallLocale;
  toggleLocale?: () => void;
  toggleSilent?: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  interrupt: () => void;
}
export function CallKeys({
  mode,
  phase,
  muted,
  camera,
  silent = false,
  locale = 'en',
  toggleLocale,
  toggleSilent,
  toggleMute,
  toggleCamera,
  interrupt,
}: CallKeysProps) {
  const showLocale = mode !== 'live' && !!toggleLocale;
  const showSilent = mode === 'text' && !!toggleSilent;
  if (mode === 'text' && !canInterrupt(phase) && !showLocale && !showSilent) return null;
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
      {showSilent && (
        <Button variant="secondary" type="button" aria-pressed={!silent} onClick={toggleSilent}>
          {silent ? <Volume2 aria-hidden size={18} /> : <VolumeX aria-hidden size={18} />}
          {silent ? 'Read aloud' : 'Silent'}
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
      <i className={`${styles.corner} ${styles.cornerTl}`} aria-hidden />
      <i className={`${styles.corner} ${styles.cornerTr}`} aria-hidden />
      <i className={`${styles.corner} ${styles.cornerBl}`} aria-hidden />
      <i className={`${styles.corner} ${styles.cornerBr}`} aria-hidden />
      <span className={styles.previewBadge}>
        <i className={styles.liveDot} aria-hidden />
        LIVE · 1 fps
      </span>
    </div>
  );
}

type Session = { controller: AbortController; handle?: CallHandle };

function toSavedTurns(lines: CallLine[]): SavedTurn[] {
  return lines
    .filter((line) => line.final && line.text.trim())
    .map(({ speaker, text }) => ({ speaker, text: text.slice(0, 800) }));
}

function CallSheet({
  part,
  preferred,
  voiceMode,
  autoStartText,
  onExit,
}: {
  part?: Part;
  preferred: CallMode;
  voiceMode: CallMode;
  autoStartText: boolean;
  onExit: (reason: CallEnd, transcript: SavedTurn[]) => void;
}) {
  const { job, recordUsage, chat } = useWorkbench();
  const [mode, setMode] = useState<CallMode | null>(autoStartText ? 'text' : null);
  const [phase, setPhase] = useState<CallPhase | null>(null);
  const [connected, setConnected] = useState(false);
  const [lines, setLines] = useState<CallLine[]>([]);
  const [notice, setNotice] = useState('');
  const [muted, setMuted] = useState(false);
  const [silent, setSilent] = useState(autoStartText);
  const [camera, setCamera] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [locale, setLocale] = useState<CallLocale>('en');
  const [question, setQuestion] = useState('');
  const session = useRef<Session | null>(null);
  const waveBars = useRef<(HTMLSpanElement | null)[]>([]);
  const linesRef = useRef<CallLine[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const autoStarted = useRef(false);

  const finalLines = useMemo(() => toSavedTurns(lines), [lines]);

  function resetWave() {
    for (const bar of waveBars.current) {
      bar?.style.setProperty('--amp', '0.2');
    }
  }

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
    const saved = toSavedTurns(linesRef.current);
    if (reason === 'connection' || reason === 'microphone') {
      setNotice(endings[reason]);
      setMode(null);
      setConnected(false);
      setPhase(null);
      setLines([]);
      linesRef.current = [];
      setQuestion('');
      setCamera(false);
      setCameraStream(null);
      setMuted(false);
      resetWave();
    } else onExit(reason, saved);
  }

  async function start(nextMode: CallMode) {
    if (session.current) return;
    const call: Session = { controller: new AbortController() };
    session.current = call;
    const { signal } = call.controller;
    const startSilent = nextMode === 'text';
    setNotice('');
    setMode(nextMode);
    setSilent(startSilent);
    setCamera(nextMode === 'live');
    try {
      const handle = await openCall({
        mode: nextMode,
        locale,
        camera: nextMode === 'live',
        silent: startSilent,
        job,
        part,
        signal,
        onUsage: recordUsage,
        askRemote:
          nextMode === 'text' && chat
            ? async (text, lang) => {
                const saved = toSavedTurns(linesRef.current);
                const last = saved.at(-1);
                const prior =
                  last && last.speaker === 'user' && last.text === text
                    ? saved.slice(0, -1)
                    : saved;
                const reply = await chat({
                  jobId: job.id,
                  question: text.slice(0, MAX_QUESTION_LENGTH),
                  locale: lang,
                  history: prior.slice(-8),
                });
                return { text: reply.text, locale: reply.locale };
              }
            : undefined,
        onLocale(next) {
          if (!signal.aborted) setLocale(next);
        },
        onCamera(stream) {
          if (signal.aborted) return;
          setCameraStream(stream);
          setCamera(!!stream);
        },
        onPhase(value) {
          if (signal.aborted) return;
          setPhase(value);
          if (value !== 'listening') resetWave();
        },
        onLine(speaker, text, final) {
          if (signal.aborted) return;
          const updated = updateTranscript(linesRef.current, { speaker, text, final });
          linesRef.current = updated;
          setLines(updated);
        },
        onLevel(value) {
          if (signal.aborted || !Number.isFinite(value)) return;
          const clamped = Math.max(0, Math.min(value, 1));
          const boosted = Math.min(1, clamped * 4.5);
          WAVE_WEIGHTS.forEach((weight, index) => {
            const bar = waveBars.current[index];
            if (bar) bar.style.setProperty('--amp', String(0.18 + boosted * weight * 0.82));
          });
        },
        onNotice(message) {
          if (!signal.aborted) setNotice(message);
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
    } catch (error) {
      const microphoneFailed =
        error instanceof Error && /micro|NotAllowedError/i.test(error.message);
      if (!signal.aborted) end(microphoneFailed ? 'microphone' : 'connection');
    }
  }

  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  });
  useEffect(() => {
    if (!autoStartText || autoStarted.current) return;
    autoStarted.current = true;
    const task = Promise.resolve().then(() => startRef.current('text'));
    void task;
  }, [autoStartText]);

  function ask(text: string) {
    const value = text.trim();
    if (!value || !session.current?.handle) return;
    session.current.handle.ask(value);
  }

  const listening = phase === 'listening';
  const micInactive = mode === 'text' || muted;
  const state = !connected
    ? mode === 'text'
      ? 'Opening text chat…'
      : 'Starting call…'
    : listening && micInactive
      ? muted
        ? 'Microphone muted'
        : 'Ask a question'
      : phase
        ? phases[phase]
        : mode === 'text'
          ? 'Ready'
          : 'Call connected';
  const wavePhase = !connected ? 'thinking' : micInactive && listening ? 'idle' : (phase ?? 'idle');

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
          {mode === 'text' ? (
            <MessageSquareText aria-hidden size={18} />
          ) : (
            <PhoneCall aria-hidden size={18} />
          )}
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
          <Consent mode={preferred} voiceMode={voiceMode} start={start} />
        ) : (
          <>
            <div className={styles.state} role="status" tabIndex={-1} ref={status}>
              <div className={styles.stateHead}>
                {phase === 'speaking' ? (
                  <Volume2 aria-hidden size={22} />
                ) : mode === 'text' ? (
                  <MessageSquareText aria-hidden size={22} />
                ) : muted ? (
                  <MicOff aria-hidden size={22} />
                ) : (
                  <Mic aria-hidden size={22} />
                )}
                <strong>{state}</strong>
                <div className={styles.stateMeta}>
                  {mode === 'live' && <span className={styles.localeBadge}>EN / FR · auto</span>}
                  <span>{modes[mode]}</span>
                </div>
              </div>
              {mode !== 'text' && (
                <div className={styles.wave} data-phase={wavePhase} aria-hidden>
                  {WAVE_WEIGHTS.map((_, index) => (
                    <span
                      key={index}
                      ref={(node) => {
                        waveBars.current[index] = node;
                      }}
                    />
                  ))}
                </div>
              )}
              {connected && canInterrupt(phase) && (
                <p>
                  {!micInactive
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
                <p className={styles.safety}>
                  <TriangleAlert aria-hidden size={15} />
                  Do not read or type while driving. Park safely or use hands-free voice.
                </p>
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
                    maxLength={MAX_QUESTION_LENGTH}
                    aria-label="Ask a question"
                    placeholder="Ask in English or French…"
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
              silent={silent}
              locale={locale}
              toggleLocale={() => {
                const next: CallLocale = locale === 'en' ? 'fr' : 'en';
                setLocale(next);
                session.current?.handle?.setLocale?.(next);
              }}
              toggleSilent={() => {
                const next = !silent;
                setSilent(next);
                session.current?.handle?.setSilent?.(next);
              }}
              interrupt={() => session.current?.handle?.interrupt()}
              toggleMute={() => {
                const next = !muted;
                setMuted(next);
                session.current?.handle?.mute(next);
                if (next) resetWave();
              }}
              toggleCamera={() => {
                setNotice('');
                const next = !camera;
                setCamera(next);
                session.current?.handle?.camera(next);
              }}
            />
          )}
          <div className={styles.footerActions}>
            {finalLines.length > 0 && (
              <SummaryEmailModal
                scope="call"
                jobId={job.id}
                transcript={finalLines}
                trigger={
                  <Button type="button" variant="secondary" className={styles.summaryBtn}>
                    <Mail aria-hidden size={18} />
                    Summarize &amp; email
                  </Button>
                }
              />
            )}
            <Button type="button" className={styles.hangup} onClick={() => end('hangup')}>
              <PhoneOff aria-hidden size={20} />
              {mode === 'text' ? 'End chat' : 'Hang up'}
            </Button>
          </div>
        </footer>
      )}
    </Dialog.Content>
  );
}
