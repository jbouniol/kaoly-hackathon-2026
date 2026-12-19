'use client';

import type { Source } from '@/contracts/snapshot';
import { Files, X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { Button } from './primitives/button';
import styles from './source-drawer.module.css';

const SOURCE_LABELS: Record<string, string> = {
  'commerce/devis.csv': 'Quotes',
  'contrats/contrats_maintenance.csv': 'Maintenance contracts',
  'crm/clients_idf_sellsy.csv': 'Paris customer register',
  'crm/clients_lyon_ebp.csv': 'Lyon customer register',
  'finance/factures_idf_sage.csv': 'Paris billing',
  'finance/factures_lyon_ebp.csv': 'Lyon billing',
  'interventions/interventions_idf.csv': 'Paris visit history',
  'interventions/interventions_lyon.csv': 'Lyon visit history',
  'interventions/interventions_planifiees.csv': 'Weekly schedule',
  'interventions/pieces_utilisees.csv': 'Parts installed',
  'messagerie/courriels.jsonl': 'Email log',
  'messagerie/teams.jsonl': 'Team messages',
  'parc/parc_equipements.csv': 'Equipment register',
  'rh/planning_techniciens.csv': 'Technician roster',
  'rh/salaries.csv': 'Staff directory',
  'stock/catalogue_pieces.csv': 'Parts catalog',
  'stock/garanties_constructeur.csv': 'Warranty claims',
  'stock/stock_magasins.csv': 'Warehouse stock',
  'stock/stock_vehicules.csv': 'Van stock',
  'telephonie/appels_aircall.csv': 'Call log',
  'documents/grille_tarifaire_2026.md': '2026 rate card',
  'documents/conditions_contrats_2026.md': '2026 contract terms',
  'documents/garanties_fabricants.md': 'Manufacturer warranties',
  'documents/memo_fluides_frigorigenes_2026.md': 'Refrigerant compliance memo',
  'documents/comptes_simplifies_2024-2026.md': 'Simplified accounts',
  'documents/procedure_sauvegarde_2026-10.md': 'Safeguard order',
  'documents/kit_vehicule_2019.md': '2019 van kit standard',
  facts: 'Confirmed field note',
};

export function labeledSources(sources: Source[]): Source[] {
  return sources.map((source) => ({
    ...source,
    table: Object.hasOwn(SOURCE_LABELS, source.table) ? SOURCE_LABELS[source.table] : source.table,
  }));
}

export function SourceDrawer(props: { sources: Source[]; label?: string }): React.JSX.Element {
  const { sources, label = 'View sources' } = props;
  const unique = [
    ...new Map(
      labeledSources(sources).map((source) => [
        JSON.stringify([source.table, source.row, source.id, source.field]),
        source,
      ]),
    ).values(),
  ];

  if (!unique.length) return <p className="text-sm text-muted">Reference unavailable.</p>;

  return (
    <Primitive.Root>
      <Primitive.Trigger asChild>
        <Button type="button" variant="plain" className="px-0 underline underline-offset-4">
          <Files size={17} aria-hidden />
          {label}
        </Button>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Overlay className={styles.overlay}>
          <Primitive.Content className={styles.sheet}>
            <div className={styles.top}>
              <Primitive.Title>Record sources</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Close">
                  <X size={20} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className={styles.description}>
              {unique.length} {unique.length === 1 ? 'reference' : 'references'} from the original
              Brévane files.
            </Primitive.Description>
            <div className={styles.body}>
              <ol className={styles.list}>
                {unique.map((source) => (
                  <li
                    key={`${source.table}:${source.row ?? ''}:${source.id}:${source.field ?? ''}`}
                    className={styles.item}
                  >
                    <p className={styles.table}>{source.table}</p>
                    <p className={styles.detail}>
                      {source.row ? `Row ${source.row} · ` : ''}
                      {source.id}
                      {source.field ? ` · ${source.field}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
