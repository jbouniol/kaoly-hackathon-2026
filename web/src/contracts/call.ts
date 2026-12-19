import type { Job, Part } from './snapshot';
import type { Usage } from './http';

export const CALL_SECONDS = 180;
export const NOTE_SECONDS = 120;
export const MAX_QUESTION_LENGTH = 500;

export type CallLocale = 'en' | 'fr';
export type CallMode = 'live' | 'guided' | 'text';
export type CallPhase = 'listening' | 'speaking' | 'thinking';
export type CallSpeaker = 'user' | 'guide';
export type CallEnd = 'hangup' | 'timeout' | 'hidden' | 'connection' | 'microphone';
export type CallReply = { text: string; locale: CallLocale };
export type CallLine = {
  id: string;
  speaker: CallSpeaker;
  text: string;
  final: boolean;
  at?: string;
};

export interface CallEvents {
  signal: AbortSignal;
  onPhase: (phase: CallPhase) => void;
  onLine: (speaker: CallSpeaker, text: string, final: boolean) => void;
  onLevel: (level: number) => void;
  onNotice: (message: string) => void;
  onEnd: (reason: CallEnd) => void;
  onUsage?: (usage: Usage) => void;
  onLocale?: (locale: CallLocale) => void;
  onCamera?: (stream: MediaStream | null) => void;
}
export interface CallHandle {
  interrupt: () => void;
  ask: (question: string) => void;
  mute: (muted: boolean) => void;
  camera: (enabled: boolean) => void;
  setLocale?: (locale: CallLocale) => void;
  setSilent?: (silent: boolean) => void;
  hangup: () => void;
}
export type LiveCallOptions = CallEvents & { jobId: string; camera?: boolean };
export type GuidedCallOptions = CallEvents & {
  speech: boolean;
  silent?: boolean;
  locale?: CallLocale;
  greeting: string;
  answer: (question: string) => string;
  reply?: (question: string) => CallReply;
  setGuideLocale?: (locale: CallLocale) => void;
  askRemote?: (question: string, locale: CallLocale) => Promise<CallReply | null>;
};
export type CallOptions = CallEvents & {
  mode: CallMode;
  locale?: CallLocale;
  camera?: boolean;
  silent?: boolean;
  job: Job;
  part?: Part;
  askRemote?: (question: string, locale: CallLocale) => Promise<CallReply | null>;
};
