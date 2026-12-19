import 'server-only';
import type { Capabilities } from '@/contracts/http';
import { hasDatabase } from '@/server/limits';

export const profiles = {
  helium: 'gemini-helium',
  hydrogen: 'gemini-4-hydrogen',
  duplex: 'gemini-live-duplex-1',
  live: 'gemini-4-live',
  note: 'gemini-transcribe-1',
} as const;

// Each server-side profile is an opt-in after an access test and provider quota review.
// Listing a model alone does not verify its protocol, especially for duplex sessions.
export function enabledModels() {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const text = process.env.GEMINI_EXTRACT_MODEL;
  const voice = process.env.GEMINI_LIVE_MODEL;
  const note = process.env.GEMINI_TRANSCRIBE_MODEL;
  return {
    extract: configured && (text === profiles.helium || text === profiles.hydrogen) ? text : null,
    voice: configured && voice === profiles.live && hasDatabase() ? voice : null,
    transcribe: configured && note === profiles.note ? note : null,
  };
}

export function geminiCapabilities(): Pick<Capabilities, 'extract' | 'voice' | 'transcribe'> {
  const models = enabledModels();
  return { extract: !!models.extract, voice: !!models.voice, transcribe: !!models.transcribe };
}
