'use client';

import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, Download, History, Mail, Search } from 'lucide-react';
import { useConversations } from '@/client/conversations';
import { useWorkbench } from '@/client/session';
import type { Queue } from '@/contracts/events';
import { DEMO_SCENARIOS, normalizeText } from '@/rules/common';
import { isReplayEligible } from '@/rules/governance';
import { AiLogDrawer } from '@/ui/ai-log-drawer';
import { Select } from '@/ui/primitives/select';
import { StatusBadge } from '@/ui/status-badge';
import { SummaryEmailModal } from '@/ui/summary-email';
import {
  amount,
  buildQueues,
  dateLabel,
  displayStatus,
  isQueue,
  queues,
  searchText,
  type RecordItem,
} from '@/features/operations/records';
import { ReviewSheet } from '@/features/operations/review';
import { Thresholds } from '@/features/operations/thresholds';
import s from '@/features/operations/operations.module.css';

function OperationsHistoryButton({ usageCount }: { usageCount: number }) {
  const conversations = useConversations();
  const count = conversations.length > 0 ? conversations.length : usageCount;
  return (
    <>
      <History size={17} aria-hidden />
      History{count > 0 ? ` (${count})` : ''}
    </>
  );
}

const names = Object.keys(queues) as Queue[];
const [DYLAN, YASMINE] = DEMO_SCENARIOS;
const PAUSA_REF = 'FA2026-011438';

const queueColors: Record<Queue, string> = {
  field: 'var(--ink)',
  contracts: 'var(--success)',
  collections: 'var(--copper)',
  parts: 'var(--muted)',
};

const CONTRACT_OPTIONS = [
  { value: '', label: 'All cases' },
  { value: 'renewal', label: 'Renewals' },
  { value: 'dispute', label: 'Disputes' },
  { value: 'crosswalk', label: 'Records to match' },
];

const COLLECTION_OPTIONS = [
  { value: '', label: 'All cases' },
  { value: 'comparable', label: 'Follow-ups eligible for replay' },
];

type StatusTally = {
  pending: number;
  blocked: number;
  approved: number;
  rejected: number;
};

type PendingTarget = {
  caseId?: string;
  jobId?: string;
  entityRef?: string;
  queue?: Queue;
};

function emptyTally(): StatusTally {
  return { pending: 0, blocked: 0, approved: 0, rejected: 0 };
}

