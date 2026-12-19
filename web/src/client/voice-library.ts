import clips from '../../generated/voice-fr.json';

const library: Record<string, string> = clips;
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

// Keep written references legible on the work order; say dates, units and times aloud.
export function spokenText(text: string) {
  return text
    .replace(/\. Modèle : [^.]+\.$/u, '. Je te laisse la référence à l’écran.')
    .replaceAll(' / ', ' ou ')
    .replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, (match, day, month, year) => {
      const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
      if (Number.isNaN(date.valueOf())) return match;
      return dateFormat.format(date).replace(/^1 /, 'premier ');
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
        [Number(kg) ? weight : '', grams ? `${grams} grammes` : ''].filter(Boolean).join(' et ') ||
        weight
      );
    })
    .replace(/\s+/gu, ' ')
    .trim();
}

export function voiceClip(text: string): string | null {
  const phrase = spokenText(text);
  if (!Object.hasOwn(library, phrase)) return null;
  return `/audio/guide/${library[phrase]}.mp3`;
}
