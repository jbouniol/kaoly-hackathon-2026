'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, Download, Search } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { isReplayEligible } from '@/rules/governance';
import type { Queue } from '@/contracts/events';
import {
  amount,
  buildQueues,
  dateLabel,
  displayStatus,
  queues,
  states,
  type RecordItem,
} from '@/features/operations/records';
import { ReviewSheet } from '@/features/operations/review';
import { Thresholds } from '@/features/operations/thresholds';
import s from '@/features/operations/operations.module.css';

const names = Object.keys(queues) as Queue[];
const normalize = (text: string) =>
  text.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');

export default function OperationsPage() {
  const desk = useWorkbench();
  const { actions, cases, jobs, candidates } = desk;
  const all = useMemo(
    () => buildQueues({ actions, cases, jobs, candidates }),
    [actions, cases, jobs, candidates],
  );
  const [filter, setFilter] = useState<Queue>();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<string>();
  const [opened, setOpened] = useState(false);
  const [limit, setLimit] = useState(30);
  const row = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const restore = useRef<number | null>(null);
  const current = filter ?? (all[0]?.record ? all[0].queue : 'field');
  const query = normalize(search.trim());
  const results = all.filter(
    (item) =>
      item.queue === current &&
      (!category ||
        (category === 'comparable'
          ? item.candidate && isReplayEligible(item.candidate)
          : item.candidate?.category === category)) &&
      (!query ||
        normalize(
          [
            item.title,
            item.record?.note,
            item.job?.techName,
            item.job?.branch,
            item.action?.title,
            item.candidate?.detail,
            item.candidate?.entityRef,
            item.job?.id,
          ].join(' '),
        ).includes(query)),
  );
  const active = results.find((item) => item.id === selected) ?? results[0];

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
    setOpened(false);
    setLimit(30);
  }

  function open(item: RecordItem) {
    restore.current = list.current?.scrollTop ?? 0;
    setSelected(item.id);
    setFilter(item.queue);
    setOpened(true);
    if (item.job && item.job.id !== desk.job.id) desk.selectJob(item.job.id);
  }

  if (!desk.ready)
    return (
      <div className={s.work}>
        {desk.notice ? (
          <button className={s.link} onClick={() => window.location.reload()}>
            Recharger les dossiers
          </button>
        ) : (
          <p role="status">Lecture des bons…</p>
        )}
      </div>
    );
  return (
    <div className={s.work} data-open={opened && !!active}>
      <header className={s.toolbar}>
        <h1>Revue des dossiers</h1>
        <button className={s.back} ref={back} onClick={() => setOpened(false)}>
          <ArrowLeft size={18} aria-hidden />
          Retour à la file
        </button>
        <div className={s.tools}>
          <Thresholds desk={desk} item={active} />
          {desk.events.length > 0 && (
            <button className={s.link} onClick={desk.exportAudit}>
              <Download size={18} aria-hidden />
              Exporter le journal
            </button>
          )}
        </div>
      </header>
      {desk.events[0]?.caseId === 'policy' && (
        <p role="status" className="text-success">
          {desk.events[0].label} · {desk.events[0].reason}
        </p>
      )}
      <nav className={s.tabs} aria-label="Files de travail">
        {names.map((queue) => (
          <button key={queue} aria-pressed={current === queue} onClick={() => switchQueue(queue)}>
            {queues[queue]}{' '}
            <span>
              {!candidates.length &&
              desk.manifest.capabilities.includes('queues') &&
              queue !== 'field'
                ? '…'
                : all.filter((row) => row.queue === queue).length}
            </span>
          </button>
        ))}
      </nav>
      <div className={s.workspace}>
        <aside className={s.inbox} aria-label={queues[current]}>
          <label className={s.search}>
            <Search size={18} aria-hidden />
            <input
              type="search"
              aria-label="Rechercher dans la file"
              placeholder={
                current === 'collections'
                  ? 'Client, facture, montant…'
                  : 'Client, technicien, note…'
              }
              value={search}
              onChange={(e) => switchQueue(current, e.target.value, category)}
            />
          </label>
          {candidates.length > 0 && (current === 'contracts' || current === 'collections') && (
            <select
              className={s.category}
              aria-label="Type de dossier"
              value={category}
              onChange={(e) => switchQueue(current, search, e.target.value)}
            >
              <option value="">Tous les dossiers</option>
              {current === 'contracts' ? (
                <>
                  <option value="renewal">Renouvellements</option>
                  <option value="dispute">Litiges</option>
                  <option value="crosswalk">Fiches à rapprocher</option>
                </>
              ) : (
                <option value="comparable">Relances comparables pour le rejeu</option>
              )}
            </select>
          )}
          <div className={s.list} ref={list}>
            {results.slice(0, limit).map((item) => {
              const { action, record, candidate } = item;
              const checked = item.id === active?.id;
              const status = displayStatus(item);
              return (
                <button
                  className={s.row}
                  key={item.id}
                  ref={checked ? row : null}
                  aria-current={checked}
                  onClick={() => open(item)}
                >
                  <strong>{item.title}</strong>
                  <span className={s.snippet}>
                    {record && action ? action.title : record?.note || candidate?.detail}
                  </span>
                  {record && action && <span className={s.snippet}>{record.note}</span>}
                  <span className={s.rowMeta}>
                    <b data-state={status}>{status ? states[status] : 'À lire'}</b>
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
              <button className={s.link} onClick={() => setLimit(limit + 30)}>
                Afficher la suite ({results.length - limit})
              </button>
            )}
            {!results.length && (
              <div className={s.empty}>
                <p>
                  {!candidates.length &&
                  desk.manifest.capabilities.includes('queues') &&
                  current !== 'field'
                    ? desk.notice
                      ? 'Dossiers indisponibles.'
                      : 'Lecture des dossiers…'
                    : query || category
                      ? 'Aucun bon à vérifier avec ces filtres.'
                      : current === 'field'
                        ? 'Aucun bon confirmé sur le terrain.'
                        : 'Aucun dossier dans cette file.'}
                </p>
                {query || category ? (
                  <button className={s.link} onClick={() => switchQueue(current)}>
                    Effacer les filtres
                  </button>
                ) : (
                  <Link className={s.link} href="/">
                    Revenir au terrain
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
          current === 'field' &&
          !query && (
            <div>
              <ReviewSheet
                item={{
                  id: desk.job.id,
                  title: desk.job.clientName,
                  job: desk.job,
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
