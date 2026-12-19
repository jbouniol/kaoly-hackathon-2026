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
  if (!calls || !missed || !calls.value)
    return <p>Journal d’appels indisponible : aucun taux calculé.</p>;
  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>Toutes les files · {period(calls)}</span>
          <strong className={styles.value}>{number((100 * missed.value) / calls.value)} %</strong>
          <h2>d’appels manqués</h2>
          <p>
            {number(missed.value)} appels non décrochés sur {number(calls.value)}.
          </p>
          {monday && lost && monday.value > 0 && (
            <p>
              Le lundi de 8 h à 10 h :{' '}
              <strong>{number((100 * lost.value) / monday.value)} %</strong> ({number(lost.value)}{' '}
              sur {number(monday.value)}).
            </p>
          )}
        </div>
        {bands.length > 0 && (
          <figure className={styles.bands}>
            <h3>Appels manqués selon la charge horaire</h3>
            <p className={styles.small}>SAV Île-de-France uniquement · {period(bands[0].metric)}</p>
            {bands.map(({ metric, lo, count, missed }) => (
              <div key={metric.key}>
                <span>
                  {lo} à {lo + 9} appels/h
                </span>
                <span className={styles.track} aria-hidden>
                  <span style={{ width: `${metric.value}%` }} />
                </span>
                <span>
                  <strong>{number(metric.value)} %</strong> · {number(missed)} / {number(count)}
                </span>
              </div>
            ))}
            <figcaption className={styles.small}>
              Échelle de 0 à 100 %. Chaque appel compte une fois. Les petits effectifs limitent la
              comparaison. Le taux d’occupation de l’équipe n’est pas mesuré.
            </figcaption>
          </figure>
        )}
        <Proof
          title="Sources des appels"
          metrics={[calls, missed, monday, lost, ...bands.map((b) => b.metric)]}
        />
        <div className={styles.stack}>
          <h3>Simulation · renseigner le créneau en amont</h3>
          <p>
            La responsable du service client estime que la moitié des appels portent sur l’arrivée
            du technicien. Ce motif n’est pas mesuré dans le journal.
          </p>
          <Adjustment
            label="Part de ces demandes évitée"
            value={deflection}
            onChange={setDeflection}
          />
          <p role="status">
            Environ {number(Math.round((calls.value * 0.5 * deflection) / 100))} appels en moins sur
            la période si cette estimation se vérifie. Aucun appel récupéré ni salaire économisé
            n’est présumé.
          </p>
          <p className={styles.small}>
            Entretien avec la responsable du service client, « Ce qui prend du temps ».
          </p>
        </div>
      </div>
      <aside className={styles.panel}>
        <h2>Ce qui pèse sur le terrain</h2>
        <Weather jobs={jobs} />
        <div>
          <h3>Retours rapportés aux dépannages</h3>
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
                      {number((100 * returns.value) / repairs.value)} %
                    </dd>
                  </div>
                )
              );
            })}
          </dl>
          <p className={styles.small}>
            Toutes les lignes, y compris les visites non terminées. Ce ratio n’indique pas la part
            des pannes distinctes avec retour.
          </p>
        </div>
        {distinctReturns && distinctRepairs && (
          <p className={styles.small}>
            Après dédoublonnage des identifiants à Paris : {number(distinctReturns.value)} retours
            et {number(distinctRepairs.value)} dépannages. Plusieurs bons peuvent concerner le même
            incident.
          </p>
        )}
        {kit && (
          <p>
            Le kit cible couvre <strong>{number(kit.value)} %</strong> des lignes de pièces posées.
            La disponibilité réelle se vérifie avant tout nouveau départ.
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
      <h3>Dossiers à contrôler, exclus de la marge</h3>
      {invoices && matched && (
        <p>
          <strong>Facturation à Lyon.</strong> Sur {number(invoices.value)} factures sans référence
          de bon, {number(matched.value)} liens proposés et {number(invoices.value - matched.value)}{' '}
          sans proposition. Un lien probable ne prouve ni la somme due ni le règlement.
        </p>
      )}
      {open && closed && (
        <p>
          <strong>Bons sans rapprochement.</strong> Avant six semaines : plafond de{' '}
          {euros(open.value)} HT à vérifier
          {open.numerator !== null && ' sur ' + number(open.numerator) + ' bons'}. Dès J+42 :{' '}
          {euros(closed.value)} HT théoriques écartés pour forclusion. Aucun de ces montants n’est
          une créance établie.
        </p>
      )}
      {claims && credits && (
        <p>
          <strong>Garanties.</strong> {number(claims.value)} demandes déposées ;{' '}
          {euros(credits.value)} HT d’avoirs acceptés. Un avoir n’est pas un encaissement.
        </p>
      )}
      {known && unknown && (
        <p>
          <strong>Fluide R404A.</strong> {number(known.value)} charges connues sur{' '}
          {number(known.value + unknown.value)} équipements. Les {number(unknown.value)} autres sont
          à relever sur plaque avant de conclure.
        </p>
      )}
      <Proof
        title="Sources des dossiers"
        metrics={[invoices, matched, open, closed, claims, credits, known, unknown]}
      />
    </>
  );
}
