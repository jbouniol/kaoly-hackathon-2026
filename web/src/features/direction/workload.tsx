import { useState } from 'react';
import type { Job } from '@/contracts/snapshot';
import { Weather } from './weather';
import { euros } from '@/rules/common';
import { Adjustment, Proof, number, period, type Measures } from './evidence';
import styles from './direction.module.css';

export function Workload({ metrics, jobs }: { metrics: Measures; jobs: Job[] }) {
  const [deflection, setDeflection] = useState(0);
  const calls = metrics.get('calls_total');
  const missed = metrics.get('calls_missed');
  const monday = metrics.get('monday_total');
  const lost = metrics.get('monday_missed');
  const bands = [1, 11, 21, 31].flatMap((lo) => {
    const metric = metrics.get(`aircall_${lo}_${lo + 9}`);
    return metric && metric.numerator !== null && metric.denominator
      ? [{ metric, lo, count: metric.denominator, missed: metric.numerator }]
      : [];
  });
  const kit = metrics.get('kit_coverage');
  const distinctReturns = metrics.get('returns_unique_idf');
  const distinctRepairs = metrics.get('repairs_unique_idf');
  if (!calls || !missed || !calls.value) return <p>Call log unavailable: no rate calculated.</p>;
  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>All queues · {period(calls)}</span>
          <strong className={styles.value}>{number((100 * missed.value) / calls.value)}%</strong>
          <h2>missed calls</h2>
          <p>
            {number(missed.value)} unanswered calls out of {number(calls.value)}.
          </p>
          {monday && lost && monday.value > 0 && (
            <p>
              Mondays from 08:00 to 10:00:{' '}
              <strong>{number((100 * lost.value) / monday.value)}%</strong> ({number(lost.value)} of{' '}
              {number(monday.value)}).
            </p>
          )}
        </div>
        {bands.length > 0 && (
          <figure className={styles.bands}>
            <h3>Missed calls by hourly load</h3>
            <p className={styles.small}>
              Customer service Île-de-France only · {period(bands[0].metric)}
            </p>
            {bands.map(({ metric, lo, count, missed }) => (
              <div key={metric.key}>
                <span>
                  {lo} to {lo + 9} calls/h
                </span>
                <span className={styles.track} aria-hidden>
                  <span style={{ width: `${metric.value}%` }} />
                </span>
                <span>
                  <strong>{number(metric.value)}%</strong> · {number(missed)} / {number(count)}
                </span>
              </div>
            ))}
            <figcaption className={styles.small}>
              Scale from 0 to 100%. Each call counts once. Small sample sizes limit comparison. Team
              occupancy rate is not measured.
            </figcaption>
          </figure>
        )}
        <Proof
          title="Call sources"
          metrics={[calls, missed, monday, lost, ...bands.map((b) => b.metric)]}
        />
        <div className={styles.stack}>
          <h3>Simulation · share arrival window in advance</h3>
          <p>
            The customer service manager estimates that half of all calls ask about the technician’s
            arrival time. This reason is not measured in the log.
          </p>
          <Adjustment
            label="Share of those calls avoided"
            value={deflection}
            onChange={setDeflection}
          />
          <p role="status">
            Around {number(Math.round((calls.value * 0.5 * deflection) / 100))} fewer calls over the
            period if this estimate holds. No recovered calls or wage savings are assumed.
          </p>
          <p className={styles.small}>
            Interview with the customer service manager, “What takes time”.
          </p>
        </div>
      </div>
      <aside className={styles.panel}>
        <h2>What weighs on field teams</h2>
        <Weather jobs={jobs} />
        <div>
          <h3>Return visits relative to repairs</h3>
          <dl className={styles.ledger}>
            {(['idf', 'lyon'] as const).map((region) => {
              const returns = metrics.get(`returns_${region}`);
              const repairs = metrics.get(`repairs_${region}`);
              return (
                returns &&
                repairs &&
                repairs.value > 0 && (
                  <div key={region}>
                    <dt>{region === 'idf' ? 'Paris' : 'Lyon'}</dt>
                    <dd>
                      {number(returns.value)} / {number(repairs.value)} ·{' '}
                      {number((100 * returns.value) / repairs.value)}%
                    </dd>
                  </div>
                )
              );
            })}
          </dl>
          <p className={styles.small}>
            All rows, including unfinished visits. This ratio does not show the share of distinct
            breakdowns requiring a return visit.
          </p>
        </div>
        {distinctReturns && distinctRepairs && (
          <p className={styles.small}>
            After deduplicating IDs in Paris: {number(distinctReturns.value)} returns and{' '}
            {number(distinctRepairs.value)} repairs. Multiple work orders may relate to the same
            incident.
          </p>
        )}
        {kit && (
          <p>
            The target kit covers <strong>{number(kit.value)}%</strong> of installed part lines.
            Actual availability must be checked before any new dispatch.
          </p>
        )}
        <Proof
          metrics={[
            'returns_idf',
            'returns_unique_idf',
            'repairs_unique_idf',
            'repairs_idf',
            'returns_lyon',
            'repairs_lyon',
            'kit_coverage',
          ].map((key) => metrics.get(key))}
        />
        <Exclusions metrics={metrics} />
      </aside>
    </section>
  );
}

function Exclusions({ metrics }: { metrics: Measures }) {
  const invoices = metrics.get('orphan_total');
  const matched = metrics.get('orphan_matched');
  const known = metrics.get('r404a_known');
  const unknown = metrics.get('r404a_unknown');
  const claims = metrics.get('warranty_claims');
  const credits = metrics.get('warranty_credits');
  const open = metrics.get('billing_open');
  const closed = metrics.get('billing_closed');
  if (!invoices && !known && !claims && !open) return null;
  return (
    <>
      <h3>Cases to check, excluded from margin</h3>
      {invoices && matched && (
        <p>
          <strong>Lyon billing.</strong> Out of {number(invoices.value)} invoices with no work order
          reference, {number(matched.value)} have a proposed match and{' '}
          {number(invoices.value - matched.value)} have none. A likely match proves neither the
          amount due nor payment.
        </p>
      )}
      {open && closed && (
        <p>
          <strong>Unmatched work orders.</strong> Within six weeks: cap of {euros(open.value)} excl.
          VAT to check
          {open.numerator !== null && ` across ${number(open.numerator)} work orders`}. From D+42:{' '}
          {euros(closed.value)} excl. VAT theoretical excluded as time-barred. None of these amounts
          is an established receivable.
        </p>
      )}
      {claims && credits && (
        <p>
          <strong>Warranties.</strong> {number(claims.value)} claims filed; {euros(credits.value)}{' '}
          excl. VAT in accepted credit notes. A credit note is not a cash receipt.
        </p>
      )}
      {known && unknown && (
        <p>
          <strong>R404A refrigerant.</strong> {number(known.value)} known charges out of{' '}
          {number(known.value + unknown.value)} units. The remaining {number(unknown.value)} must be
          read from the nameplate before drawing conclusions.
        </p>
      )}
      <Proof
        title="Case sources"
        metrics={[invoices, matched, open, closed, claims, credits, known, unknown]}
      />
    </>
  );
}
