import { liveToken } from '@/server/gemini/live';
import { route } from '@/server/session';

export const POST = route('live.token', liveToken, { readState: false });
