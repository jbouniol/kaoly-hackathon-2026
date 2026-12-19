'use client';

import { useEffect, useState } from 'react';
import type { BuddyMood } from './buddy';

export type QuickTip = {
  id: string;
  label: string;
  mood: BuddyMood;
  text: string;
  keywords: RegExp;
};

export const QUICK_TIPS: QuickTip[] = [
  {
    id: 'lyon',
    label: 'Why is Lyon different?',
    mood: 'think',
    text: 'Acquired in April 2023, Lyon still runs on EBP and paper work orders photographed on Fridays. Brévane Simply bridges both sites without forcing a risky ERP merger.',
    keywords: /\b(lyon|v[eé]nissieux|ebp|paper|papier|rh[oô]ne|erp|paris|merge|fusion)\b/i,
  },
  {
    id: 'ai',
    label: 'Where are conversations saved?',
    mood: 'point',
    text: 'Every call and text exchange, its recap, context compression savings, response speed, SHA-256 input digest, and estimated cost is saved in the History drawer. A human always confirms before anything is recorded.',
    keywords:
      /\b(log|ai|ia|audit|history|historique|conversation|token|compress|cost|co[uû]t|model|gemini|privacy|gdpr|rgpd)\b/i,
  },
  {
    id: 'contract',
    label: 'How does the contract fit €10k?',
    mood: 'happy',
    text: 'Setup is €9,500 excl. VAT — under Me Dorval’s €10,000 capex threshold — plus €3,900/mo Opex (less than one refused hire). The 5% variable fee is capped at €40,000 on CFO-reconciled receipts.',
    keywords:
      /\b(contract|contrat|price|prix|10k|dorval|fee|roi|payback|cost|afford|budget|margin|marge)\b/i,
  },
  {
    id: 'cutoff',
    label: 'What about the 42-day rule?',
    mood: 'surprise',
    text: 'Any Lyon paper slip not billed within 6 weeks (42 days) is written off forever. Turning Friday paper into instant structured reports closes that leak at the source.',
    keywords:
      /\b(42|6 weeks|forclusion|billing|factur|unbilled|leak|fuite|cash|tr[eé]sorerie|dso)\b/i,
  },
  {
    id: 'offline',
    label: 'What if there is no mic or Wi-Fi?',
    mood: 'happy',
    text: 'Everything degrades gracefully: guided EN/FR voice uses pre-rendered offline Kokoro clips, instant text works without a microphone, and manual entry works with zero provider keys.',
    keywords:
      /\b(offline|hors ligne|wifi|wi-fi|mic|micro|network|r[eé]seau|fallback|panne|safe)\b/i,
  },
  {
    id: 'safeguard',
    label: 'Safeguard constraints?',
    mood: 'point',
    text: 'Under court protection until 30 June 2027: zero hiring, zero layoffs, and around €1M/yr in profit improvement to prove. Every simulator slider stays strictly honest about what is observed vs simulated.',
    keywords:
      /\b(safeguard|sauvegarde|court|tribunal|2027|hiring|embauche|layoff|licenciement|1m|million)\b/i,
  },
];

export const POKE_QUIPS: { mood: BuddyMood; text: string }[] = [
  {
    mood: 'celebrate',
    text: 'Boop! Pressure nominal — row-level access controls and the audit trail are all green.',
  },
  {
    mood: 'happy',
    text: 'Fun fact: 1 in 3 Brévane repairs is a return visit — not 20% like the team thought!',
  },
  {
    mood: 'surprise',
    text: 'Hey, ticklish gauge! Did you know Lyon has 0 Kalda boards while Paris has 3?',
  },
  {
    mood: 'point',
    text: 'Pro tip: press ⌘K (or Ctrl+K) anywhere to jump straight to any of the 190 jobs.',
  },
  {
    mood: 'happy',
    text: 'Hover any step in the tour or open History to replay every call and text exchange.',
  },
  {
    mood: 'celebrate',
    text: 'Zero hiring, zero firing, setup under €10k. Ready for Me Dorval’s stamp!',
  },
];

