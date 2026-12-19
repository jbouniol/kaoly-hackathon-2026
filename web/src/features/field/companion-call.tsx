'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Hand,
  Keyboard,
  Mail,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Square,
  TriangleAlert,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { openCall, guidedSpeechAvailable } from '@/client/call';
import { saveConversation, updateConversationRecap } from '@/client/conversations';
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
import type { SummaryDraft } from '@/contracts/http';
import type { Job, Part } from '@/contracts/snapshot';
import type { StorageMode } from '@/contracts/policy';
import { assetTypeLabel } from '@/rules/common';
import { companionQuestions } from '@/rules/companion';
import { Button } from '@/ui/primitives/button';
import { Disclosure } from '@/ui/primitives/controls';
import { SummaryEmailModal } from '@/ui/summary-email';
import styles from './companion-call.module.css';

type LineInput = { speaker: CallSpeaker; text: string; final: boolean; id?: string };
type SavedTurn = { speaker: CallSpeaker; text: string };
type RecapState = {
  reason: CallEnd;
  wasVoice: boolean;
  turns: SavedTurn[];
  draft: SummaryDraft;
  loading: boolean;
};

const MAX_TRANSCRIPT_LINES = 60;
const WAVE_WEIGHTS = [0.35, 0.65, 0.9, 0.55, 1, 0.7, 0.85, 0.5, 0.3];
const DONE_PATTERN =
  /\b(?:done|completed|finished|checked|verified|confirmed|replaced|installed|measured|tested|read|found|noted|fait|effectué|vérifié|confirmé|remplacé|installé|mesuré|testé|contrôlé|relevé|terminé)\b/iu;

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
  live: 'Live voice & camera',
  guided: 'Voice guide',
  text: 'Instant text chat',
};
const phases: Record<CallPhase, string> = {
  listening: 'Listening',
  speaking: 'Speaking',
  thinking: 'Thinking…',
};
const endings: Record<CallEnd, string> = {
  hangup: 'Session ended.',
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
    <span className={styles.timer} role="timer" aria-label="Call duration">
      {clock(elapsed)} / {clock(CALL_SECONDS)}
    </span>
  );
}

function buildFallbackRecap(job: Job, turns: SavedTurn[], part?: Part): SummaryDraft {
  const userTurns = turns.filter((t) => t.speaker === 'user').map((t) => t.text);
  const guideTurns = turns.filter((t) => t.speaker === 'guide').map((t) => t.text);
  const bullets = turns
    .slice(-4)
    .map((t) => `${t.speaker === 'user' ? 'You' : 'Companion'}: ${t.text}`);
  const nextActions: string[] = [];
  if (job.priorReturns.length > 0) {
    nextActions.push('Confirm with dispatch whether the prior repair resolved this fault.');
  }
  if (job.asset.gas && job.asset.chargeGrams === null) {
    nextActions.push(
      `Read and record the ${job.asset.gas} refrigerant charge from the rating plate.`,
    );
  }
  if (part && part.stock.Vénissieux === 0 && job.branch === 'Vénissieux') {
    nextActions.push(
      `Verify part availability (${part.label} — 0 in Lyon, ${part.stock.Gennevilliers} in Paris).`,
    );
  }
  nextActions.push(
    'Dictate or confirm the work order facts so Operations can review and log them.',
  );
  const headline =
    userTurns.length > 0
      ? `Discussed ${job.clientName} (${assetTypeLabel(job.asset.type)} ${job.asset.brand}) — ${turns.length} exchanges.`
      : (guideTurns[0] ?? `Reviewed ${job.clientName} before starting work.`);
  return {
    subject: `Call recap · ${job.clientName} (${job.id})`,
    audience: 'dispatch',
    headline,
    bullets: bullets.length ? bullets : [headline],
    nextActions,
    risks: [],
    plainText: [
      `Call recap — ${job.clientName} (${job.id})`,
      headline,
      '',
      'What was discussed:',
      ...bullets.map((b) => `- ${b}`),
      '',
      'To do next:',
      ...nextActions.map((a) => `- ${a}`),
    ].join('\n'),
    source: 'deterministic',
    generatedAt: new Date().toISOString(),
    usage: null,
  };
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
          Speak naturally in English or French. Audio, camera frames (1/s), and this work order are
          shared with the voice assistant — you can turn off the camera anytime.
        </p>
      ) : mode === 'guided' ? (
        <p>
          Ask about this unit, stock, or contract in English or French. Your browser’s transcription
          service listens in one language at a time.
        </p>
      ) : (
        <p>
          Ask about this unit, stock, or contract in English or French. Replies stay silent unless
          you turn on Read aloud.
        </p>
      )}
      <p className={styles.confidentiality}>
        Nothing changes on the work order until you confirm. A recap is generated when the call
        ends.
      </p>
      <div className={styles.consentActions}>
        {callOption && (
          <Button type="button" onClick={() => start(callOption)}>
            <PhoneCall aria-hidden size={18} />
            Start call
          </Button>
        )}
        <Button
          type="button"
          variant={callOption ? 'secondary' : 'primary'}
          onClick={() => start('text')}
        >
          <MessageSquareText aria-hidden size={18} />
          Instant text chat
        </Button>
      </div>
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