function QueueBreakdownBar({
  counts,
  total,
  current,
  tally,
  queuesLoading,
  onSelect,
}: {
  counts: Record<Queue, number>;
  total: number;
  current: Queue;
  tally: StatusTally;
  queuesLoading: boolean;
  onSelect: (queue: Queue) => void;
}) {
  const segments = useMemo(() => {
    if (total <= 0) return [];
    const nonZero = names.filter((queue) => counts[queue] > 0);
    const gap = 4;
    const usable = 1000 - Math.max(0, nonZero.length - 1) * gap;
    const minSeg = 14;
    const raw = nonZero.map((queue) => (counts[queue] / total) * usable);
    const smallCount = raw.filter((width) => width < minSeg).length;
    const largeSum = raw.reduce((sum, width) => sum + (width >= minSeg ? width : 0), 0);
    const remaining = Math.max(0, usable - smallCount * minSeg);
    let cursor = 0;
    return nonZero.map((queue, index) => {
      const width =
        raw[index] < minSeg ? minSeg : largeSum > 0 ? (raw[index] / largeSum) * remaining : minSeg;
      const segment = { queue, x: cursor, width };
      cursor += width + gap;
      return segment;
    });
  }, [counts, total]);

  const barLabel = queuesLoading
    ? `Queue breakdown loading. Field: ${counts.field}.`
    : `Queue breakdown: ${names.map((queue) => `${queues[queue]} ${counts[queue]}`).join(', ')}.`;

  const tallyLoading = queuesLoading && current !== 'field';

  return (
    <section className={s.breakdown} aria-label="Queue distribution">
      <div className={s.barWrap}>
        <svg
          className={s.barSvg}
          viewBox="0 0 1000 8"
          preserveAspectRatio="none"
          role="img"
          aria-label={barLabel}
        >
          {segments.length === 0 ? (
            <rect x={0} y={0} width={1000} height={8} rx={2} fill="var(--line)" />
          ) : (
            segments.map(({ queue, x, width }) => (
              <rect
                key={queue}
                x={x}
                y={0}
                width={width}
                height={8}
                rx={2}
                fill={queueColors[queue]}
                opacity={current === queue ? 1 : 0.42}
              />
            ))
          )}
        </svg>
        {segments.length > 0 && (
          <div className={s.barOverlay}>
            {segments.map(({ queue, width }) => (
              <button
                key={queue}
                type="button"
                className={s.barHit}
                style={{ flexGrow: width }}
                aria-label={`Filter by ${queues[queue]} (${counts[queue]})`}
                onClick={() => onSelect(queue)}
              />
            ))}
          </div>
        )}
      </div>
      <div className={s.breakdownMeta}>
        <div className={s.legend}>
          {names.map((queue) => (
            <button
              key={queue}
              type="button"
              className={s.legendItem}
              aria-pressed={current === queue}
              onClick={() => onSelect(queue)}
            >
              <span
                className={s.swatch}
                style={{ backgroundColor: queueColors[queue] }}
                aria-hidden="true"
              />
              <span>{queues[queue]}</span>
              <strong>{queuesLoading && queue !== 'field' ? '…' : counts[queue]}</strong>
            </button>
          ))}
        </div>
        <dl className={s.tally} aria-label={`${queues[current]} status summary`}>
          <div>
            <dt>To approve</dt>
            <dd>{tallyLoading ? '…' : tally.pending}</dd>
          </div>
          <div>
            <dt>To verify</dt>
            <dd data-state="blocked">{tallyLoading ? '…' : tally.blocked}</dd>
          </div>
          <div>
            <dt>Approved</dt>
            <dd data-state="approved">{tallyLoading ? '…' : tally.approved}</dd>
          </div>
          <div>
            <dt>Rejected</dt>
            <dd data-state="rejected">{tallyLoading ? '…' : tally.rejected}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

function OperationsSkeleton() {
  return (
    <div className={s.work} role="status" aria-busy="true">
      <span className="sr-only">Loading work orders…</span>
      <div className={s.skeletonHeader} aria-hidden="true">
        <div>
          <div className={`bs-skeleton ${s.skelTitle}`} />
          <div className={`bs-skeleton ${s.skelSubtitle}`} />
        </div>
        <div className={s.skeletonTools}>
          <div className={`bs-skeleton ${s.skelButton}`} />
          <div className={`bs-skeleton ${s.skelButton}`} />
        </div>
      </div>
      <div className={s.skeletonTabs} aria-hidden="true">
        {names.map((queue) => (
          <div key={queue} className={`bs-skeleton ${s.skelTab}`} />
        ))}
      </div>
      <div className={`bs-skeleton ${s.skelBar}`} aria-hidden="true" />
      <div className={s.workspace} aria-hidden="true">
        <div className={s.inbox}>
          <div className={`bs-skeleton ${s.skelSearch}`} />
          <div className={s.skeletonList}>
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className={s.skelRow}>
                <div className={`bs-skeleton ${s.skelLineWide}`} />
                <div className={`bs-skeleton ${s.skelLine}`} />
                <div className={`bs-skeleton ${s.skelLineShort}`} />
              </div>
            ))}
          </div>
        </div>
        <div className={s.sheet}>
          <div className={`bs-skeleton ${s.skelLineShort}`} />
          <div className={`bs-skeleton ${s.skelSheetTitle}`} />
          <div className={`bs-skeleton ${s.skelBlock}`} />
          <div className={`bs-skeleton ${s.skelLineWide}`} />
          <div className={`bs-skeleton ${s.skelLine}`} />
        </div>
      </div>
    </div>
  );
}

