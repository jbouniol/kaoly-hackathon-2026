import type { Job, Part } from './snapshot';
import type { Usage } from './http';

export const CALL_SECONDS = 90;
export type CallLocale = 'en' | 'fr';
export type CallMode = 'live' | 'guided' | 'text';
export type CallPhase = 'listening' | 'speaking' | 'thinking';
export type CallSpeaker = 'user' | 'guide';
export type CallEnd = 'hangup' | 'timeout' | 'hidden' | 'connection' | 'microphone';
export type CallReply = { text: string; locale: CallLocale };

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
  hangup: () => void;
}
export type LiveCallOptions = CallEvents & { jobId: string };
export type GuidedCallOptions = CallEvents & {
  speech: boolean;
  locale?: CallLocale;
  greeting: string;
  answer: (question: string) => string;
  reply?: (question: string) => CallReply;
  setGuideLocale?: (locale: CallLocale) => void;
};
export type CallOptions = CallEvents & {
  mode: CallMode;
  locale?: CallLocale;
  job: Job;
  part?: Part;
};
