'use client';

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { normalizeText } from '@/rules/common';
import { Button } from './button';
import styles from './search-picker.module.css';

export type SearchOption = {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  searchText?: string;
};

function clean(value: string) {
  return normalizeText(value).replace(/[’'-]/g, ' ');
}

export function SearchPicker(props: {
  title: string;
  description?: string;
  placeholder?: string;
  emptyText?: string;
  options: SearchOption[];
  sortLabel?: string;
  value?: string;
  onSelect: (value: string) => void;
  trigger: React.ReactNode;
  shortcuts?: { value: string; label: string }[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}): React.JSX.Element {
  const {
    title,
    description,
    placeholder = 'Search…',
    emptyText = 'No matching entries.',
    options,
    sortLabel,
    value,
    onSelect,
    trigger,
    shortcuts,
    open: controlledOpen,
    onOpenChange,
  } = props;

  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const isOpen = controlledOpen ?? internalOpen;

  useEffect(() => {
    if (!isOpen) {
      queueMicrotask(() => {
        setQuery('');
        setActiveIndex(0);
      });
    }
  }, [isOpen]);

  function setOpen(next: boolean) {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
    if (!next) {
      setQuery('');
      setActiveIndex(0);
    }
  }

  const indexed = useMemo(
    () =>
      options.map((option) => ({
        option,
        haystack: clean(
          [option.label, option.subtitle, option.badge, option.searchText, option.value]
            .filter(Boolean)
            .join(' '),
        ),
      })),
    [options],
  );

  const filtered = useMemo(() => {
    const terms = clean(deferredQuery).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return options;
    return indexed
      .filter((entry) => terms.every((term) => entry.haystack.includes(term)))
      .map((entry) => entry.option);
  }, [deferredQuery, indexed, options]);

  const safeIndex = filtered.length ? Math.min(activeIndex, filtered.length - 1) : -1;

  function commit(nextValue: string) {
    onSelect(nextValue);
    setOpen(false);
  }

  function moveHighlight(delta: number) {
    if (!filtered.length) return;
    const next = (Math.max(0, safeIndex) + delta + filtered.length) % filtered.length;
    setActiveIndex(next);
    const node = listRef.current?.children[next];
    if (node instanceof HTMLElement && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveHighlight(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === 'Enter' && safeIndex >= 0 && filtered[safeIndex]) {
      event.preventDefault();
      commit(filtered[safeIndex].value);
    }
  }

  return (
    <Primitive.Root open={isOpen} onOpenChange={setOpen}>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Overlay className="bs-overlay">
          <Primitive.Content
            className={`bs-dialog ${styles.dialog}`}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              inputRef.current?.focus();
            }}
          >
            <div className={`bs-dialog-top ${styles.top}`}>
              <Primitive.Title>{title}</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Close">
                  <X size={20} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className={description ? styles.description : 'sr-only'}>
              {description ?? `Filter and choose from ${options.length} items.`}
            </Primitive.Description>

            <div className={styles.searchWrap}>
              <Search size={18} aria-hidden className={styles.searchIcon} />
              <input
                ref={inputRef}
                type="search"
                autoFocus
                role="combobox"
                aria-expanded={true}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-label={placeholder}
                className={`bs-input ${styles.searchInput}`}
                placeholder={placeholder}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
              />
              {query && (
                <Button
                  type="button"
                  variant="plain"
                  aria-label="Clear search"
                  className={styles.clearBtn}
                  onClick={() => {
                    setQuery('');
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden />
                </Button>
              )}
            </div>

            {shortcuts && shortcuts.length > 0 && !query.trim() && (
              <div className={styles.shortcuts} aria-label="Quick picks">
                {shortcuts.map((shortcut) => (
                  <button
                    key={shortcut.value}
                    type="button"
                    className={styles.shortcut}
                    onClick={() => commit(shortcut.value)}
                  >
                    {shortcut.label}
                  </button>
                ))}
              </div>
            )}

            <div className={styles.meta}>
              <span role="status" aria-live="polite">
                {filtered.length} of {options.length}
                {sortLabel ? ` · ${sortLabel}` : ''}
              </span>
              <span>↑↓ navigate · Enter select</span>
            </div>

            {filtered.length === 0 ? (
              <div className={styles.empty}>
                <p>{emptyText}</p>
                {query && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setQuery('');
                      setActiveIndex(0);
                      inputRef.current?.focus();
                    }}
                  >
                    Clear search
                  </Button>
                )}
              </div>
            ) : (
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={title}
                className={styles.list}
              >
                {filtered.map((option, index) => {
                  const selected = value !== undefined && option.value === value;
                  const highlighted = index === safeIndex;
                  return (
                    <li key={option.value} role="none">
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-highlighted={highlighted ? 'true' : undefined}
                        className={styles.option}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => commit(option.value)}
                      >
                        <span className={styles.optionBody}>
                          <span className={styles.optionLabel}>{option.label}</span>
                          {option.subtitle && (
                            <span className={styles.optionSubtitle}>{option.subtitle}</span>
                          )}
                        </span>
                        <span className={styles.optionAside}>
                          {option.badge && (
                            <span className={styles.badge} data-badge={option.badge}>
                              {option.badge}
                            </span>
                          )}
                          {selected && <Check size={18} aria-hidden className={styles.check} />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
