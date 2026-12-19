import { useId, useMemo, useState, type FormEvent } from 'react';
import type { Facts } from '@/contracts/events';
import type { Part } from '@/contracts/snapshot';
import { SearchPicker, type SearchOption } from '@/ui/primitives/search-picker';
import { Select } from '@/ui/primitives/select';
import styles from './facts.module.css';

type Props = {
  draft: Draft;
  onChange: (draft: Draft) => void;
  knownChargeGrams?: number | null;
  expectedPart?: string | null;
  parts: Part[];
  onConfirm: (facts: Facts) => void;
  pending: boolean;
  error: string | null;
};

type Item = Facts['parts'][number];
export type Draft = Omit<Facts, 'minutes' | 'chargeGrams' | 'parts'> & {
  minutes: string;
  kilograms: string;
  parts: (Omit<Item, 'quantity'> & { quantity: string })[];
};

type Issue = { name: string; message: string };
type Editable = Exclude<keyof Draft, 'evidence'>;

const intents: Record<Facts['intent'], string> = {
  unknown: 'Not specified',
  check: 'Request a check',
  report: 'Submit a report',
  part: 'Request a part',
  quote: 'Request a quote',
  eta: 'Check arrival time',
};
const intentOptions = Object.entries(intents).map(([value, label]) => ({ value, label }));
const partStateOptions: { value: Item['state']; label: string }[] = [
  { value: 'unknown', label: 'Not specified' },
  { value: 'needed', label: 'Needed' },
  { value: 'installed', label: 'Installed' },
];
const questions = {
  completed: 'Work completed?',
  leakTestDone: 'Leak test done?',
};
const answers = [
  [null, 'Not specified'],
  [true, 'Yes'],
  [false, 'No'],
] as const;
const maxItems = 20;

export function makeDraft({ minutes, chargeGrams, parts, ...facts }: Facts): Draft {
  return {
    ...facts,
    minutes: minutes?.toString() ?? '',
    kilograms: chargeGrams === null ? '' : String(chargeGrams / 1000),
    parts: parts.map((item) => ({
      ...item,
      quantity: String(item.quantity),
    })),
  };
}

export function editDraft<K extends Editable>(draft: Draft, field: K, value: Draft[K]): Draft {
  const sourceField = field === 'kilograms' ? 'chargeGrams' : field;
  return {
    ...draft,
    [field]: value,
    evidence: draft.evidence.filter((proof) => proof.field !== sourceField),
  };
}

function decimal(value: string) {
  return value
    .trim()
    .replace(/^(\d)[ \u00a0\u202f](?=\d{3}(?:[.,]|$))/, '$1')
    .replace(',', '.');
}

export function validateDraft(draft: Draft, catalog: ReadonlyMap<string, string>): Facts | Issue {
  const { minutes: duration, kilograms, parts, ...facts } = draft;
  const time = decimal(duration);
  const minutes = time === '' ? null : Number(time);
  if (minutes !== null && (!/^\d+$/.test(time) || minutes < 1 || minutes > 1440)) {
    return {
      name: 'minutes',
      message: 'Enter a duration from 1 to 1,440 minutes, with no decimals.',
    };
  }
  const charge = decimal(kilograms);
  const chargeGrams = charge === '' ? null : Math.round(Number(charge) * 1000);
  if (chargeGrams !== null && (!/^\d+(?:\.\d{1,3})?$/.test(charge) || chargeGrams > 1000000)) {
    return {
      name: 'charge',
      message: 'Enter a charge from 0 to 1,000 kg, with up to three decimal places.',
    };
  }
  const items: Item[] = [];
  for (const [i, item] of parts.entries()) {
    if (!catalog.has(item.ref)) {
      return {
        name: `part-${i}`,
        message: 'Choose the part from the catalog or remove this line.',
      };
    }
    const amount = decimal(item.quantity);
    const quantity = Number(amount);
    if (!/^\d+(?:\.\d+)?$/.test(amount) || quantity <= 0 || quantity > 1000) {
      return {
        name: `quantity-${i}`,
        message: 'Enter a quantity greater than zero, up to 1,000.',
      };
    }
    items.push({ ...item, quantity });
  }
  return { ...facts, minutes, chargeGrams, parts: items };
}