export default function OperationsPage() {
  const desk = useWorkbench();
  const { actions, cases, jobs, candidates, selectJob, ready, manifest, notice, usage } = desk;
  const activeJobId = desk.job.id;

  const all = useMemo(
    () => buildQueues({ actions, cases, jobs, candidates }),
    [actions, cases, jobs, candidates],
  );

  const indexed = useMemo(() => all.map((item) => ({ item, haystack: searchText(item) })), [all]);

  const { counts, tallies, total } = useMemo(() => {
    const nextCounts: Record<Queue, number> = {
      field: 0,
      contracts: 0,
      collections: 0,
      parts: 0,
    };
    const nextTallies: Record<Queue, StatusTally> = {
      field: emptyTally(),
      contracts: emptyTally(),
      collections: emptyTally(),
      parts: emptyTally(),
    };
    for (const item of all) {
      nextCounts[item.queue] += 1;
      const status = displayStatus(item);
      if (status === 'pending') nextTallies[item.queue].pending += 1;
      else if (status === 'blocked') nextTallies[item.queue].blocked += 1;
      else if (status === 'approved' || status === 'applied_internal')
        nextTallies[item.queue].approved += 1;
      else if (status === 'rejected') nextTallies[item.queue].rejected += 1;
    }
    return { counts: nextCounts, tallies: nextTallies, total: all.length };
  }, [all]);

  const [filter, setFilter] = useState<Queue>();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<string>();
  const [previewJobId, setPreviewJobId] = useState<string>();
  const [opened, setOpened] = useState(false);
  const [limit, setLimit] = useState(30);
  const [openThresholds, setOpenThresholds] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<PendingTarget | null>(null);

  const row = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const restore = useRef<number | null>(null);
  const tabRefs = useRef<Partial<Record<Queue, HTMLButtonElement | null>>>({});

  const queuesLoading =
    !candidates.length &&
    manifest.capabilities.includes('queues') &&
    (!notice || /loading/i.test(notice));

  // Read deep-link query params once on mount without useSearchParams() so static prerendering stays safe.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const caseId = params.get('case')?.trim() || undefined;
    const jobId = params.get('job')?.trim() || undefined;
    const queueRaw = params.get('queue')?.trim() || null;
    const queue = isQueue(queueRaw) ? queueRaw : undefined;
    const q = params.get('q')?.trim() || undefined;
    const thresholds = params.get('thresholds') === '1';

    queueMicrotask(() => {
      if (cancelled) return;
      if (thresholds) setOpenThresholds(true);
      if (queue) setFilter(queue);
      if (q) setSearch(q);
      if (caseId || jobId) setPendingTarget({ caseId, jobId, queue });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Resolve deep links and deferred shortcut targets once matching records arrive.
  useEffect(() => {
    if (!pendingTarget || !ready) return;
    let cancelled = false;
    const matchesTarget = (item: RecordItem) =>
      (pendingTarget.caseId &&
        (item.id === pendingTarget.caseId || item.record?.id === pendingTarget.caseId)) ||
      (pendingTarget.jobId && item.job?.id === pendingTarget.jobId) ||
      (pendingTarget.entityRef && item.candidate?.entityRef === pendingTarget.entityRef);

    const match =
      (pendingTarget.queue
        ? all.find((item) => item.queue === pendingTarget.queue && matchesTarget(item))
        : undefined) ?? all.find(matchesTarget);

    if (match) {
      if (match.job && match.job.id !== activeJobId) selectJob(match.job.id);
      queueMicrotask(() => {
        if (cancelled) return;
        setFilter(match.queue);
        setSelected(match.id);
        setPreviewJobId(undefined);
        setOpened(true);
        setPendingTarget(null);
      });
      return () => {
        cancelled = true;
      };
    }

    if (!queuesLoading) {
      if (pendingTarget.jobId) {
        const directJob = jobs.find((job) => job.id === pendingTarget.jobId);
        if (directJob) {
          if (directJob.id !== activeJobId) selectJob(directJob.id);
          queueMicrotask(() => {
            if (cancelled) return;
            setFilter('field');
            setSelected(undefined);
            setPreviewJobId(directJob.id);
            setOpened(true);
            setPendingTarget(null);
          });
          return () => {
            cancelled = true;
          };
        }
      }
      queueMicrotask(() => {
        if (!cancelled) setPendingTarget(null);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [pendingTarget, ready, all, jobs, queuesLoading, activeJobId, selectJob]);

  const current = filter ?? (all[0]?.record ? all[0].queue : 'field');
  const deferredSearch = useDeferredValue(search);
  const query = useMemo(() => normalizeText(deferredSearch.trim()), [deferredSearch]);
  const hasQuery = Boolean(search.trim());

  const results = useMemo(() => {
    const out: RecordItem[] = [];
    for (const { item, haystack } of indexed) {
      if (item.queue !== current) continue;
      if (
        category &&
        !(category === 'comparable'
          ? item.candidate && isReplayEligible(item.candidate)
          : item.candidate?.category === category)
      )
        continue;
      if (query && !haystack.includes(query)) continue;
      out.push(item);
    }
    return out;
  }, [indexed, current, category, query]);

  const previewJob =
    previewJobId && current === 'field' ? jobs.find((job) => job.id === previewJobId) : undefined;
  const active = previewJob
    ? undefined
    : (results.find((item) => item.id === selected) ?? results[0]);
  const fallbackJob =
    previewJob ?? (!active && current === 'field' && !hasQuery ? desk.job : undefined);

  useLayoutEffect(() => {
    if (opened) back.current?.focus();
    else if (restore.current !== null) {
      if (list.current) list.current.scrollTop = restore.current;
      row.current?.focus({ preventScroll: true });
      restore.current = null;
    }
  }, [opened]);

  function switchQueue(queue: Queue, text = '', type = '') {
    setCategory(type);
    restore.current = null;
    if (list.current) list.current.scrollTop = 0;
    setFilter(queue);
    setSearch(text);
    setSelected(undefined);
    setPreviewJobId(undefined);
    setPendingTarget(null);
    setOpened(false);
    setLimit(30);
  }

  function open(item: RecordItem) {
    restore.current = list.current?.scrollTop ?? 0;
    setSelected(item.id);
    setPreviewJobId(undefined);
    setPendingTarget(null);
    setFilter(item.queue);
    setOpened(true);
    if (item.job && item.job.id !== activeJobId) selectJob(item.job.id);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % names.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + names.length) % names.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = names.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextQueue = names[nextIndex];
    switchQueue(nextQueue);
    tabRefs.current[nextQueue]?.focus();
  }

  function openFieldShortcut(jobId: string) {
    const match = all.find(
      (item) => item.queue === 'field' && (item.job?.id === jobId || item.record?.jobId === jobId),
    );
    if (match) {
      setSearch('');
      setCategory('');
      open(match);
      return;
    }
    switchQueue('field');
    if (jobId !== activeJobId) selectJob(jobId);
    setPreviewJobId(jobId);
    setOpened(true);
  }

  function openPausaShortcut() {
    switchQueue('collections', PAUSA_REF);
    const match = all.find(
      (item) => item.queue === 'collections' && item.candidate?.entityRef === PAUSA_REF,
    );
    if (match) {
      setSelected(match.id);
      setOpened(true);
    } else {
      setPendingTarget({ queue: 'collections', entityRef: PAUSA_REF });
    }
  }

  const viewedJobId = active?.job?.id ?? active?.record?.jobId ?? fallbackJob?.id;
  const pausaActive = current === 'collections' && active?.candidate?.entityRef === PAUSA_REF;

  if (!ready) {
    if (notice) {
      return (
        <div className={s.work}>
          <button type="button" className={s.link} onClick={() => window.location.reload()}>
            Reload cases
          </button>
        </div>
      );
    }
    return <OperationsSkeleton />;
  }

  return (
    <div className={s.work} data-open={opened && (!!active || !!fallbackJob)}>
      <header className={s.toolbar}>
        <div className={s.heading}>
          <h1>Operations</h1>
          <p className={s.subtitle}>
            Compare field evidence against the schedule, record a reason, or adjust thresholds.
          </p>
        </div>
        <button type="button" className={s.back} ref={back} onClick={() => setOpened(false)}>
          <ArrowLeft size={18} aria-hidden />
          Back to queue
        </button>
        <div className={s.tools}>
          <Thresholds desk={desk} item={active} defaultOpen={openThresholds} />
          <AiLogDrawer
            usage={usage}
            trigger={
              <button type="button" className={s.link}>
                <OperationsHistoryButton usageCount={usage.length} />
              </button>
            }
          />
          <SummaryEmailModal
            scope={active?.job ? 'job' : 'executive'}
            jobId={active?.job?.id}
            defaultAudience={current === 'collections' ? 'finance' : 'dispatch'}
            trigger={
              <button type="button" className={s.link}>
                <Mail size={17} aria-hidden />
                Summary &amp; email
              </button>
            }
          />
          {desk.events.length > 0 && (
            <button type="button" className={s.link} onClick={desk.exportAudit}>
              <Download size={18} aria-hidden />
              Export log
            </button>
          )}
        </div>
      </header>
      {desk.events[0]?.caseId === 'policy' && (
        <p role="status" className="text-success">
          {desk.events[0].label} · {desk.events[0].reason}
        </p>
      )}
      <div className={s.tabs} role="tablist" aria-label="Work queues">
        {names.map((queue, index) => (
          <button
            key={queue}
            ref={(element) => {
              tabRefs.current[queue] = element;
            }}
            type="button"
            role="tab"
            id={`tab-${queue}`}
            aria-selected={current === queue}
            aria-controls="operations-queue-panel"
            tabIndex={current === queue ? 0 : -1}
            onClick={() => switchQueue(queue)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {queues[queue]} <span>{queuesLoading && queue !== 'field' ? '…' : counts[queue]}</span>
          </button>
        ))}
      </div>
      <QueueBreakdownBar
        counts={counts}
        total={total}
        current={current}
        tally={tallies[current]}
        queuesLoading={queuesLoading}
        onSelect={(queue) => switchQueue(queue)}
      />
      <div className={s.workspace}>
        <aside
          className={s.inbox}
          id="operations-queue-panel"
          role="tabpanel"
          aria-labelledby={`tab-${current}`}
        >
          <div className={s.shortcuts} aria-label="Quick work order shortcuts">
            <button
              type="button"
              className={s.chip}
              aria-pressed={current === 'field' && viewedJobId === DYLAN.jobId}
              onClick={() => openFieldShortcut(DYLAN.jobId)}
            >
              {DYLAN.label}
            </button>
            <button
              type="button"
              className={s.chip}
              aria-pressed={current === 'field' && viewedJobId === YASMINE.jobId}
              onClick={() => openFieldShortcut(YASMINE.jobId)}
            >
              Yasmine · R404A
            </button>
            <button
              type="button"
              className={s.chip}
              aria-pressed={pausaActive}
              onClick={openPausaShortcut}
            >
              Pausa Café · €260
            </button>
          </div>
          <label className={s.search}>
            <Search size={18} aria-hidden />
            <input
              type="search"
              aria-label="Search this queue"
              placeholder={
                current === 'collections'
                  ? 'Customer, invoice, amount…'
                  : 'Customer, technician, note…'
              }
              value={search}
              onChange={(event) => switchQueue(current, event.target.value, category)}
            />
          </label>
          {candidates.length > 0 && (current === 'contracts' || current === 'collections') && (
            <Select
              ariaLabel="Case type"
              className={s.category}
              value={category}
              onValueChange={(value) => switchQueue(current, search, value)}
              options={current === 'contracts' ? CONTRACT_OPTIONS : COLLECTION_OPTIONS}
            />
          )}
          <div className={s.list} ref={list}>
            {results.slice(0, limit).map((item) => {
              const { action, record, candidate } = item;
              const checked = item.id === active?.id;
              const status = displayStatus(item);
              return (
                <button
                  type="button"
                  className={s.row}
                  key={item.id}
                  ref={checked ? row : null}
                  aria-current={checked || undefined}
                  onClick={() => open(item)}
                >
                  <strong>{item.title}</strong>
                  <span className={s.snippet}>
                    {record && action ? action.title : record?.note || candidate?.detail}
                  </span>
                  {record && action && <span className={s.snippet}>{record.note}</span>}
                  <span className={s.rowMeta}>
                    <StatusBadge status={status} fallback="To read" />
                    {action?.amountCents != null
                      ? amount(action.amountCents, action.basis)
                      : record
                        ? dateLabel(record.createdAt)
                        : candidate?.dueDate && dateLabel(candidate.dueDate)}
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              );
            })}
            {results.length > limit && (
              <button type="button" className={s.link} onClick={() => setLimit(limit + 30)}>
                Show more ({results.length - limit})
              </button>
            )}
            {!results.length && (
              <div className={s.empty}>
                <p>
                  {queuesLoading && current !== 'field'
                    ? 'Loading cases…'
                    : !candidates.length &&
                        manifest.capabilities.includes('queues') &&
                        notice &&
                        current !== 'field'
                      ? 'Cases unavailable.'
                      : hasQuery || category
                        ? 'No cases match these filters.'
                        : current === 'field'
                          ? 'No confirmed field reports yet.'
                          : 'This queue is empty.'}
                </p>
                {hasQuery || category ? (
                  <button type="button" className={s.link} onClick={() => switchQueue(current)}>
                    Clear filters
                  </button>
                ) : (
                  <Link className={s.link} href="/">
                    Back to Field
                  </Link>
                )}
              </div>
            )}
          </div>
        </aside>
        {active ? (
          <div className={s.detail}>
            <ReviewSheet key={active.id} item={active} desk={desk} />
          </div>
        ) : (
          fallbackJob && (
            <div className={s.detail}>
              <ReviewSheet
                key={`job-${fallbackJob.id}`}
                item={{
                  id: fallbackJob.id,
                  title: fallbackJob.clientName,
                  job: fallbackJob,
                  queue: 'field',
                }}
                desk={desk}
              />
            </div>
          )
        )}
      </div>
    </div>
  );
}
