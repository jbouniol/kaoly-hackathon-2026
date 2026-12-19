import { transcribe } from '@/server/gemini/transcribe';
import { route } from '@/server/session';

export const maxDuration = 30;
export const POST = route('transcribe', transcribe, { readState: false });