function partLabel(part: Part) {
  const variant = part.ref.match(/-UNI-(\d+)$/)?.[1];
  return variant ? `${part.label.trim()} · variant ${variant}` : part.label;
}

function PartPicker({
  options,
  label,
  selected,
  name,
  invalid,
  describedBy,
  disabled,
  onSelect,
}: {
  options: SearchOption[];
  label: string | undefined;
  selected: string;
  name: string;
  invalid: boolean;
  describedBy?: string;
  disabled: boolean;
  onSelect: (ref: string) => void;
}) {
  const invalidStyle = invalid ? { borderColor: 'var(--danger)' } : undefined;
  const trigger = label ? (
    <button
      type="button"
      name={name}
      className={styles.link}
      disabled={disabled}
      aria-describedby={describedBy}
      style={invalidStyle}
    >
      Change
    </button>
  ) : (
    <button
      type="button"
      name={name}
      className={styles.add}
      disabled={disabled}
      aria-describedby={describedBy}
      style={invalidStyle}
    >
      Choose a part ({options.length})
    </button>
  );

  const picker = (
    <SearchPicker
      title="Choose a catalog part"
      description={`${options.length} parts across Lyon and Paris stock.`}
      placeholder="Search by name, brand, or reference…"
      emptyText="No part found."
      options={options}
      value={selected || undefined}
      onSelect={(ref) => {
        if (ref !== selected) onSelect(ref);
      }}
      trigger={trigger}
    />
  );

  if (label) {
    return (
      <div className={styles.selected}>
        <span>{label}</span>
        {picker}
      </div>
    );
  }
  return picker;
}

