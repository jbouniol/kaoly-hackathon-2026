import { EvidenceLabel } from '@/ui/evidence-label';
import type { Metric, Source } from '@/contracts/snapshot';
import { euros, shortDate } from '@/rules/common';
import { SourceDrawer } from '@/ui/source-drawer';
import styles from './direction.module.css';

const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
export const number = numbers.format;
export const wholeEuros = (cents: number) => euros(Math.round(cents / 100) * 100);
export type Measures = Map<string, Metric>;

const sourceLabels: Record<string, string> = {
  'finance/factures_idf_sage.csv': 'Facturation de Paris',
  'finance/factures_lyon_ebp.csv': 'Facturation de Lyon',
  'crm/clients_idf_sellsy.csv': 'Fichier clients de Paris',
  'crm/clients_lyon_ebp.csv': 'Fichier clients de Lyon',
  'telephonie/appels_aircall.csv': 'Journal des appels',
};
export function labeledSources(sources: Source[]) {
  return sources.map((source) => ({
    ...source,
    table: sourceLabels[source.table] ?? source.table,
  }));
}

export function period({ from, to }: Metric) {
  return from === to ? `Au ${shortDate(to)}` : `Du ${shortDate(from)} au ${shortDate(to)}`;
}

export function Proof({
  title = 'Sources et méthode',
  metrics,
}: {
  title?: string;
  metrics: (Metric | undefined)[];
}) {
  const available = metrics.filter((m): m is Metric => !!m);
  if (!available.length) return null;
  return (
    <details className={styles.proof}>
      <summary>{title}</summary>
      {available.map((m) => (
        <div key={m.key}>
          <strong>
            <EvidenceLabel kind={m.evidenceKind} /> · {period(m)} ·{' '}
            {m.unit.startsWith('centimes')
              ? `${euros(m.value)} ${m.unit.slice(9)}`
              : `${number(m.value)} ${m.unit}`}
          </strong>
          <p>{m.formula}</p>
          {m.numerator !== null && m.denominator !== null && (
            <p>
              {m.key === 'cash_daily' ? `${euros(m.numerator)} TTC` : number(m.numerator)} /{' '}
              {number(m.denominator)}
              {m.key === 'cash_daily' ? ' jours' : ''}
            </p>
          )}
        </div>
      ))}
      <SourceDrawer
        label="Exemples de lignes sources"
        sources={labeledSources(available.flatMap((m) => m.sources))}
      />
    </details>
  );
}

export function Adjustment({
  label,
  value,
  onChange,
  unit = '%',
  max = 100,
  step = 1,
  amount = false,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  unit?: string;
  max?: number;
  step?: number;
  amount?: boolean;
}) {
  const formatted = amount ? euros(value) : `${number(value)} ${unit}`;
  return (
    <label className={styles.adjustment}>
      <span>
        {label}
        <strong>{formatted}</strong>
      </span>
      <input
        type="range"
        aria-label={label}
        min={0}
        max={max}
        step={step}
        value={value}
        aria-valuetext={formatted}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}
