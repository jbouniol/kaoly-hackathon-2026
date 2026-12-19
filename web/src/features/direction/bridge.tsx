import type { Part } from '@/contracts/snapshot';
import { planKit } from '@/rules/kit';
import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { euros } from '@/rules/common';
import { Button } from '@/ui/primitives/button';
import { Adjustment, Proof, number, period, wholeEuros, type Measures } from './evidence';
import { contribution, fixedFee, initialScenario, offer, recoveryTarget } from './economics';
import styles from './direction.module.css';

export function Bridge({ metrics, parts }: { metrics: Measures; parts: Part[] }) {
  const [scenario, setScenario] = useState(initialScenario);
  const change = (key: keyof typeof initialScenario) => (value: number) =>
    setScenario((previous) => ({ ...previous, [key]: value }));
  const kit = useMemo(
    () => planKit(parts, scenario.kitBudgetCents),
    [parts, scenario.kitBudgetCents],
  );
  const expired = metrics.get('expired_value');
  const count = metrics.get('expired_count');
  const slow = metrics.get('slow_quotes_value');
  const quotes = metrics.get('slow_quotes_count');
  const pending = metrics.get('pending_quotes_value');
  const backlog = metrics.get('pending_quotes_count');
  const visits = metrics.get('expired_visits_idf');
  const visited = metrics.get('expired_revisited_idf');
  const distinct = metrics.get('expired_visits_unique_idf');
  if (!expired || !slow)
    return <p>Simulation indisponible : les deux bases annuelles sont nécessaires.</p>;
  const result = contribution(expired.value, slow.value, scenario, kit.costCents);
  const target = euros(recoveryTarget);
  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>Simulation · première année · Paris et Lyon</span>
          <strong className={styles.value} aria-live="polite">
            {wholeEuros(result.net)} HT
          </strong>
          <h2>de contribution potentielle après frais</h2>
          <p className={styles.small}>
            Deux leviers seulement. Aucun encaissement ni résultat acquis.
          </p>
        </div>
        <dl className={styles.ledger}>
          <div>
            <dt>Contrats renouvelés · marge</dt>
            <dd>{euros(result.renewals)} HT</dd>
          </div>
          <div>
            <dt>Devis gagnés en plus · marge</dt>
            <dd>{euros(result.quotes)} HT</dd>
          </div>
          <div>
            <dt>
              <strong>Avant frais</strong>
            </dt>
            <dd>{euros(result.gross)} HT</dd>
          </div>
          <div>
            <dt>Installation et 12 mensualités</dt>
            <dd>− {euros(fixedFee)} HT</dd>
          </div>
          <div>
            <dt>Part variable du service</dt>
            <dd>− {euros(result.variable)} HT</dd>
          </div>
          <div>
            <dt>Kit de pièces</dt>
            <dd>− {euros(kit.costCents)} HT</dd>
          </div>
          <div>
            <dt>
              <strong>Après frais</strong>
            </dt>
            <dd>{euros(result.net)} HT</dd>
          </div>
        </dl>
        <div className={styles.stack}>
          <h2>
            {result.gap > 0
              ? `${wholeEuros(result.gap)} restent à trouver`
              : `Objectif théorique atteint`}
          </h2>
          <p>
            Objectif de sauvegarde : environ {target} d’amélioration du résultat par an. La
            trésorerie libérée par des paiements plus rapides n’entre pas dans ce calcul.
          </p>
          <p className={styles.small}>
            Il faut encore vérifier les capacités d’intervention et écarter les doublons entre devis
            et contrats. Les retours évités ne libèrent pas de salaires.
          </p>
        </div>
        {visits && visited && (
          <p>
            En Île-de-France, {number(visits.value)} lignes de visite terminée après échéance
            {distinct && ' (' + number(distinct.value) + ' identifiants distincts)'} sur{' '}
            {number(visited.value)} contrats, d’après le client, l’équipement et la date. Une piste
            à vérifier, pas une perte démontrée.
          </p>
        )}
        {pending && backlog && (
          <p>
            {period(pending)} : {number(backlog.value)} devis en attente ou à envoyer, soit{' '}
            {euros(pending.value)} HT ponctuels. Exclus du calcul annuel.
          </p>
        )}
        <details className={styles.proof}>
          <summary>Comment cette contribution est-elle calculée ?</summary>
          <p>
            Prix annuels échus × part renouvelée en valeur × marge. Devis tardifs × points de
            conversion supplémentaires / 100 × marge. Addition des deux marges moins le service et
            les pièces retenues.
          </p>
          <p>
            La cible vient de la note de sauvegarde du 15 octobre 2026. Les hypothèses de marge et
            de conversion sont modifiables, pas mesurées.
          </p>
        </details>
        <Proof
          metrics={[count, expired, slow, quotes, visits, distinct, visited, backlog, pending]}
        />
      </div>
      <aside className={styles.panel}>
        <h2>Hypothèses à tester</h2>
        <div>
          <h3>Contrats échus non renouvelés</h3>
          <p className={styles.small}>
            {period(expired)} · {count && `${number(count.value)} contrats · `}
            {euros(expired.value)} HT/an, hors résiliations.
          </p>
          <Adjustment
            label="Part renouvelée en valeur"
            value={scenario.renewal}
            onChange={change('renewal')}
          />
          <Adjustment
            label="Marge sur les contrats"
            value={scenario.renewalMargin}
            onChange={change('renewalMargin')}
          />
        </div>
        <div>
          <h3>Devis envoyés après plus de 10 jours</h3>
          <p className={styles.small}>
            {period(slow)} · {quotes && `${number(quotes.value)} devis · `}
            {euros(slow.value)} HT. Le retard n’explique pas seul les ventes perdues.
          </p>
          <Adjustment
            label="Gain de conversion en valeur"
            value={scenario.conversion}
            unit="points"
            max={20}
            onChange={change('conversion')}
          />
          <Adjustment
            label="Marge sur les devis"
            value={scenario.quoteMargin}
            onChange={change('quoteMargin')}
          />
        </div>
        <div>
          <h3>Frais de première année</h3>
          <Adjustment
            label="Encaissements nets éligibles simulés"
            amount
            max={100_000_000}
            step={1_000_000}
            value={scenario.eligibleCents}
            onChange={change('eligibleCents')}
          />
          <p className={styles.small}>
            Base de la part variable uniquement : {offer.percent} %, plafonnée à {euros(offer.cap)}{' '}
            HT. Pas d’ajout à la marge.
          </p>
          {kit.vanCount > 0 && kit.totalUses > 0 ? (
            <>
              <Adjustment
                label="Budget du kit de pièces HT"
                amount
                max={2_000_000}
                step={50_000}
                value={scenario.kitBudgetCents}
                onChange={change('kitBudgetCents')}
              />
              <p>
                Coût retenu : <strong>{euros(kit.costCents)} HT</strong> · {kit.items.length}{' '}
                référence{kit.items.length === 1 ? '' : 's'}.
              </p>
              <p className={styles.small}>
                Couverture théorique de {number(kit.baselineUses)} à{' '}
                {number(kit.baselineUses + kit.addedUses)} lignes sur {number(kit.totalUses)} poses.
                Aucun retour évité présumé.
              </p>
              {kit.costCents > 1_000_000 && (
                <p className={styles.annotation}>
                  Visa de Me Dorval nécessaire avant cet investissement.
                </p>
              )}
              <details>
                <summary>Composition et méthode du kit</summary>
                <p>
                  Stocks des {kit.vanCount} véhicules et historique des pièces utilisées. Références
                  hors kit classées par lignes de pose par euro. Une unité par véhicule qui n’en a
                  pas, sans dépasser le budget. Coût d’achat total déduit la première année.
                </p>
                {kit.items.length === 0 ? (
                  <p>Aucun lot retenu avec ce budget.</p>
                ) : (
                  <dl className={styles.ledger}>
                    {kit.items.map((item) => (
                      <div key={item.ref}>
                        <dt>
                          {item.label} · {item.uses} poses
                        </dt>
                        <dd>
                          {item.quantity} × {euros(item.buyCents)} HT
                          <br />
                          {euros(item.costCents)} HT
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </details>
            </>
          ) : (
            <p>Catalogue indisponible : kit hors simulation.</p>
          )}
        </div>
        <Button variant="secondary" onClick={() => setScenario(initialScenario)}>
          <RotateCcw size={16} aria-hidden />
          Rétablir les hypothèses
        </Button>
      </aside>
    </section>
  );
}