function Transcript({ lines, thinking }: { lines: CallLine[]; thinking?: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLOListElement>(null);
  const tracker = useRef<ReturnType<typeof trackTranscript> | null>(null);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node || !content.current) return;
    const scroll = trackTranscript(node);
    tracker.current = scroll;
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
  }, [lines, thinking]);
  return (
    <div
      ref={container}
      className={styles.transcript}
      role="region"
      aria-label="Conversation"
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
        {lines.map((line, index) => {
          const sameAsPrev = index > 0 && lines[index - 1].speaker === line.speaker;
          return (
            <li key={line.id} data-speaker={line.speaker} data-grouped={sameAsPrev || undefined}>
              {!sameAsPrev && line.speaker === 'guide' && (
                <span className={styles.speakerLabel}>Companion</span>
              )}
              <div className={styles.bubble}>
                <p>{line.text}</p>
              </div>
            </li>
          );
        })}
        {thinking && (
          <li data-speaker="guide" aria-label="Companion is thinking">
            <div className={styles.thinkingDots}>
              <span />
              <span />
              <span />
            </div>
          </li>
        )}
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
          <PhoneCall size={22} aria-hidden />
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
                  <Mail aria-hidden size={15} />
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
    <div className={styles.questions} role="group" aria-label="Suggested questions">
      {questions.map((value, index) => {
        const detail = index === 0 && hasReply;
        const text = detail ? detailLabel : value;
        return (
          <button type="button" key={value} className={styles.chip} onClick={() => ask(text)}>
            {text}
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
  const showLocale = !!toggleLocale;
  const showSilent = mode === 'text' && !!toggleSilent;
  if (mode === 'text' && !canInterrupt(phase) && !showLocale && !showSilent) return null;
  return (
    <div className={styles.keys}>
      {mode !== 'text' && (
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute' : 'Mute microphone'}
          title={muted ? 'Unmute' : 'Mute microphone'}
          onClick={toggleMute}
        >
          {muted ? <MicOff aria-hidden size={18} /> : <Mic aria-hidden size={18} />}
          <span>{muted ? 'Unmute' : 'Mute microphone'}</span>
        </button>
      )}
      {canInterrupt(phase) && (
        <button
          type="button"
          className={`${styles.dockBtn} ${styles.dockAccent}`}
          onClick={interrupt}
        >
          <Hand aria-hidden size={18} />
          <span>Interrupt</span>
        </button>
      )}
      {showSilent && (
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={!silent}
          onClick={toggleSilent}
        >
          {silent ? <Volume2 aria-hidden size={18} /> : <VolumeX aria-hidden size={18} />}
          <span>{silent ? 'Read aloud' : 'Silent'}</span>
        </button>
      )}
      {showLocale && (
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={locale === 'fr'}
          aria-label={
            locale === 'en' ? 'Switch voice language to French' : 'Switch voice language to English'
          }
          title={locale === 'en' ? 'Switch language to French' : 'Switch language to English'}
          onClick={toggleLocale}
        >
          <strong>{locale.toUpperCase()}</strong>
        </button>
      )}
      {mode === 'live' && (
        <button
          type="button"
          className={styles.dockBtn}
          aria-pressed={camera}
          aria-label={camera ? 'Turn off camera' : 'Turn on camera'}
          title={camera ? 'Turn off camera' : 'Turn on camera'}
          onClick={toggleCamera}
        >
          {camera ? <Video aria-hidden size={18} /> : <VideoOff aria-hidden size={18} />}
          <span>{camera ? 'Turn off camera' : 'Turn on camera'}</span>
        </button>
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

function RecapView({ job, recap, onDone }: { job: Job; recap: RecapState; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const { draft, turns, loading } = recap;
  const doneItems = useMemo(() => {
    const fromBullets = draft.bullets.filter((line) => DONE_PATTERN.test(line));
    if (fromBullets.length > 0) return fromBullets;
    return turns
      .filter((t) => t.speaker === 'user' && DONE_PATTERN.test(t.text))
      .map((t) => t.text);
  }, [draft.bullets, turns]);

  const discussed = useMemo(() => {
    const doneSet = new Set(doneItems);
    const remaining = draft.bullets.filter((line) => !doneSet.has(line));
    return remaining.length > 0 ? remaining : draft.bullets;
  }, [draft.bullets, doneItems]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(draft.plainText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard optional. */
    }
  }

  return (
    <div className={styles.recap}>
      <div className={styles.recapTop}>
        <span className="bs-label text-muted">
          {recap.wasVoice ? 'Call recap' : 'Conversation recap'}
          {loading ? ' · refining…' : draft.source === 'model' ? ' · summary' : ''}
          {' · Saved to History'}
        </span>
        <h3>{draft.headline}</h3>
      </div>

      <section className={styles.recapSection}>
        <h4>What was discussed</h4>
        <ul>
          {discussed.slice(0, 5).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className={styles.recapSection}>
        <h4>Done / observed</h4>
        {doneItems.length > 0 ? (
          <ul className={styles.checkList}>
            {doneItems.slice(0, 5).map((item) => (
              <li key={item}>
                <CheckCircle2 size={15} className="text-success" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.recapEmpty}>
            No completed action recorded yet — confirm facts in the work order below.
          </p>
        )}
      </section>

      <section className={styles.recapSection}>
        <h4>To do next</h4>
        <ul className={styles.checkList}>
          {draft.nextActions.slice(0, 5).map((item) => (
            <li key={item}>
              <Circle size={14} className="text-copper" aria-hidden />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {turns.length > 0 && (
        <Disclosure summary={`Transcript (${turns.length})`}>
          <ol className={styles.recapTranscript}>
            {turns.map((turn, i) => (
              <li key={`${turn.speaker}-${i}`}>
                <strong>{turn.speaker === 'user' ? 'You' : 'Companion'}:</strong> {turn.text}
              </li>
            ))}
          </ol>
        </Disclosure>
      )}

      <div className={styles.recapActions}>
        <SummaryEmailModal
          scope="call"
          jobId={job.id}
          transcript={turns}
          trigger={
            <Button type="button">
              <Mail size={16} aria-hidden />
              Send by email
            </Button>
          }
        />
        <Button type="button" variant="secondary" onClick={handleCopy}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button type="button" variant="plain" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}

type Session = { controller: AbortController; handle?: CallHandle };

function toSavedTurns(lines: CallLine[]): SavedTurn[] {
  return lines
    .filter((line) => line.final && line.text.trim())
    .map(({ speaker, text }) => ({ speaker, text: text.slice(0, 800) }));
}

function toAllTurns(lines: CallLine[]): SavedTurn[] {
  return lines
    .filter((line) => line.text.trim())
    .map(({ speaker, text }) => ({ speaker, text: text.trim().slice(0, 800) }));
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
  const { job, recordUsage, chat, summarize } = useWorkbench();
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
  const [showVoiceInput, setShowVoiceInput] = useState(false);
  const [recap, setRecap] = useState<RecapState | null>(null);
  const session = useRef<Session | null>(null);
  const modeRef = useRef<CallMode | null>(mode);
  const waveBars = useRef<(HTMLSpanElement | null)[]>([]);
  const linesRef = useRef<CallLine[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoStarted = useRef(false);
  const recapSeq = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const savedSessionIdRef = useRef<string | null>(null);
  const connectedRef = useRef(false);
  const jobRef = useRef(job);
  const partRef = useRef(part);

  useEffect(() => {
    jobRef.current = job;
    partRef.current = part;
  }, [job, part]);

  useEffect(() => {
    connectedRef.current = connected;
  }, [connected]);

  const finalLines = useMemo(() => toAllTurns(lines), [lines]);
  const hasUserTurn = useMemo(() => lines.some((l) => l.speaker === 'user'), [lines]);
  const isVoice = mode === 'live' || mode === 'guided';
  const isText = mode === 'text';

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  function resetWave() {
    for (const bar of waveBars.current) {
      bar?.style.setProperty('--amp', '0.2');
    }
  }

  useEffect(() => {
    if (isText && connected) inputRef.current?.focus({ preventScroll: true });
  }, [isText, connected]);

  useEffect(() => {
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
      recapSeq.current += 1;
      const pendingId = sessionIdRef.current;
      const pendingMode = modeRef.current;
      if (pendingId && pendingMode && savedSessionIdRef.current !== pendingId) {
        const saved = toAllTurns(linesRef.current);
        const wasVoice = pendingMode === 'live' || pendingMode === 'guided';
        const durationSec = wasVoice
          ? Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
          : undefined;
        const shouldSave = wasVoice
          ? saved.length > 0 || (connectedRef.current && (durationSec ?? 0) >= 2)
          : saved.some((turn) => turn.speaker === 'user');
        if (shouldSave) {
          const currentJob = jobRef.current;
          const fallback =
            saved.length > 0 ? buildFallbackRecap(currentJob, saved, partRef.current) : null;
          savedSessionIdRef.current = pendingId;
          saveConversation({
            id: pendingId,
            at: new Date().toISOString(),
            mode: pendingMode,
            jobId: currentJob.id,
            clientName: currentJob.clientName,
            equipment: `${assetTypeLabel(currentJob.asset.type)} ${currentJob.asset.brand}`.trim(),
            branch: currentJob.branch,
            durationSec,
            turns: saved,
            headline: fallback?.headline ?? 'Voice call completed — no transcript captured.',
            nextActions: fallback?.nextActions,
          });
        }
      }
    };
  }, []);

  function openRecap(
    reason: CallEnd,
    wasVoice: boolean,
    turns: SavedTurn[],
    fallback: SummaryDraft,
    conversationId: string | null,
  ) {
    const seq = ++recapSeq.current;
    setRecap({ reason, wasVoice, turns, draft: fallback, loading: !!summarize });
    if (!summarize) return;
    void summarize({
      scope: 'call',
      jobId: job.id,
      audience: 'dispatch',
      transcript: turns.slice(-40),
    })
      .then((draft) => {
        if (conversationId) {
          updateConversationRecap(conversationId, {
            headline: draft.headline,
            nextActions: draft.nextActions,
          });
        }
        if (seq !== recapSeq.current) return;
        setRecap((prev) => (prev ? { ...prev, draft, loading: false } : prev));
      })
      .catch(() => {
        if (seq !== recapSeq.current) return;
        setRecap((prev) => (prev ? { ...prev, loading: false } : prev));
      });
  }

  function end(reason: CallEnd, forceRecap = false) {
    const call = session.current;
    if (!call) {
      if (recap) onExit(recap.reason, recap.turns);
      else onExit(reason, []);
      return;
    }
    const activeMode = modeRef.current;
    const wasVoice = activeMode === 'live' || activeMode === 'guided';
    const wasConnected = connectedRef.current;
    const conversationId = sessionIdRef.current;
    session.current = null;
    call.controller.abort();
    if (reason === 'hangup') call.handle?.hangup();
    const saved = toAllTurns(linesRef.current);
    const durationSec = wasVoice
      ? Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
      : undefined;
    connectedRef.current = false;
    setConnected(false);
    setPhase(null);
    setCamera(false);
    setCameraStream(null);
    setMuted(false);
    setShowVoiceInput(false);
    resetWave();

    const showRecap =
      (wasVoice || forceRecap) && (reason === 'hangup' || reason === 'timeout') && saved.length > 0;
    const hasUserMessage = saved.some((turn) => turn.speaker === 'user');
    const shouldPersist =
      Boolean(conversationId && activeMode) &&
      savedSessionIdRef.current !== conversationId &&
      (wasVoice ? saved.length > 0 || (wasConnected && (durationSec ?? 0) >= 2) : hasUserMessage);
    const fallback =
      (shouldPersist || showRecap) && saved.length > 0
        ? buildFallbackRecap(job, saved, part)
        : null;

    if (shouldPersist && conversationId && activeMode) {
      savedSessionIdRef.current = conversationId;
      saveConversation({
        id: conversationId,
        at: new Date().toISOString(),
        mode: activeMode,
        jobId: job.id,
        clientName: job.clientName,
        equipment: `${assetTypeLabel(job.asset.type)} ${job.asset.brand}`.trim(),
        branch: job.branch,
        durationSec,
        turns: saved,
        headline: fallback?.headline ?? 'Voice call completed — no transcript captured.',
        nextActions: fallback?.nextActions,
      });
    }

    if (reason === 'connection' || reason === 'microphone') {
      setNotice(endings[reason]);
      setMode(null);
      setLines([]);
      linesRef.current = [];
      setQuestion('');
      return;
    }
    if (showRecap && fallback) {
      setMode(null);
      openRecap(reason, wasVoice, saved, fallback, shouldPersist ? conversationId : null);
      return;
    }
    onExit(reason, saved);
  }

  async function start(nextMode: CallMode) {
    if (session.current) return;
    const call: Session = { controller: new AbortController() };
    session.current = call;
    sessionIdRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    startedAtRef.current = Date.now();
    savedSessionIdRef.current = null;
    const { signal } = call.controller;
    const startSilent = nextMode === 'text';
    setRecap(null);
    setNotice('');
    setMode(nextMode);
    modeRef.current = nextMode;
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
      connectedRef.current = true;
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
    void Promise.resolve().then(() => startRef.current('text'));
  }, [autoStartText]);

  function ask(text: string) {
    const value = text.trim();
    if (!value || !session.current?.handle) return;
    session.current.handle.ask(value);
  }

  const micInactive = isText || muted;
  const voiceStatus = !connected
    ? 'Connecting…'
    : muted
      ? 'Muted'
      : phase
        ? phases[phase]
        : 'Connected';
  const wavePhase = !connected
    ? 'thinking'
    : micInactive && phase === 'listening'
      ? 'idle'
      : (phase ?? 'idle');
  const subtitle = `${assetTypeLabel(job.asset.type)} ${job.asset.brand} · ${job.branch}`;

  const busy = canInterrupt(phase);
  const hasText = question.trim().length > 0;
  const composer = (
    <div className={styles.composerWrap}>
      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          if (!hasText) return;
          ask(question);
          setQuestion('');
        }}
      >
        <input
          ref={inputRef}
          className={styles.composerInput}
          type="text"
          autoComplete="off"
          maxLength={MAX_QUESTION_LENGTH}
          aria-label="Ask a question"
          placeholder="Ask in English or French…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <div className={styles.composerTools}>
          {isText && (
            <>
              <button
                type="button"
                className={styles.ghostIcon}
                aria-pressed={locale === 'fr'}
                aria-label={
                  locale === 'en' ? 'Switch language to French' : 'Switch language to English'
                }
                title="Switch language (EN / FR)"
                onClick={() => {
                  const next: CallLocale = locale === 'en' ? 'fr' : 'en';
                  setLocale(next);
                  session.current?.handle?.setLocale?.(next);
                }}
              >
                {locale.toUpperCase()}
              </button>
              <button
                type="button"
                className={styles.ghostIcon}
                aria-pressed={!silent}
                aria-label={silent ? 'Read aloud' : 'Silent'}
                title={silent ? 'Read replies aloud' : 'Mute replies'}
                onClick={() => {
                  const next = !silent;
                  setSilent(next);
                  session.current?.handle?.setSilent?.(next);
                }}
              >
                {silent ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
              </button>
            </>
          )}
          {busy && !hasText ? (
            <button
              type="button"
              className={styles.stopBtn}
              aria-label="Interrupt"
              title="Stop reply"
              onClick={() => session.current?.handle?.interrupt()}
            >
              <Square size={13} fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              className={styles.sendBtn}
              disabled={!hasText}
              aria-label="Send question"
              title="Send"
            >
              <ArrowUp size={17} strokeWidth={2.25} aria-hidden />
            </button>
          )}
        </div>
      </form>
      <p className={styles.safety}>
        <TriangleAlert aria-hidden size={12} />
        Don’t read or type while driving — use hands-free voice.
      </p>
    </div>
  );

  return (
    <Dialog.Content
      className={styles.sheet}
      data-active={!!mode || !!recap}
      data-mode={mode ?? (recap ? 'recap' : 'consent')}
      ref={root}
      onInteractOutside={(e) => {
        if (isVoice) e.preventDefault();
      }}
      onEscapeKeyDown={(e) => {
        if (mode) {
          e.preventDefault();
          end('hangup');
        } else if (recap) {
          e.preventDefault();
          onExit(recap.reason, recap.turns);
        }
      }}
    >
      <header className={styles.head}>
        <div className={styles.headText}>
          <Dialog.Title className={styles.headTitle}>{job.clientName}</Dialog.Title>
          <Dialog.Description className={styles.headSub}>{subtitle}</Dialog.Description>
        </div>
        <div className={styles.headRight}>
          {isVoice && connected && <Duration />}
          {!mode && !recap && preferred !== 'text' && (
            <span className={styles.timer}>{clock(CALL_SECONDS)} max</span>
          )}
          {mode && finalLines.length > 0 && (
            <SummaryEmailModal
              scope="call"
              jobId={job.id}
              transcript={finalLines}
              trigger={
                <button
                  type="button"
                  className={styles.headIcon}
                  aria-label="Summarize & email"
                  title="Summarize & email"
                >
                  <Mail size={17} aria-hidden />
                </button>
              }
            />
          )}
          {isText && hasUserTurn && (
            <button type="button" className={styles.headRecap} onClick={() => end('hangup', true)}>
              Recap
            </button>
          )}
          {!isVoice && (
            <button
              type="button"
              className={styles.headIcon}
              aria-label="Close"
              onClick={() => {
                if (mode) end('hangup');
                else if (recap) onExit(recap.reason, recap.turns);
                else onExit('hangup', []);
              }}
            >
              <X size={18} aria-hidden />
            </button>
          )}
        </div>
      </header>

      {notice && (
        <p role="alert" className={styles.notice}>
          {notice}
        </p>
      )}

      {recap ? (
        <div className={styles.body}>
          <RecapView job={job} recap={recap} onDone={() => onExit(recap.reason, recap.turns)} />
        </div>
      ) : !mode ? (
        <div className={styles.body}>
          <Consent mode={preferred} voiceMode={voiceMode} start={start} />
        </div>
      ) : (
        <>
          <div className={styles.body}>
            {isVoice && (
              <div className={styles.voiceStage} role="status" aria-live="polite">
                {cameraStream && <CameraPreview stream={cameraStream} />}
                <div className={styles.waveRow}>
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
                  <span className={styles.voiceLabel}>
                    {voiceStatus}
                    {mode === 'live' ? ' · EN / FR' : ''}
                  </span>
                </div>
              </div>
            )}

            <Transcript lines={lines} thinking={isText && phase === 'thinking'} />

            {connected && isText && !hasUserTurn && (
              <QuickQuestions
                questions={companionQuestions(job, locale)}
                hasReply={lines.some((line) => line.speaker === 'guide')}
                locale={locale}
                ask={ask}
              />
            )}
          </div>

          <footer className={styles.footer}>
            {connected && (isText || showVoiceInput) && composer}

            {isVoice && (
              <div className={styles.dock}>
                {connected && (
                  <>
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
                    <button
                      type="button"
                      className={styles.dockBtn}
                      aria-pressed={showVoiceInput}
                      aria-label={showVoiceInput ? 'Hide keyboard' : 'Type a message'}
                      title="Type a question"
                      onClick={() => setShowVoiceInput((v) => !v)}
                    >
                      <Keyboard size={18} aria-hidden />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={styles.hangup}
                  onClick={() => end('hangup')}
                  aria-label="Hang up"
                >
                  <PhoneOff aria-hidden size={18} />
                  <span>Hang up</span>
                </button>
              </div>
            )}
          </footer>
        </>
      )}
    </Dialog.Content>
  );
}
