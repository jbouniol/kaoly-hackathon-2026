import { summarizeHandler } from '@/server/gemini/summarize';
import { route } from '@/server/session';

export const maxDuration = 30;
export const POST = route('summarize', summarizeHandler, { readState: true });
