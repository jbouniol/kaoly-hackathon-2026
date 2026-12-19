import { useId, useMemo, useState, type FormEvent } from 'react';
import type { Facts } from '@/contracts/events';
import type { Part } from '@/contracts/snapshot';
import styles from './facts.module.css';

type Props = {
  draft: Draft;
  onChange: (draft: Draft) => void;
  knownChargeGrams?: number | null;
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
  unknown: 'Non précisé',
  check: 'Demander une vérification',
  report: 'Faire un compte rendu',
  part: 'Demander une pièce',
  quote: 'Demander un devis',
  eta: 'Vérifier l’heure de passage',
};
const questions = {
  completed: 'Intervention terminée ?',
  leakTestDone: 'Contrôle d’étanchéité fait ?',
};
const answers = [
  [null, 'Non précisé'],
  [true, 'Oui'],
  [false, 'Non'],
] as const;
const maxItems = 20;

export function makeDraft({ minutes, chargeGrams, parts, ...facts }: Facts): Draft {
  return {
    ...facts,
    minutes: minutes?.toString() ?? '',
    kilograms: chargeGrams === null ? '' : String(chargeGrams / 1000).replace('.', ','),
    parts: parts.map((item) => ({
      ...item,
      quantity: String(item.quantity).replace('.', ','),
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
    return { name: 'minutes', message: 'Indiquez une durée de 1 à 1 440 minutes, sans décimales.' };
  }
  const charge = decimal(kilograms);
  const chargeGrams = charge === '' ? null : Math.round(Number(charge) * 1000);
  if (chargeGrams !== null && (!/^\d+(?:\.\d{1,3})?$/.test(charge) || chargeGrams > 1000000)) {
    return {
      name: 'charge',
      message: 'Indiquez une charge de 0 à 1 000 kg, avec trois décimales au maximum.',
    };
  }
  const items: Item[] = [];
  for (const [i, item] of parts.entries()) {
    if (!catalog.has(item.ref)) {
      return {
        name: `part-${i}`,
        message: 'Choisissez la pièce dans le catalogue ou retirez cette ligne.',
      };
    }
    const amount = decimal(item.quantity);
    const quantity = Number(amount);
    if (!/^\d+(?:\.\d+)?$/.test(amount) || quantity <= 0 || quantity > 1000) {
      return {
        name: `quantity-${i}`,
        message: 'Indiquez une quantité supérieure à zéro, jusqu’à 1 000.',
      };
    }
    items.push({ ...item, quantity });
  }
  return { ...facts, minutes, chargeGrams, parts: items };
}

function partLabel(part: Part) {
  const variant = part.ref.match(/-UNI-(\d+)$/)?.[1];
  return variant ? `${part.label.trim()} · variante ${variant}` : part.label;
}

function normalize(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function PartPicker({
  catalog,
  selected,
  name,
  onSelect,
}: {
  catalog: Map<string, string>;
  selected: string;
  name: string;
  onSelect: (ref: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const label = catalog.get(selected);
  const terms = normalize(query).trim().split(/\s+/);
  const open = editing || !label;
  const matches = open
    ? [...catalog].filter(([, text]) => terms.every((term) => normalize(text).includes(term)))
    : [];
  return (
    <>
      {label && (
        <div className={styles.selected}>
          <span>{label}</span>
          <button
            type="button"
            className={styles.link}
            aria-expanded={open}
            onClick={() => {
              setQuery('');
              setEditing(!editing);
            }}
          >
            {editing ? 'Annuler' : 'Changer'}
          </button>
        </div>
      )}
      {open && (
        <>
          <label className={styles.field}>
            Rechercher une pièce
            <input
              type="search"
              name={name}
              value={query}
              placeholder="Nom, marque ou variante"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
            />
          </label>
          <select
            aria-label="Pièce du catalogue"
            required
            value=""
            onInvalid={(event) =>
              event.currentTarget.setCustomValidity(
                label
                  ? 'Choisissez une pièce ou annulez le changement.'
                  : 'Choisissez une pièce ou retirez cette ligne.',
              )
            }
            onChange={(event) => {
              if (event.target.value !== selected) onSelect(event.target.value);
              setEditing(false);
              setQuery('');
            }}
          >
            <option value="" disabled>
              {matches.length ? `Choisir une pièce (${matches.length})` : 'Aucune pièce trouvée'}
            </option>
            {matches.map(([ref, text]) => (
              <option key={ref} value={ref}>
                {text}
              </option>
            ))}
          </select>
        </>
      )}
    </>
  );
}

export function FactsEditor({
  draft,
  onChange,
  knownChargeGrams,
  parts,
  onConfirm,
  pending,
  error,
}: Props) {
  const [issue, setIssue] = useState<Issue | null>(null);
  const errorId = useId();
  const catalog = useMemo(
    () =>
      new Map(
        parts
          .map((part) => [part.ref, partLabel(part)] as const)
          .sort(([, a], [, b]) => a.localeCompare(b, 'fr')),
      ),
    [parts],
  );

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
          « 
          {excerpt.replace(
            /\b[A-Z]{2,}-[A-Z]{2,}-\d+\b/g,
            (ref) => `[${catalog.get(ref) ?? 'pièce à identifier'}]`,
          )}
           »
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
    <form className={styles.form} onSubmit={submit} aria-busy={pending}>
      <fieldset className={styles.fields} disabled={pending}>
        <div className={styles.field}>
          <label className={styles.field}>
            Objet du bon
            <select
              value={draft.intent}
              onChange={(event) => change('intent', event.target.value as Facts['intent'])}
            >
              {Object.entries(intents).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {evidence('intent')}
        </div>
        <div className={styles.row}>
          <div className={styles.field}>
            <label className={styles.field}>
              Durée (min)
              <input
                {...inputProps('minutes')}
                inputMode="numeric"
                value={draft.minutes}
                onChange={(event) => change('minutes', event.target.value)}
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
                onChange={(event) => change('kilograms', event.target.value)}
              />
            </label>
            {draft.kilograms === '' &&
              knownChargeGrams !== undefined &&
              (knownChargeGrams === null ? (
                <p className={styles.hint}>À relever sur la plaque</p>
              ) : (
                <p className={styles.source}>
                  Fiche machine : {(knownChargeGrams / 1000).toLocaleString('fr-FR')} kg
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
          {draft.parts.map((item, i) => (
            <div key={`${i}-${item.ref}`} className={styles.field}>
              <PartPicker
                catalog={catalog}
                selected={item.ref}
                name={`part-${i}`}
                onSelect={(ref) => editPart(i, { ref })}
              />
              {feedback(`part-${i}`)}
              <div className={styles.row}>
                <label className={styles.field}>
                  Quantité
                  <input
                    {...inputProps(`quantity-${i}`)}
                    inputMode="decimal"
                    value={item.quantity}
                    onChange={(event) => editPart(i, { quantity: event.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  État
                  <select
                    value={item.state}
                    onChange={(event) =>
                      editPart(i, { state: event.target.value as Item['state'] })
                    }
                  >
                    <option value="unknown">Non précisé</option>
                    <option value="needed">À prévoir</option>
                    <option value="installed">Posée</option>
                  </select>
                </label>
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
                  Retirer
                </button>
              </div>
              {feedback(`quantity-${i}`)}
            </div>
          ))}
          {evidence('parts')}
          {parts.length === 0 ? (
            <p className={styles.hint}>Catalogue de pièces indisponible</p>
          ) : draft.parts.length < maxItems ? (
            <button
              type="button"
              className={styles.add}
              onClick={() =>
                change('parts', [...draft.parts, { ref: '', quantity: '', state: 'unknown' }])
              }
            >
              Ajouter une pièce
            </button>
          ) : (
            <p className={styles.hint}>Limite de 20 pièces atteinte.</p>
          )}
        </div>
      </fieldset>
      {!pending && !issue && error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? 'Confirmation en cours…' : error ? 'Réessayer' : 'Confirmer mon bon'}
      </button>
    </form>
  );
}
