'use client';

import {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { reviewSchema, type Action, type Candidate, type Review } from '@/contracts/events';
import type { Manifest, Job, Part, Group, Metric, HistoryItem } from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import type {
  WorkspaceState,
  Meta,
  Confirmed,
  Extraction,
  Result,
  Usage,
  IngestInput,
  ChatInput,
  ChatReply,
  SummarizeInput,
  SummaryDraft,
} from '@/contracts/http';
import type { Policy } from '@/contracts/policy';
import { request } from './api';
import { clearConversations } from './conversations';
import { clearStoredProfile } from '@/ui/profile-drawer';
import {
  blankState,
  deserialize,
  localReview,
  localPolicy,
  projectActions,
  insertCase,
  exportEvents,
} from './observation';

const Desk = createContext<Workbench | null>(null);
export function useWorkbench(): Workbench {
  const value = useContext(Desk);
  if (!value) throw new Error('Open the workspace to access this case.');
  return value;
}

const offline = {
  extract: false,
  voice: false,
  transcribe: false,
  pair: false,
  liveInternal: false,
};
const temporary =
  'Changes only last while this tab is open. Export the audit log before closing it.';
const disconnected = 'Sync paused. Check your connection before confirming.';

const EMPTY_CANDIDATES: Candidate[] = [];
type Directory = { jobs: Job[]; parts: Part[] };
type Summary = { metrics: Metric[]; groups: Group[] };
type Page = { items: Candidate[]; next: number | null; total?: number };

function stateSignature(data: WorkspaceState): string {
  return `${data.policy.version}:${data.events.length}:${data.events[0]?.id ?? ''}:${data.cases.length}:${data.usage.length}:${data.usage[0]?.id ?? ''}:${data.actions.map((a) => `${a.id}:${a.version}`).join(',')}`;
}
async function loadSection<T>(
  section: string,
  snapshotId: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(`/desk?section=${section}&v=${encodeURIComponent(snapshotId)}`, {
    signal,
  });
  if (!response.ok) throw new Error('Could not load the data.');
  const data = await response.json();
  if (data.snapshotId !== snapshotId) throw new Error('A new version is available.');
  return data;
}

async function readCandidates(id: string, signal: AbortSignal) {
  const first = await loadSection<Page>('queue&offset=0', id, signal);
  const candidates: Candidate[] = [...first.items];
  if (first.next === null) return candidates;
  if (first.next <= 0) throw new Error('Invalid page number.');
  if (typeof first.total === 'number' && first.total > first.next) {
    const pageSize = first.next;
    const offsets: number[] = [];
    for (let offset = pageSize; offset < first.total; offset += pageSize) offsets.push(offset);
    const pages = await Promise.all(
      offsets.map((offset) => loadSection<Page>(`queue&offset=${offset}`, id, signal)),
    );
    for (const page of pages) candidates.push(...page.items);
    return candidates;
  }
  let offset: number | null = first.next;
  while (offset !== null) {
    const page: Page = await loadSection<Page>(`queue&offset=${offset}`, id, signal);
    candidates.push(...page.items);
    if (page.next !== null && page.next <= offset) throw new Error('Invalid page number.');
    offset = page.next;
  }
  return candidates;
}

type Props = { children: ReactNode; manifest: Manifest; initialJob: Job; initialPart?: Part };
export function WorkbenchProvider({ children, manifest, initialJob, initialPart }: Props) {
  const path = usePathname();
  const snapshotId = manifest.snapshotId;
  const key = `brevane:${snapshotId}`;
  const [directory, setDirectory] = useState<Directory>({
    jobs: [initialJob],
    parts: initialPart ? [initialPart] : [],
  });
  const [jobId, setJobId] = useState(initialJob.id);
  const [summary, setSummary] = useState<Summary>({ metrics: [], groups: [] });
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [state, setState] = useState(blankState);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const stateRef = useRef(state);
  const revision = useRef(0);
  const busy = useRef(false);
  const storage = meta?.storage ?? 'browser';
  const install = useCallback((next: WorkspaceState) => {
    revision.current += 1;
    stateRef.current = next;
    setState(next);
  }, []);
  const applyShared = useCallback(
    ({ data, meta }: Result<WorkspaceState>) => {
      if (meta.storage !== 'postgres' || meta.snapshotId !== snapshotId)
        throw new Error(disconnected);
      setMeta(meta);
      install(data);
      setNotice((n) => (n === disconnected ? null : n));
    },
    [install, snapshotId],
  );

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    const params = new URLSearchParams(window.location.search);
    const isReset = params.get('new') === '1';
    let storageBlocked = false;
    if (isReset) {
      try {
        sessionStorage.removeItem(key);
        sessionStorage.removeItem(`${key}:last`);
        clearConversations();
        clearStoredProfile();
      } catch {
        storageBlocked = true;
      }
      params.delete('new');
      const query = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
      );
    }
    const loadDirectory = loadSection<Directory>('directory', snapshotId, signal);
    const loadSession = request<WorkspaceState>(
      isReset ? '/api/session?new=1' : '/api/session',
      {},
    );
    Promise.all([loadDirectory, loadSession])
      .then(([data, session]) => {
        if (signal.aborted) return;
        if (storageBlocked) setNotice(temporary);
        setDirectory(data);
        if (session.meta.storage === 'postgres') applyShared(session);
        else {
          try {
            install(deserialize(sessionStorage.getItem(key)));
          } catch {
            setNotice(temporary);
          }
          setMeta(session.meta);
        }
        try {
          const last = sessionStorage.getItem(`${key}:last`);
          if (last && data.jobs.some((item) => item.id === last)) setJobId(last);
        } catch {
          setNotice(temporary);
        }
      })
      .catch(() => {
        if (!signal.aborted)
          setNotice('Could not open the workspace. Check your connection and reload the page.');
      });
    loadSection<Summary>('summary', snapshotId, signal)
      .then(setSummary)
      .catch(() => {
        if (!signal.aborted) setNotice('Figures unavailable. Reload the page to try again.');
      });
    return () => abort.abort();
  }, [snapshotId, key, applyShared, install]);

  const needsQueues = path === '/operations' || path === '/direction';
  useEffect(() => {
    if (!needsQueues || candidates !== null) return;
    const controller = new AbortController();
    readCandidates(snapshotId, controller.signal)
      .then(setCandidates)
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice('Could not load the queues. Reload the page to try again.');
      });
    return () => controller.abort();
  }, [needsQueues, candidates, snapshotId]);

  useEffect(() => {
    if (storage !== 'postgres') return;
    let active = true;
    let reading = false;
    const refresh = async () => {
      if (document.hidden || reading || busy.current) return;
      const before = revision.current;
      reading = true;
      try {
        const result = await request<WorkspaceState>('/api/queue?since=0');
        if (active && before === revision.current && !busy.current) {
          if (result.meta.storage !== 'postgres' || result.meta.snapshotId !== snapshotId) {
            throw new Error(disconnected);
          }
          if (stateSignature(result.data) !== stateSignature(stateRef.current)) {
            applyShared(result);
          } else {
            setNotice((n) => (n === disconnected ? null : n));
          }
        }
      } catch {
        if (active) setNotice(disconnected);
      } finally {
        reading = false;
      }
    };
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [storage, applyShared, snapshotId]);

  const save = useCallback(
    (next: WorkspaceState) => {
      install(next);
      if (storage !== 'browser') return;
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        setNotice(temporary);
      }
    },
    [install, storage, key],
  );
  const mutate = useCallback(
    async <T,>(run: () => Promise<T>) => {
      if (!meta || busy.current)
        throw new Error('Another action is in progress. Try again shortly.');
      if (storage === 'postgres' && notice === disconnected) throw new Error(disconnected);
      busy.current = true;
      try {
        return await run();
      } finally {
        busy.current = false;
      }
    },
    [meta, storage, notice],
  );
  const recordUsage = useCallback(
    (usage: Usage) => {
      const current = stateRef.current;
      save({
        ...current,
        usage: [usage, ...current.usage.filter((u) => u.id !== usage.id)].slice(0, 200),
      });
    },
    [save],
  );
  const resolvedCandidates = candidates ?? EMPTY_CANDIDATES;
  const actions = useMemo(
    () => projectActions(state, resolvedCandidates),
    [state, resolvedCandidates],
  );
  const selectJob = useCallback(
    (id: string) => {
      if (!directory.jobs.some((item) => item.id === id)) return;
      setJobId(id);
      try {
        sessionStorage.setItem(`${key}:last`, id);
      } catch {
        setNotice(temporary);
      }
    },
    [directory, key],
  );
  const extract = useCallback(
    async (input: IngestInput) => {
      const { data } = await request<Extraction>('/api/ingest', { ...input, stage: 'extract' });
      if (data.usage) recordUsage(data.usage);
      return data;
    },
    [recordUsage],
  );
  const confirm = useCallback(
    (input: IngestInput) =>
      mutate(async () => {
        const answer = await request<Confirmed>('/api/ingest', { ...input, stage: 'confirm' });
        if (answer.meta.storage !== storage || answer.meta.snapshotId !== snapshotId)
          throw new Error('Your session has changed. Reload the page to continue.');
        save(insertCase(stateRef.current, answer.data));
        return answer.data.record;
      }),
    [mutate, storage, snapshotId, save],
  );
  const review = useCallback(
    (action: Action, decisionInput: Review) =>
      mutate(async () => {
        const decision = reviewSchema.parse(decisionInput);
        if (action.id !== decision.actionId) throw new Error('The selected case has changed.');
        if (storage === 'browser')
          save(localReview(stateRef.current, resolvedCandidates, decision));
        else applyShared(await request<WorkspaceState>('/api/review', decision));
      }),
    [mutate, storage, save, resolvedCandidates, applyShared],
  );
  const setPolicy = useCallback(
    (next: Policy) =>
      mutate(async () => {
        if (storage === 'browser') save(localPolicy(stateRef.current, next));
        else applyShared(await request<WorkspaceState>('/api/policy', next, 'PATCH'));
      }),
    [mutate, storage, save, applyShared],
  );
  const pair = useCallback(
    (code?: string) =>
      mutate(async () => {
        const result = await request<{ code: string }>('/api/pair', code ? { code } : {});
        if (code) applyShared(await request<WorkspaceState>('/api/session', {}));
        return result.data.code;
      }),
    [mutate, applyShared],
  );
  const sos = useCallback(async (id: string) => {
    return (await request<HistoryItem[]>(`/api/sos?id=${encodeURIComponent(id)}`)).data;
  }, []);
  const exportAudit = useCallback(() => {
    exportEvents(
      stateRef.current.events,
      snapshotId,
      storage === 'browser' ? 'Observation on this device' : 'Shared workspace',
    );
  }, [snapshotId, storage]);
  const chat = useCallback(
    async (input: ChatInput) => {
      const { data } = await request<ChatReply>('/api/chat', input);
      if (data.usage) recordUsage(data.usage);
      return data;
    },
    [recordUsage],
  );
  const summarize = useCallback(
    async (input: SummarizeInput) => {
      const { data } = await request<SummaryDraft>('/api/summarize', input);
      if (data.usage) recordUsage(data.usage);
      return data;
    },
    [recordUsage],
  );
  const resetSession = useCallback(() => {
    // Full reload forces WorkbenchProvider to remount and open a fresh session via ?new=1.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${window.location.pathname}?new=1`);
  }, []);
  const desk: Workbench = useMemo(
    () => ({
      ...state,
      ...directory,
      ...summary,
      actions,
      manifest,
      storage,
      notice:
        notice ?? (needsQueues && candidates === null && meta ? 'Loading work queues…' : null),
      ready: !!meta,
      capabilities: meta?.capabilities ?? offline,
      job: directory.jobs.find((item) => item.id === jobId) ?? initialJob,
      selectJob,
      candidates: resolvedCandidates,
      recordUsage,
      extract,
      confirm,
      review,
      setPolicy,
      pair,
      sos,
      exportAudit,
      chat,
      summarize,
      resetSession,
    }),
    [
      state,
      directory,
      summary,
      actions,
      manifest,
      storage,
      notice,
      needsQueues,
      candidates,
      meta,
      jobId,
      initialJob,
      selectJob,
      resolvedCandidates,
      recordUsage,
      extract,
      confirm,
      review,
      setPolicy,
      pair,
      sos,
      exportAudit,
      chat,
      summarize,
      resetSession,
    ],
  );
  return <Desk.Provider value={desk}>{children}</Desk.Provider>;
}