export function FactsEditor({
  draft,
  onChange,
  knownChargeGrams,
  expectedPart,
  parts,
  onConfirm,
  pending,
  error,
}: Props) {
  const [issue, setIssue] = useState<Issue | null>(null);
  const errorId = useId();
  const intentId = useId();
  const statusIdPrefix = useId();

  const { catalog, partOptions } = useMemo(() => {
    const sorted = [...parts].sort((a, b) => {
      if (a.ref === expectedPart) return -1;
      if (b.ref === expectedPart) return 1;
      return partLabel(a).localeCompare(partLabel(b), 'en');
    });
    const map = new Map<string, string>();
    const options: SearchOption[] = [];
    for (const part of sorted) {
      const label = partLabel(part);
      map.set(part.ref, label);
      options.push({
        value: part.ref,
        label,
        subtitle: `${part.ref} · Lyon ${part.stock.Vénissieux} / Paris ${part.stock.Gennevilliers}`,
        badge: part.ref === expectedPart ? 'Expected' : undefined,
        searchText: `${label} ${part.ref} ${part.brand} ${part.family}`,
      });
    }
    return { catalog: map, partOptions: options };
  }, [parts, expectedPart]);

  function inputProps(name: string) {
    return {
      name,
      'aria-invalid': issue?.name === name,
      'aria-describedby': issue?.name === name ? errorId : undefined,
    };
  }

  function feedback(name: string) {
    return (
      issue?.name === name && (
        <p className={styles.error} id={errorId} role="alert">
          {issue.message}
        </p>
      )
    );
  }

  function change<K extends Editable>(field: K, value: Draft[K]) {
    setIssue(null);
    onChange(editDraft(draft, field, value));
  }

  function editPart(index: number, patch: Partial<Draft['parts'][number]>) {
    change(
      'parts',
      draft.parts.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function evidence(field: keyof Facts) {
    return draft.evidence
      .filter((proof) => proof.field === field)
      .map(({ excerpt }, i) => (
        <p className={styles.source} key={i}>
          “
          {excerpt.replace(
            /\b[A-Z]{2,}-[A-Z]{2,}-\d+\b/g,
            (ref) => `[${catalog.get(ref) ?? 'part to identify'}]`,
          )}
          ”
        </p>
      ));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const result = validateDraft(draft, catalog);
    if ('message' in result) {
      setIssue(result);
      const control = event.currentTarget.elements.namedItem(result.name);
      if (control instanceof HTMLElement) control.focus();
      return;
    }
    onConfirm(result);
  }

  return (
    <form className={styles.form} onSubmit={submit} aria-busy={pending} noValidate>
      <fieldset className={styles.fields} disabled={pending}>
        <div className={styles.field}>
          <label className={styles.field} htmlFor={intentId}>
            Work order purpose
          </label>
          <Select
            id={intentId}
            ariaLabel="Work order purpose"
            value={draft.intent}
            disabled={pending}
            options={intentOptions}
            onValueChange={(value) => change('intent', value as Facts['intent'])}
          />
          {evidence('intent')}
        </div>
        <div className={styles.row}>
          <div className={styles.field}>
            <label className={styles.field}>
              Duration (min)
              <input
                {...inputProps('minutes')}
                inputMode="numeric"
                value={draft.minutes}
                onChange={(event) => {
                  event.currentTarget.setCustomValidity('');
                  change('minutes', event.target.value);
                }}
              />
            </label>
            {feedback('minutes')}
            {evidence('minutes')}
          </div>
          <div className={styles.field}>
            <label className={styles.field}>
              Charge (kg)
              <input
                {...inputProps('charge')}
                inputMode="decimal"
                value={draft.kilograms}
                onChange={(event) => {
                  event.currentTarget.setCustomValidity('');
                  change('kilograms', event.target.value);
                }}
              />
            </label>
            {draft.kilograms === '' &&
              knownChargeGrams !== undefined &&
              (knownChargeGrams === null ? (
                <p className={styles.hint}>Read from rating plate</p>
              ) : (
                <p className={styles.source}>
                  Machine record: {(knownChargeGrams / 1000).toLocaleString('en-GB')} kg
                </p>
              ))}
            {feedback('charge')}
            {evidence('chargeGrams')}
          </div>
        </div>
        <div className={`${styles.row} ${styles.questions}`}>
          {(['completed', 'leakTestDone'] as const).map((field) => (
            <fieldset key={field} className={styles.field}>
              <legend>{questions[field]}</legend>
              <div className={styles.choices}>
                {answers.map(([value, label]) => (
                  <label key={label}>
                    <input
                      type="radio"
                      name={field}
                      checked={draft[field] === value}
                      onChange={() => change(field, value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {evidence(field)}
            </fieldset>
          ))}
        </div>
        <div className={styles.piece}>
          {draft.parts.map((item, i) => {
            const fieldName = `part-${i}`;
            const statusId = `${statusIdPrefix}-${i}`;
            return (
              <div key={`${i}-${item.ref}`} className={styles.field}>
                <PartPicker
                  options={partOptions}
                  label={catalog.get(item.ref)}
                  selected={item.ref}
                  name={fieldName}
                  invalid={issue?.name === fieldName}
                  describedBy={issue?.name === fieldName ? errorId : undefined}
                  disabled={pending}
                  onSelect={(ref) => editPart(i, { ref })}
                />
                {feedback(fieldName)}
                <div className={styles.row}>
                  <label className={styles.field}>
                    Quantity
                    <input
                      {...inputProps(`quantity-${i}`)}
                      inputMode="decimal"
                      value={item.quantity}
                      onChange={(event) => {
                        event.currentTarget.setCustomValidity('');
                        editPart(i, { quantity: event.target.value });
                      }}
                    />
                  </label>
                  <div className={styles.field}>
                    <label htmlFor={statusId}>Status</label>
                    <Select
                      id={statusId}
                      ariaLabel="Part status"
                      value={item.state}
                      disabled={pending}
                      options={partStateOptions}
                      onValueChange={(value) => editPart(i, { state: value as Item['state'] })}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() =>
                      change(
                        'parts',
                        draft.parts.filter((_, index) => index !== i),
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
                {feedback(`quantity-${i}`)}
              </div>
            );
          })}
          {evidence('parts')}
          {parts.length === 0 ? (
            <p className={styles.hint}>Parts catalog unavailable</p>
          ) : draft.parts.length < maxItems ? (
            <button
              type="button"
              className={styles.add}
              onClick={() =>
                change('parts', [...draft.parts, { ref: '', quantity: '', state: 'unknown' }])
              }
            >
              Add a part
            </button>
          ) : (
            <p className={styles.hint}>Limit of 20 parts reached.</p>
          )}
        </div>
      </fieldset>
      {!pending && !issue && error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? 'Confirming…' : error ? 'Try again' : 'Confirm work order'}
      </button>
    </form>
  );
}
