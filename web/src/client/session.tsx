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
import { reviewSchema, type Candidate } from '@/contracts/events';
import type { Manifest, Job, Part, Group, Metric, HistoryItem } from '@/contracts/snapshot';
import type { Workbench } from '@/contracts/workbench';
import type { WorkspaceState, Meta, Confirmed, Extraction, Result } from '@/contracts/http';
import { request } from './api';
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
  if (!value) throw new Error('Dossier inaccessible hors de l’espace de travail.');
  return value;
}

const offline = {
  extract: false,
  voice: false,
  transcribe: false,
  pair: false,
  liveInternal: false,
};
const temporary = 'Mémoire de cet onglet uniquement. Exportez le journal avant de fermer.';
const disconnected = 'Synchronisation interrompue. Vérifiez la connexion avant de valider.';

type Directory = { jobs: Job[]; parts: Part[] };
type Summary = { metrics: Metric[]; groups: Group[] };
type Page = { items: Candidate[]; next: number | null };
async function loadSection<T>(
  section: string,
  snapshotId: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(`/desk?section=${section}&v=${encodeURIComponent(snapshotId)}`, {
    signal,
  });
  if (!response.ok) throw new Error('Lecture impossible');
  const data = await response.json();
  if (data.snapshotId !== snapshotId) throw new Error('Nouvelle version disponible');
  return data;
}

async function readCandidates(id: string, signal: AbortSignal) {
  const candidates: Candidate[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: Page = await loadSection<Page>(`queue&offset=${offset}`, id, signal);
    candidates.push(...page.items);
    if (page.next !== null && page.next <= offset) throw new Error('Pagination invalide');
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
    const loadDirectory = loadSection<Directory>('directory', snapshotId, signal);
    const loadSession = request<WorkspaceState>('/api/session', {});
    Promise.all([loadDirectory, loadSession])
      .then(([data, session]) => {
        if (signal.aborted) return;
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
          setNotice('Ouverture impossible. Vérifiez votre connexion et rechargez la page.');
      });
    loadSection<Summary>('summary', snapshotId, signal)
      .then(setSummary)
      .catch(() => {
        if (!signal.aborted)
          setNotice('Les chiffres ne sont pas disponibles. Rechargez la page pour réessayer.');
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
          setNotice('Impossible de lire les files. Rechargez la page pour réessayer.');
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
        const data = await request<WorkspaceState>('/api/queue?since=0');
        if (active && before === revision.current && !busy.current) applyShared(data);
      } catch {
        if (active) setNotice(disconnected);
      } finally {
        reading = false;
      }
    };
    const timer = window.setInterval(refresh, 3000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [storage, applyShared]);

  function save(next: WorkspaceState) {
    install(next);
    if (storage !== 'browser') return;
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      setNotice(temporary);
    }
  }
  async function mutate<T>(run: () => Promise<T>) {
    if (!meta || busy.current)
      throw new Error('Une opération est déjà en cours. Réessayez dans un instant.');
    if (storage === 'postgres' && notice === disconnected) throw new Error(disconnected);
    busy.current = true;
    try {
      return await run();
    } finally {
      busy.current = false;
    }
  }
  function recordUsage(usage: WorkspaceState['usage'][number]) {
    if (storage !== 'browser') return;
    const current = stateRef.current;
    save({ ...current, usage: [usage, ...current.usage.filter((u) => u.id !== usage.id)] });
  }
  const actions = useMemo(() => projectActions(state, candidates ?? []), [state, candidates]);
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
  const desk: Workbench = {
    ...state,
    ...directory,
    ...summary,
    actions,
    manifest,
    storage,
    notice:
      notice ??
      (needsQueues && candidates === null && meta ? 'Lecture des files de travail…' : null),
    ready: !!meta,
    capabilities: meta?.capabilities ?? offline,
    job: directory.jobs.find((item) => item.id === jobId) ?? initialJob,
    selectJob,
    candidates: candidates ?? [],
    recordUsage,
    async extract(input) {
      const { data } = await request<Extraction>('/api/ingest', { ...input, stage: 'extract' });
      if (data.usage) recordUsage(data.usage);
      return data;
    },
    confirm(input) {
      return mutate(async () => {
        const answer = await request<Confirmed>('/api/ingest', { ...input, stage: 'confirm' });
        if (answer.meta.storage !== storage || answer.meta.snapshotId !== snapshotId)
          throw new Error('La session a changé. Rechargez la page avant de poursuivre.');
        save(insertCase(stateRef.current, answer.data));
        return answer.data.record;
      });
    },
    review(action, review) {
      return mutate(async () => {
        const decision = reviewSchema.parse(review);
        if (action.id !== decision.actionId) throw new Error('Le dossier sélectionné a changé.');
        if (storage === 'browser') save(localReview(stateRef.current, candidates ?? [], decision));
        else applyShared(await request<WorkspaceState>('/api/review', decision));
      });
    },
    setPolicy(next) {
      return mutate(async () => {
        if (storage === 'browser') save(localPolicy(stateRef.current, next));
        else applyShared(await request<WorkspaceState>('/api/policy', next, 'PATCH'));
      });
    },
    pair(code) {
      return mutate(async () => {
        const result = await request<{ code: string }>('/api/pair', code ? { code } : {});
        if (code) applyShared(await request<WorkspaceState>('/api/session', {}));
        return result.data.code;
      });
    },
    async sos(id) {
      return (await request<HistoryItem[]>(`/api/sos?id=${encodeURIComponent(id)}`)).data;
    },
    exportAudit() {
      exportEvents(
        state.events,
        snapshotId,
        storage === 'browser' ? 'Observation sur cet appareil' : 'Espace partagé',
      );
    },
  };
  return <Desk.Provider value={desk}>{children}</Desk.Provider>;
}
