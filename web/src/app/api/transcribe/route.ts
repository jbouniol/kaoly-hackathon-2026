import { transcribe } from '@/server/gemini/transcribe';
import { route } from '@/server/session';

export const POST = route('transcribe', transcribe);
