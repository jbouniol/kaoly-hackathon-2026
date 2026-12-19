import { useState } from 'react';
import { euros, shortDate } from '@/rules/common';
import { Adjustment, Proof, number, period, wholeEuros, type Measures } from './evidence';
import { workingCapital } from './economics';
import styles from './direction.module.css';

export function Cash({ metrics }: { metrics: Measures }) {
  const [days, setDays] = useState(10);
  const stock = metrics.get('cash_open');
  const daily = metrics.get('cash_daily');
  const overdue = metrics.get('cash_overdue');
  const old = metrics.get('cash_90');
  const scenario = stock && daily && workingCapital(stock, daily, days);
  if (!stock || !daily || !scenario)
    return <p>Pas de simulation sans encours et encaissements journaliers à la même date.</p>;
  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>Simulation · Paris et Lyon · {shortDate(stock.to)}</span>
          <strong className={styles.value} aria-live="polite">
            {wholeEuros(scenario.release)} TTC
          </strong>
          <h2>de trésorerie potentiellement libérée</h2>
          <p className={styles.small}>
            Baisse ponctuelle du besoin en fonds de roulement. Ni marge supplémentaire, ni
            encaissement constaté.
          </p>
        </div>
        <figure className={styles.balance}>
          <div>
            <span>Encours reconstitué</span>
            <strong>{euros(stock.value)} TTC</strong>
          </div>
          <div className={styles.track}>
            <span style={{ width: '100%' }} />
          </div>
          <div>
            <span>Encours simulé</span>
            <strong>{euros(scenario.remaining)} TTC</strong>
          </div>
          <div className={styles.track}>
            <span
              style={{
                width: `${stock.value > 0 ? (100 * scenario.remaining) / stock.value : 0}%`,
              }}
            />
          </div>
          <figcaption className={styles.small}>
            À rythme constant, de {number(scenario.duration)} à{' '}
            {number(scenario.duration - scenario.days)} jours d’encaissements.
          </figcaption>
        </figure>
        {scenario.max > 0 ? (
          <Adjustment
            label="Délai de recouvrement réduit de"
            unit={scenario.days === 1 ? 'jour' : 'jours'}
            value={scenario.days}
            max={Math.min(30, scenario.max)}
            onChange={setDays}
          />
        ) : (
          <p>Moins d’une journée d’encours : simulation en jours entiers indisponible.</p>
        )}
      </div>
      <aside className={styles.panel}>
        <h2>À la clôture du {shortDate(stock.to)}</h2>
        <dl className={styles.ledger}>
          <div>
            <dt>Encours total</dt>
            <dd>{euros(stock.value)} TTC</dd>
          </div>
          {overdue?.to === stock.to && (
            <div>
              <dt>Dont échu</dt>
              <dd>{euros(overdue.value)} TTC</dd>
            </div>
          )}
          {old?.to === stock.to && (
            <div>
              <dt>Dont échu depuis plus de 90 jours</dt>
              <dd>{euros(old.value)} TTC</dd>
            </div>
          )}
        </dl>
        <p>
          {period(daily)} : <strong>{euros(daily.value)} TTC</strong> encaissés par jour en moyenne.
        </p>
        <p>
          Encours divisé par les encaissements journaliers :{' '}
          <strong>{number(scenario.duration)} jours</strong>. Ce ratio de flux n’est pas le délai
          comptable de paiement des clients.
        </p>
        <p className={styles.small}>
          Simulation : {scenario.days} j × {euros(daily.value)} TTC/j = {euros(scenario.release)}{' '}
          TTC. Hors factures émises après la clôture.
        </p>
        <Proof metrics={[stock, overdue, old, daily]} />
      </aside>
    </section>
  );
}
