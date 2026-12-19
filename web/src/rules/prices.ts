import type { Facts } from '../contracts/events';
import type { Branch, Catalog, Job } from '../contracts/snapshot';
import { daysBetween, euros, getPart, RATES, shortDate } from './common';
import type { Coverage } from './coverage';

export type PriceInput = {
  branch: Branch;
  date: string;
  type: Job['type'] | 'controle_etancheite' | 'visite_devis' | 'installation';
  status: 'terminee' | 'client_absent' | 'annulee';
  coverage: Coverage;
  minutes: number | null;
  parts: Facts['parts'];
  onCall?: boolean;
  reportDate?: string | null;
  asOf?: string;
};

export function priceParts(
  parts: Facts['parts'],
  catalog: Catalog,
): { amountCents: number | null; reasons: string[] } {
  const reasons: string[] = [];
  const needed = new Set(parts.filter((p) => p.state === 'needed').map((p) => p.ref));
  const installed = new Set<string>();
  if (needed.size) reasons.push('Pièces à commander non facturées.');
  let amountCents = 0;
  for (const { ref, state, quantity } of parts) {
    if (state === 'needed') continue;
    if (state !== 'installed')
      return { amountCents: null, reasons: ['Confirmer si la pièce a été posée.'] };
    if (needed.has(ref) || installed.has(ref))
      return {
        amountCents: null,
        reasons: ['Même pièce déclarée plusieurs fois : vérifier la pose et la quantité.'],
      };
    installed.add(ref);
    const part = getPart(catalog, ref);
    if (!part || part.sellCents <= 0)
      return {
        amountCents: null,
        reasons: ['Vérifier la référence et le prix de vente de la pièce.'],
      };
    // Fluids are sold by weight. Use grams before rounding each line to cents.
    const scale = part.family === 'FLUID' ? 1000 : 1;
    const units = Math.round(quantity * scale);
    if (units <= 0 || units / scale !== quantity)
      return {
        amountCents: null,
        reasons: [
          scale === 1
            ? 'Indiquer un nombre entier de pièces.'
            : 'Vérifier la masse de fluide au gramme près.',
        ],
      };
    const line = Math.round((units * part.sellCents) / scale);
    amountCents += line;
    reasons.push(
      `${part.label} : ${quantity.toLocaleString('fr-FR')} × ${euros(part.sellCents)} = ${euros(line)} HT.`,
    );
  }
  return { amountCents, reasons };
}

export function billingWindow(date: string, reportDate: string | null | undefined, asOf: string) {
  if (date > asOf) return 'future';
  if (!reportDate || reportDate > asOf) return 'unavailable';
  if (reportDate < date) return 'invalid';
  return daysBetween(date, asOf) >= 42 ? 'closed' : 'open';
}

export function priceVisit(
  input: PriceInput,
  catalog: Catalog,
): {
  amountCents: number | null;
  reasons: string[];
  blocked: boolean;
} {
  const { branch, date, type, status, coverage, minutes, parts, onCall, reportDate, asOf } = input;
  const reasons: string[] = [];
  function result(amountCents: number | null, reason?: string) {
    if (reason) reasons.push(reason);
    return { amountCents, reasons, blocked: amountCents === null };
  }

  if (status === 'annulee') return result(0, 'Intervention annulée : rien à facturer.');
  if (type === 'visite_devis' && status === 'terminee')
    return result(0, 'Visite avant devis offerte.');
  reasons.push(coverage.reason);
  if (coverage.blocked) return result(null);

  // Without a cutoff this is a visit-day valuation, not evidence of a receivable.
  if (asOf !== undefined) {
    const window = billingWindow(date, reportDate, asOf);
    if (window === 'future') return result(null, 'L’intervention est à venir.');
    if (window === 'unavailable')
      return result(null, `Rapport indisponible au ${shortDate(asOf)}.`);
    if (window === 'invalid')
      return result(null, 'Le rapport précède l’intervention. Vérifier les dates.');
    if (window === 'closed')
      return result(
        null,
        `J+${daysBetween(date, asOf)} : délai de six semaines atteint. Confirmer la clôture avec la comptabilité.`,
      );
    const monthEnd = new Date(date);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    const deadline = monthEnd.toISOString().slice(0, 10);
    if (asOf >= deadline)
      reasons.push(`Échéance de fin de mois : ${shortDate(deadline)}. Vérifier la facturation.`);
  }

  const { tier } = coverage;
  const rates = RATES[branch];
  const isReturn = type === 'revisite';
  if (status === 'client_absent') {
    if (parts.some((part) => part.state !== 'needed'))
      return result(null, 'Client absent : vérifier la pose déclarée.');
    if (tier) return result(0, 'Client absent sous contrat : rien à facturer.');
    if (isReturn || type === 'visite_devis')
      return result(
        null,
        'Client absent lors d’une visite sans frais de déplacement : vérifier le bon.',
      );
    return result(rates.travel, `Client absent : déplacement seul, ${euros(rates.travel)} HT.`);
  }
  if (type === 'installation') return result(null, 'Installation : vérifier le devis signé.');
  if (type === 'controle_etancheite') {
    return tier
      ? result(0, 'Contrôle d’étanchéité inclus.')
      : result(rates.leakTest, `Forfait étanchéité : ${euros(rates.leakTest)} HT.`);
  }
  if (type === 'preventive') {
    return tier
      ? result(0, 'Visite préventive incluse. Vérifier le quota annuel.')
      : result(null, 'Visite préventive hors contrat : vérifier le devis.');
  }

  let total = 0;
  if (isReturn) reasons.push('Retour : déplacement non refacturé.');
  else if (tier) reasons.push('Déplacement inclus.');
  else {
    total += rates.travel;
    reasons.push(`Déplacement : ${euros(rates.travel)} HT.`);
  }
  if (!tier || (tier === 'Essentiel' && !isReturn)) {
    if (minutes === null || minutes <= 0 || !Number.isInteger(minutes))
      return result(null, 'Préciser la durée sur place.');
    const billedMinutes = Math.max(60, Math.ceil(minutes / 30) * 30);
    const saturday = new Date(date).getUTCDay() === 6;
    const surcharge = saturday || onCall ? ` + 50 % (${saturday ? 'samedi' : 'astreinte'})` : '';
    const labor = (billedMinutes / 60) * rates.hour * (saturday || onCall ? 1.5 : 1);
    total += labor;
    reasons.push(
      `Main-d’œuvre : ${minutes} min sur place, ${billedMinutes} min à ${euros(rates.hour)}/h${surcharge}, soit ${euros(labor)} HT.`,
    );
  } else {
    reasons.push('Main-d’œuvre incluse.');
  }

  const priced = priceParts(parts, catalog);
  if (priced.amountCents !== null && tier === 'Premium') return result(0, 'Pièces incluses.');
  reasons.push(...priced.reasons);
  return result(priced.amountCents === null ? null : total + priced.amountCents);
}
