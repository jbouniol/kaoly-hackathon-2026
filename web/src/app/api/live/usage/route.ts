import { liveUsage } from '@/server/gemini/live';
import { route } from '@/server/session';

export const POST = route('live.usage', liveUsage, { readState: false });