export const STEP_HOVER_TIPS: Record<string, { mood: BuddyMood; label: string; text: string }> = {
  case: {
    mood: 'think',
    label: 'The Friday catch',
    text: 'Look at the dates: the repair happened 23 Nov, entered 24 Nov — 5 days before the 20 Nov diagnosis reached Excel on 29 Nov!',
  },
  '/': {
    mood: 'point',
    label: 'Step 1 · Field',
    text: 'Try “Ask in text” or “Call companion” — bilingual EN/FR, camera-ready, and an automatic recap when you hang up.',
  },
  '/operations': {
    mood: 'point',
    label: 'Step 2 · Operations',
    text: 'Compare the Paper vs Simply timeline, place a Hold with a reason, and check Threshold replay (unlocks at 3 decisions).',
  },
  '/direction': {
    mood: 'celebrate',
    label: 'Step 3 · Management',
    text: 'Explore the €1M waterfall bridge, Cash aging curve, Aircall load chart, or hit “Print court brief” for Me Dorval.',
  },
};

export function matchPitchTip(question: string): QuickTip | null {
  const clean = question.trim();
  if (!clean) return null;
  for (const tip of QUICK_TIPS) {
    if (tip.keywords.test(clean)) return tip;
  }
  return null;
}

/** Gentle 2-note tactile atelier chime on explicit user poke (silent if unsupported). */
export function playGentleChime(high = false): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = high ? [587.33, 880] : [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.025, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.24);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 500);
  } catch {
    /* Audio feedback is optional. */
  }
}

/** Smooth typewriter reveal with zero synchronous setState inside effects. */
export function useTypewriter(text: string, charsPerTick = 3, intervalMs = 18) {
  const [state, setState] = useState<{ source: string; count: number }>({
    source: text,
    count: text.length,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      const id = window.setTimeout(() => setState({ source: text, count: text.length }), 0);
      return () => window.clearTimeout(id);
    }
    const id = window.setInterval(() => {
      setState((prev) => {
        const current = prev.source === text ? prev.count : 0;
        if (current >= text.length) {
          window.clearInterval(id);
          return prev.source === text ? prev : { source: text, count: text.length };
        }
        return { source: text, count: Math.min(text.length, current + charsPerTick) };
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [text, charsPerTick, intervalMs]);

  const count = state.source === text ? state.count : 0;
  const done = count >= text.length;
  return {
    displayed: done ? text : text.slice(0, count),
    done,
    revealAll: () => setState({ source: text, count: text.length }),
  };
}

/** Briefly highlights and scrolls to a matching interactive element without mutating it. */
export function spotlightTarget(selectors: string[]): boolean {
  if (typeof document === 'undefined') return false;
  let target: HTMLElement | null = null;
  for (const sel of selectors) {
    const found = document.querySelector<HTMLElement>(sel);
    if (found && found.offsetParent !== null) {
      target = found;
      break;
    }
  }
  if (!target) return false;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const ring = document.createElement('div');
  const place = () => {
    if (!target) return;
    const rect = target.getBoundingClientRect();
    ring.style.left = `${rect.left - 6}px`;
    ring.style.top = `${rect.top - 6}px`;
    ring.style.width = `${rect.width + 12}px`;
    ring.style.height = `${rect.height + 12}px`;
  };
  Object.assign(ring.style, {
    position: 'fixed',
    zIndex: '55',
    borderRadius: '10px',
    border: '2.5px solid #c96f42',
    boxShadow: '0 0 0 6px rgba(201, 111, 66, 0.22)',
    pointerEvents: 'none',
    transition: 'opacity 320ms ease, transform 320ms ease',
    opacity: '0',
    transform: 'scale(1.04)',
  });
  place();
  document.body.appendChild(ring);
  const raf = window.requestAnimationFrame(() => {
    place();
    ring.style.opacity = '1';
    ring.style.transform = 'scale(1)';
  });
  const onScroll = () => place();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  const settle = window.setTimeout(place, 350);
  const fade = window.setTimeout(() => {
    ring.style.opacity = '0';
    ring.style.transform = 'scale(0.98)';
  }, 2100);
  window.setTimeout(() => {
    window.cancelAnimationFrame(raf);
    window.clearTimeout(settle);
    window.clearTimeout(fade);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    ring.remove();
  }, 2500);
  return true;
}
