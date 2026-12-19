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
    id: 'log-visit',
    label: 'How do I log a visit?',
    mood: 'point',
    text: 'Open Field, select a work order, then use Call companion (voice & camera), Ask in text, or Dictate (up to 2 min). Review the extracted facts — or type them manually — and tap Confirm work order.',
    keywords:
      /\b(log|record|visit|note|dictate|dict[eé]|call|appel|voice|voix|report|rapport|field|terrain|fact|confirm|enregistr)\b/i,
  },
  {
    id: 'review-case',
    label: 'How do I review a case?',
    mood: 'think',
    text: 'Go to Operations and open any of the 4 queues (Field, Contracts, Collections, Parts). Compare the evidence side by side, choose Approve, Hold, or Reject, and save a short audit reason.',
    keywords:
      /\b(review|approve|valider|hold|reject|queue|file|operations|op[eé]rations|threshold|seuil|replay|case|dossier|decision)\b/i,
  },
  {
    id: 'history',
    label: 'Where are my past chats?',
    mood: 'point',
    text: 'Click History in the top bar to open saved calls, text chats, and recaps under Conversations. Switch to Activity to inspect context savings, response speed, and export the log as JSON.',
    keywords:
      /\b(history|historique|chat|conversation|transcript|recap|r[eé]cap|activity|log|export|json|audit|cost|co[uû]t|compress)\b/i,
  },
  {
    id: 'switch',
    label: 'How do I switch profile or job?',
    mood: 'happy',
    text: 'Click your initials in the top-right corner to inspect your profile or switch between Management, Operations, and Field workstations. Press ⌘K (or Ctrl+K) anywhere to search all 190 scheduled visits.',
    keywords:
      /\b(profile|profil|switch|changer|role|r[oô]le|account|compte|search|cherch|job|chantier|order|shortcut|raccourci|sort|tri|evan|jonathan|dylan|yasmine)\b/i,
  },
  {
    id: 'no-mic',
    label: 'Can I work without a mic?',
    mood: 'happy',
    text: 'Yes. When parked, use Ask in text for instant EN/FR answers, or tap Start without talking to write a note using quick templates. Guided voice clips also work offline without a live connection.',
    keywords:
      /\b(offline|hors ligne|wifi|wi-fi|mic|micro|microphone|network|r[eé]seau|manual|manuel|text|texte|typing|clavier|no mic)\b/i,
  },
  {
    id: 'pair-email',
    label: 'How do I pair a phone or send a brief?',
    mood: 'point',
    text: 'Click Pair in the top bar to link a phone and desktop with a QR code or 8-digit code. Use Summary & email on any screen to draft a tailored briefing, copy it, or open it in your mail app.',
    keywords:
      /\b(pair|qr|phone|t[eé]l[eé]phone|mobile|sync|code|email|mail|brief|briefing|summary|r[eé]sum[eé]|send|envoy|print|imprim)\b/i,
  },
  {
    id: 'management',
    label: 'What does Management show?',
    mood: 'celebrate',
    text: 'Management gathers Paris and Lyon in one place: Branches (190 weekly jobs and 37 shared SIRET matches), Cash flow aging, Profit bridge, Workload, and a printable safeguard brief.',
    keywords:
      /\b(management|direction|branch|agence|siret|cash|tr[eé]sorerie|profit|bridge|waterfall|workload|charge|chart|graph|kpi|contract|contrat)\b/i,
  },
  {
    id: 'erp-safety',
    label: 'Are ERP systems edited automatically?',
    mood: 'think',
    text: 'No. Sellsy CRM, Sage 100, and EBP stay on read-only sync. Every billing, warranty, or compliance proposal waits for an explicit human approval — nothing is written or sent automatically.',
    keywords:
      /\b(erp|sellsy|sage|ebp|lyon|paris|auto|automatic|safe|s[eé]curit|write|modifier|read-only|privacy|gdpr|rgpd|42|cutoff|forclusion)\b/i,
  },
];

export const POKE_QUIPS: { mood: BuddyMood; text: string }[] = [
  {
    mood: 'point',
    text: 'Pro tip: press ⌘K (or Ctrl+K) anywhere to jump straight to any of the 190 scheduled visits.',
  },
  {
    mood: 'happy',
    text: 'Every job list is sorted by date, time slot, and priority (P1 first) so urgent visits always sit on top.',
  },
  {
    mood: 'celebrate',
    text: 'Click your initials in the top-right corner to inspect connected systems or switch roles in one click.',
  },
  {
    mood: 'point',
    text: 'Open History in the top bar to revisit any call recap, read the full transcript, or copy it.',
  },
  {
    mood: 'happy',
    text: 'Need to share an update? Hit Summary & email from Field, Operations, or Management to draft it cleanly.',
  },
  {
    mood: 'surprise',
    text: 'Boop! Pressure nominal — Sellsy, Sage 100, and EBP stay strictly read-only until a manager approves.',
  },
];

export const STEP_HOVER_TIPS: Record<string, { mood: BuddyMood; label: string; text: string }> = {
  case: {
    mood: 'think',
    label: 'Duplicate check',
    text: 'Notice the dates: the 23 Nov repair was entered before the 20 Nov diagnosis reached Excel on 29 Nov. That is what triggers the alert.',
  },
  '/': {
    mood: 'point',
    label: 'Step 1 · Field',
    text: 'Use Call companion (voice & camera) or Ask in text — switch EN/FR any time, and get an automatic recap when you hang up.',
  },
  '/operations': {
    mood: 'point',
    label: 'Step 2 · Operations',
    text: 'Compare the Paper vs Simply timeline, place a Hold with a short reason, or adjust approval thresholds in the top-right toolbar.',
  },
  '/direction': {
    mood: 'celebrate',
    label: 'Step 3 · Management',
    text: 'Explore Branches, Cash flow, Profit, and Workload, track any job on the right, or click Print court brief.',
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
