import { Amount } from '@/ui/amount';
import type { Workbench } from '@/contracts/workbench';
import { euros } from '@/rules/common';
import { fixedFee, offer } from './economics';
import styles from './direction.module.css';

export function Offer({ work }: { work: Workbench }) {
  const hasQueue = (queue: string) =>
    work.candidates.some((candidate) => candidate.queue === queue);
  const hasMetric = (key: string) => work.metrics.some((metric) => metric.key === key);
  const roadmap = [
    [
      'Terrain',
      'Démarrage',
      work.ready ? 'Actif' : 'Indisponible',
      'Saisir et relire le bon. Vérifier un retour avant de repartir.',
    ],
    [
      'Pilotage',
      'Démarrage',
      work.ready ? 'Actif' : 'Indisponible',
      'Suivre les décisions avec leur motif. Le journal ne vaut pas signature légale.',
    ],
    [
      'Recouvrement',
      'J+15 visé',
      hasQueue('collections') ? 'En revue' : 'Différé',
      'Faire viser les litiges par le DAF. Aucun envoi au client.',
    ],
    [
      'Contrats',
      'J+15 visé',
      hasQueue('contracts') ? 'En revue' : 'Différé',
      'Valider les identités et vérifier les échéances. Pas de renouvellement automatique.',
    ],
    [
      'Pièces',
      'J+15 visé',
      hasQueue('parts') ? 'En revue' : 'Différé',
      'Revoir les ruptures et les garanties avant de compléter les kits. Pas de commande.',
    ],
    [
      'Service client',
      'S1 2027',
      hasMetric('calls_total') ? 'Observé' : 'Différé',
      'Mesurer les appels manqués. La notification du créneau reste à déployer.',
    ],
    [
      'Devis',
      'S1 2027',
      hasMetric('slow_quotes_value') ? 'Observé' : 'Différé',
      'Tester le délai de traitement et contrôler la capacité avant toute offre.',
    ],
  ];
  return (
    <section className={styles.offer}>
      <div>
        <span className={styles.label}>Proposition · première année</span>
        <p className={styles.value}>
          {euros(fixedFee)} à {euros(fixedFee + offer.cap)} HT
        </p>
        <h2>Exploitation et maintenance pour 150 salariés</h2>
        <p className={styles.small}>
          Paris et Lyon · Aucun gain ni délai de retour sur investissement garanti.
        </p>
      </div>
      <dl className={styles.ledger}>
        <div>
          <dt>Installation</dt>
          <dd>
            <Amount cents={offer.setup} basis="HT" />
          </dd>
        </div>
        <div>
          <dt>Abonnement mensuel</dt>
          <dd>
            <Amount cents={offer.monthly} basis="HT" />
          </dd>
        </div>
        <div>
          <dt>Part variable sur les encaissements éligibles</dt>
          <dd>{offer.percent} %</dd>
        </div>
        <div>
          <dt>Plafond de la part variable</dt>
          <dd>
            <Amount cents={offer.cap} basis="HT" />
          </dd>
        </div>
      </dl>
      <div className={styles.stack}>
        <h2>À la mise en service</h2>
        <p>
          50 % de l’installation au démarrage, solde à la mise en production visée à J+15. Une
          dépense importante reste soumise à Me Dorval, notamment tout investissement supérieur à 10
          000 €. Le prix d’installation seul ne dispense pas de cet accord.
        </p>
      </div>
      <div className={styles.stack}>
        <h2>Après rapprochement par le DAF</h2>
        <p>
          Seuls les encaissements nets additionnels sur factures rattrapées, renouvellements et
          garanties réalisés sont éligibles. Aucun doublon, aucune commission sur un simple paiement
          plus rapide ou sur un brouillon.
        </p>
      </div>
      <section className={styles.roadmap}>
        <h2>Calendrier proposé · sept fonctions</h2>
        <p className={styles.small}>
          État dans cet espace et échéance envisagée en agence. Aucun déploiement en production
          n’est présumé.
        </p>
        <ol>
          {roadmap.map(([name, time, state, scope]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{time}</span>
              <span>{state}</span>
              <span>{scope}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className={styles.stack}>
        <h2>Trajectoire de sauvegarde</h2>
        <p>
          À effectifs constants, sans embauche ni licenciement. Trésorerie attendue au premier
          semestre 2027 et plan à présenter avant le 30 juin 2027, avec environ 1 M€ d’amélioration
          annuelle du résultat.
        </p>
        <p className={styles.small}>Source : note de la présidente, 15 octobre 2026.</p>
      </div>
      <div className={styles.stack}>
        <h2>Point de départ</h2>
        <p>
          Chiffre d’affaires 2025 : 13,08 M€. Prévision 2026 : 14,15 M€ de chiffre d’affaires et
          −660 000 € de résultat net.
        </p>
        <p className={styles.small}>
          Source : comptes simplifiés consolidés, novembre 2026. La prévision repose sur onze mois
          réels.
        </p>
      </div>
    </section>
  );
}
