import { useId } from 'react';
import { EvidenceLabel } from '@/ui/evidence-label';
import type { Metric } from '@/contracts/snapshot';
import { euros, shortDate } from '@/rules/common';
import { SourceDrawer, labeledSources } from '@/ui/source-drawer';
import { Slider } from '@/ui/primitives/controls';
import styles from './direction.module.css';

export { labeledSources };

const numbers = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
export const number = numbers.format;
export const wholeEuros = (cents: number) => euros(Math.round(cents / 100) * 100);
export const minusWholeEuros = (cents: number) => `−${wholeEuros(Math.abs(cents))}`;
export type Measures = Map<string, Metric>;

export function period({ from, to }: Metric) {
  return from === to ? `As of ${shortDate(to)}` : `From ${shortDate(from)} to ${shortDate(to)}`;
}

export function Proof({
  title = 'Sources & method',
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
            {m.unit.startsWith('cents ')
              ? `${euros(m.value)} ${m.unit.slice(6)}`
              : `${number(m.value)} ${m.unit}`}
          </strong>
          <p>{m.formula}</p>
          {m.numerator !== null && m.denominator !== null && (
            <p>
              {m.key === 'cash_daily' ? `${euros(m.numerator)} incl. VAT` : number(m.numerator)} /{' '}
              {number(m.denominator)}
              {m.key === 'cash_daily' ? ' days' : ''}
            </p>
          )}
        </div>
      ))}
      <SourceDrawer
        label="Sample source rows"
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
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  unit?: string;
  max?: number;
  step?: number;
  amount?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const formatted = amount ? euros(value) : `${number(value)}${unit === '%' ? '' : ' '}${unit}`;
  return (
    <div className={styles.adjustment} data-disabled={disabled || undefined}>
      <div className={styles.adjustmentRow}>
        <label htmlFor={id}>{label}</label>
        <strong>{formatted}</strong>
      </div>
      <Slider
        id={id}
        ariaLabel={label}
        min={0}
        max={max}
        step={step}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}
