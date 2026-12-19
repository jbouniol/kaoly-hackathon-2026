import { chatHandler } from '@/server/gemini/chat';
import { route } from '@/server/session';

export const maxDuration = 20;
export const POST = route('chat', chatHandler, { readState: false });
