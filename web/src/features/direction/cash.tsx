import { useState } from 'react';
import { euros, shortDate } from '@/rules/common';
import { CashAgingChart } from './charts';
import { workingCapital } from './economics';
import { Adjustment, Proof, number, period, wholeEuros, type Measures } from './evidence';
import styles from './direction.module.css';

export function Cash({
  metrics,
  days: controlledDays,
  onDaysChange,
}: {
  metrics: Measures;
  days?: number;
  onDaysChange?: (days: number) => void;
}) {
  const [localDays, setLocalDays] = useState(10);
  const days = controlledDays ?? localDays;
  const setDays = onDaysChange ?? setLocalDays;
  const stock = metrics.get('cash_open');
  const daily = metrics.get('cash_daily');
  const overdue = metrics.get('cash_overdue');
  const old = metrics.get('cash_90');
  const scenario = stock && daily && workingCapital(stock, daily, days);
  if (!stock || !daily || !scenario)
    return <p>No simulation without outstanding balance and daily receipts on the same date.</p>;
  const maxDays = Math.min(30, scenario.max);
  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>Simulation · Paris and Lyon · {shortDate(stock.to)}</span>
          <strong className={styles.value} aria-live="polite">
            {wholeEuros(scenario.release)} incl. VAT
          </strong>
          <h2>potential cash released</h2>
          <p className={styles.small}>
            One-off reduction in working capital requirement. Neither extra margin nor a recorded
            cash receipt.
          </p>
        </div>
        <figure className={styles.balance}>
          <div>
            <span>Reconstructed balance</span>
            <strong>{euros(stock.value)} incl. VAT</strong>
          </div>
          <div className={styles.track}>
            <span style={{ width: '100%' }} />
          </div>
          <div>
            <span>Simulated balance</span>
            <strong>{euros(scenario.remaining)} incl. VAT</strong>
          </div>
          <div className={styles.track}>
            <span
              style={{
                width: `${stock.value > 0 ? (100 * scenario.remaining) / stock.value : 0}%`,
              }}
            />
          </div>
          <figcaption className={styles.small}>
            At a steady pace, from {number(scenario.duration)} to{' '}
            {number(scenario.duration - scenario.days)} days of receipts.
          </figcaption>
        </figure>
        {scenario.max > 0 ? (
          <Adjustment
            label="Collection delay reduced by"
            unit={scenario.days === 1 ? 'day' : 'days'}
            value={scenario.days}
            max={maxDays}
            onChange={setDays}
          />
        ) : (
          <p>Less than one day of outstanding balance: whole-day simulation unavailable.</p>
        )}
        <CashAgingChart
          openCents={stock.value}
          overdueCents={overdue?.to === stock.to ? overdue.value : undefined}
          over90Cents={old?.to === stock.to ? old.value : undefined}
          dailyCents={daily.value}
          days={scenario.days}
          maxDays={maxDays}
        />
      </div>
      <aside className={styles.panel}>
        <h2>At close on {shortDate(stock.to)}</h2>
        <dl className={styles.ledger}>
          <div>
            <dt>Total outstanding</dt>
            <dd>{euros(stock.value)} incl. VAT</dd>
          </div>
          {overdue?.to === stock.to && (
            <div>
              <dt>Of which overdue</dt>
              <dd>{euros(overdue.value)} incl. VAT</dd>
            </div>
          )}
          {old?.to === stock.to && (
            <div>
              <dt>Of which over 90 days overdue</dt>
              <dd>{euros(old.value)} incl. VAT</dd>
            </div>
          )}
        </dl>
        <p className={styles.small}>
          Reconciliation note: €3.19M reconstructed from open invoices vs €3.47M on the balance
          sheet (simplified consolidated accounts, closing cut-off and unreconciled items).
        </p>
        <p>
          {period(daily)}: <strong>{euros(daily.value)} incl. VAT</strong> collected per day on
          average.
        </p>
        <p>
          Outstanding balance divided by daily receipts:{' '}
          <strong>{number(scenario.duration)} days</strong>. This flow ratio is not the accounting
          customer payment period.
        </p>
        <p className={styles.small}>
          Simulation: {scenario.days} d × {euros(daily.value)} incl. VAT/day ={' '}
          {euros(scenario.release)} incl. VAT. Excludes invoices issued after close.
        </p>
        <Proof metrics={[stock, overdue, old, daily]} />
      </aside>
    </section>
  );
}
