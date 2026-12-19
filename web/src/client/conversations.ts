'use client';

import { useSyncExternalStore } from 'react';
import type { CallMode, CallSpeaker } from '@/contracts/call';

export type ConversationTurn = {
  speaker: CallSpeaker;
  text: string;
};

export type ConversationRecord = {
  id: string;
  at: string;
  mode: CallMode;
  jobId: string;
  clientName: string;
  equipment: string;
  branch: string;
  durationSec?: number;
  turns: ConversationTurn[];
  headline?: string;
  nextActions?: string[];
};

const STORAGE_KEY = 'brevane:conversations';
const CHANGE_EVENT = 'brevane:conversations-change';
const MAX_CONVERSATIONS = 30;
const EMPTY: ConversationRecord[] = [];

let cachedRaw: string | null = null;
let cachedList: ConversationRecord[] = EMPTY;

function isRecord(value: unknown): value is ConversationRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ConversationRecord>;
  return (
    typeof item.id === 'string' &&
    typeof item.at === 'string' &&
    (item.mode === 'live' || item.mode === 'guided' || item.mode === 'text') &&
    typeof item.jobId === 'string' &&
    typeof item.clientName === 'string' &&
    typeof item.equipment === 'string' &&
    typeof item.branch === 'string' &&
    Array.isArray(item.turns)
  );
}

function emitChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function readConversations(): ConversationRecord[] {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedRaw = null;
      cachedList = EMPTY;
      return EMPTY;
    }
    if (raw === cachedRaw) return cachedList;
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed.filter(isRecord).slice(0, MAX_CONVERSATIONS)
      : EMPTY;
    cachedRaw = raw;
    cachedList = list;
    return list;
  } catch {
    cachedRaw = null;
    cachedList = EMPTY;
    return EMPTY;
  }
}

function writeConversations(next: ConversationRecord[]) {
  if (typeof window === 'undefined') return;
  const trimmed = next.slice(0, MAX_CONVERSATIONS);
  try {
    const raw = JSON.stringify(trimmed);
    window.sessionStorage.setItem(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedList = trimmed;
  } catch {
    cachedRaw = null;
    cachedList = trimmed;
  }
  emitChange();
}

export function saveConversation(entry: ConversationRecord): void {
  const current = readConversations();
  const filtered = current.filter((item) => item.id !== entry.id);
  writeConversations([entry, ...filtered]);
}

export function updateConversationRecap(
  id: string,
  recap: { headline?: string; nextActions?: string[] },
): void {
  const current = readConversations();
  const index = current.findIndex((item) => item.id === id);
  if (index === -1) return;
  const next = [...current];
  next[index] = {
    ...next[index],
    ...(recap.headline ? { headline: recap.headline } : {}),
    ...(recap.nextActions ? { nextActions: recap.nextActions } : {}),
  };
  writeConversations(next);
}

export function clearConversations(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures in private browsing modes.
  }
  cachedRaw = null;
  cachedList = EMPTY;
  emitChange();
}

export function subscribeConversations(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) callback();
  };
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

const getServerSnapshot = (): ConversationRecord[] => EMPTY;

export function useConversations(): ConversationRecord[] {
  return useSyncExternalStore(subscribeConversations, readConversations, getServerSnapshot);
}
