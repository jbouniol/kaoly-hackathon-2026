import type { CallLocale } from '@/contracts/call';
import clipsEn from '../../generated/voice-en.json';
import clipsFr from '../../generated/voice-fr.json';

const libraries: Record<CallLocale, Record<string, string>> = {
  en: clipsEn,
  fr: clipsFr,
};
const dateFormats: Record<CallLocale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }),
  fr: new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }),
};

// Keep written references legible on the work order; say dates, units and times aloud.
export function spokenText(text: string, locale: CallLocale = 'en') {
  if (locale === 'fr') {
    return text
      .replace(/\. Modèle : .+\.$/u, '. Je te laisse la référence à l’écran.')
      .replaceAll(' / ', ' ou ')
      .replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, (match, day, month, year) => {
        const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
        if (Number.isNaN(date.valueOf())) return match;
        return dateFormats.fr.format(date).replace(/^1 /, 'premier ');
      })
      .replace(
        /\b(\d{2}):(\d{2})\b/g,
        (_, hour, minutes) =>
          `${Number(hour)} heures${minutes === '00' ? '' : ` ${Number(minutes)}`}`,
      )
      .replace(
        /\bR(\d{3})([A-Za-z]?)\b/g,
        (_, code, letter) => `R ${code}${letter ? ' ' + letter.toUpperCase() : ''}`,
      )
      .replace(/\b(\d+),(\d{1,3}) kilos?\b/g, (_, kg, fraction) => {
        const grams = Number(fraction.padEnd(3, '0'));
        const weight = `${Number(kg)} kilo${Number(kg) > 1 ? 's' : ''}`;
        return (
          [Number(kg) ? weight : '', grams ? `${grams} grammes` : '']
            .filter(Boolean)
            .join(' et ') || weight
        );
      })
      .replace(/\s+/gu, ' ')
      .trim();
  }
  return text
    .replace(/\. Model: .+\.$/u, '. I left the reference on screen.')
    .replaceAll(' / ', ' or ')
    .replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, (match, day, month, year) => {
      const iso = `${year}-${month}-${day}`;
      const date = new Date(`${iso}T00:00:00Z`);
      if (Number.isNaN(date.valueOf()) || !date.toISOString().startsWith(iso)) return match;
      return dateFormats.en.format(date);
    })
    .replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (_, hour, minutes) => {
      const h = Number(hour);
      return `${h % 12 || 12}${minutes === '00' ? '' : ` ${minutes}`} ${h < 12 ? 'AM' : 'PM'}`;
    })
    .replace(
      /\bR(\d{3})([A-Za-z]?)\b/g,
      (_, code, letter) => `R ${code}${letter ? ' ' + letter.toUpperCase() : ''}`,
    )
    .replace(/\b(\d+)\.(\d{1,3}) kilos?\b/g, (_, whole, fraction) => {
      const kilos = Number(whole);
      const grams = Number(fraction.padEnd(3, '0'));
      const weight = `${kilos} kilo${kilos === 1 ? '' : 's'}`;
      if (!grams) return weight;
      return `${kilos ? `${weight} and ` : ''}${grams} gram${grams === 1 ? '' : 's'}`;
    })
    .replace(/\s+/gu, ' ')
    .trim();
}

export function voiceClip(text: string, locale: CallLocale = 'en'): string | null {
  const library = libraries[locale];
  const phrase = spokenText(text, locale);
  if (!Object.hasOwn(library, phrase)) return null;
  return `/audio/guide/${library[phrase]}.mp3`;
}
