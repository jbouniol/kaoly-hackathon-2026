'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './buddy.module.css';

export type BuddyMood = 'wave' | 'think' | 'point' | 'happy' | 'celebrate' | 'surprise';

// Fixed deep ink so Brévi's cream dial face, eyes, and outlines stay crisp in dark mode too.
const STROKE = '#173b50';

const NEEDLE_ANGLE: Record<BuddyMood, number> = {
  happy: -18,
  wave: 16,
  point: 34,
  think: -48,
  surprise: 56,
  celebrate: 64,
};

const BURST_PARTICLES = [
  { tx: '-38px', ty: '-34px', color: '#c96f42', r: 3.4 },
  { tx: '38px', ty: '-32px', color: '#d6a34c', r: 3.2 },
  { tx: '-46px', ty: '-4px', color: '#14614a', r: 2.8 },
  { tx: '46px', ty: '-6px', color: '#c96f42', r: 3 },
  { tx: '-20px', ty: '-48px', color: '#d6a34c', r: 2.6 },
  { tx: '22px', ty: '-46px', color: '#14614a', r: 3.2 },
];

export function Buddy({
  mood = 'happy',
  size = 96,
  className,
  decorative = true,
  interactive = true,
  talking = false,
  onPoke,
}: {
  mood?: BuddyMood;
  size?: number;
  className?: string;
  decorative?: boolean;
  interactive?: boolean;
  talking?: boolean;
  onPoke?: () => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [burstKey, setBurstKey] = useState(0);

  // Smooth 60fps cursor eye-tracking & subtle head tilt via CSS vars (zero React re-renders).
  useEffect(() => {
    if (!interactive || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const update = () => {
      raf = 0;
      const node = svgRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (!rect.width) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = lastX - cx;
      const dy = lastY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const strength = Math.min(1, dist / 260);
      const lx = (dx / dist) * 3.1 * strength;
      const ly = (dy / dist) * 2.2 * strength;
      const tilt = Math.max(-5, Math.min(5, (dx / 320) * 4));
      node.style.setProperty('--look-x', `${lx.toFixed(2)}px`);
      node.style.setProperty('--look-y', `${ly.toFixed(2)}px`);
      node.style.setProperty('--tilt', `${tilt.toFixed(2)}deg`);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      lastX = event.clientX;
      lastY = event.clientY;
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [interactive]);

  function handlePoke() {
    if (!onPoke) return;
    setBurstKey((k) => k + 1);
    onPoke();
  }

  const isWave = mood === 'wave';
  const isThink = mood === 'think';
  const isPoint = mood === 'point';
  const isCelebrate = mood === 'celebrate';
  const isSurprise = mood === 'surprise';
  const needleAngle =
    burstKey > 0 ? NEEDLE_ANGLE[mood] + (burstKey % 2 ? 12 : -6) : NEEDLE_ANGLE[mood];

  const svg = (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className ? `${styles.buddy} ${className}` : styles.buddy}
      data-mood={mood}
      aria-hidden={decorative && !onPoke ? 'true' : undefined}
      role={decorative && !onPoke ? undefined : 'img'}
      aria-label={decorative && !onPoke ? undefined : `Brévi workshop companion (${mood})`}
    >
      {/* Burst sparkles triggered on click */}
      {burstKey > 0 && (
        <g key={burstKey} className={styles.burst} aria-hidden="true">
          {BURST_PARTICLES.map((p, i) => (
            <circle
              key={i}
              cx="60"
              cy="56"
              r={p.r}
              fill={p.color}
              style={{ ['--tx' as string]: p.tx, ['--ty' as string]: p.ty }}
            />
          ))}
        </g>
      )}

      {/* Soft grounded shadow */}
      <ellipse className={styles.shadow} cx="60" cy="110" rx="28" ry="4.5" fill="var(--ink)" />

      <g className={styles.hopWrap} key={`hop-${burstKey}`}>
        <g className={styles.body}>
          {/* Brass pressure-gauge stem & crown dial antenna */}
          <g className={styles.antenna}>
            <rect
              x="54"
              y="20"
              width="12"
              height="11"
              rx="2"
              fill="#d6a34c"
              stroke={STROKE}
              strokeWidth="2.5"
            />
            <line
              x1="60"
              y1="20"
              x2="60"
              y2="11"
              stroke={STROKE}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle
              cx="60"
              cy="10"
              r="5.2"
              fill={isCelebrate ? '#14614a' : talking ? '#c96f42' : '#d6a34c'}
              stroke={STROKE}
              strokeWidth="2.3"
            />
            <circle cx="58.5" cy="8.5" r="1.4" fill="#fff7e6" />
          </g>

          {/* Thought dots / celebrate sparks */}
          {isThink && (
            <g className={styles.thought} fill="#d6a34c" stroke={STROKE} strokeWidth="1.8">
              <circle cx="94" cy="24" r="3" />
              <circle cx="104" cy="15" r="4.5" />
            </g>
          )}
          {isCelebrate && (
            <g className={styles.spark} stroke="#c96f42" strokeWidth="2.4" strokeLinecap="round">
              <line x1="18" y1="22" x2="24" y2="28" />
              <line x1="24" y1="22" x2="18" y2="28" />
              <line x1="96" y1="20" x2="102" y2="26" />
              <line x1="102" y1="20" x2="96" y2="26" />
              <circle cx="60" cy="2" r="2.2" fill="#14614a" stroke="none" />
            </g>
          )}

          {/* Left arm */}
          <g className={isCelebrate || isSurprise ? styles.leftArmCelebrate : styles.leftArmIdle}>
            {isCelebrate || isSurprise ? (
              <path
                d="M27 58 C16 52 14 40 20 34 C25 29 31 35 28 45"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : isThink ? (
              <path
                d="M25 65 C15 66 15 76 26 78 C31 79 34 76 34 73"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <path
                d="M25 64 C15 67 16 79 25 79"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}
          </g>

          {/* Right arm */}
          <g
            className={
              isWave
                ? styles.rightArmWave
                : isCelebrate || isSurprise
                  ? styles.rightArmCelebrate
                  : isPoint
                    ? styles.rightArmPoint
                    : styles.rightArmIdle
            }
          >
            {isWave || isCelebrate || isSurprise ? (
              <path
                d="M93 58 C105 52 108 38 101 32 C96 28 90 34 93 45"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : isPoint ? (
              <path
                d="M94 64 L111 59 C114 58 115 63 111 65 L95 72"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : isThink ? (
              <>
                <path
                  d="M94 66 C103 70 98 83 84 82"
                  fill="none"
                  stroke={STROKE}
                  strokeWidth="6.5"
                  strokeLinecap="round"
                />
                <path
                  d="M94 66 C103 70 98 83 84 82"
                  fill="none"
                  stroke="#c96f42"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <path
                d="M95 64 C105 67 104 79 95 79"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}
          </g>

          {/* Little grounded brass feet */}
          <rect
            x="42"
            y="96"
            width="12"
            height="10"
            rx="5"
            fill="#d6a34c"
            stroke={STROKE}
            strokeWidth="2.5"
          />
          <rect
            x="66"
            y="96"
            width="12"
            height="10"
            rx="5"
            fill="#d6a34c"
            stroke={STROKE}
            strokeWidth="2.5"
          />

          {/* Warm terracotta pressure-gauge housing */}
          <rect
            x="24"
            y="29"
            width="72"
            height="71"
            rx="32"
            fill="#c96f42"
            stroke={STROKE}
            strokeWidth="2.7"
          />

          {/* Crisp specular highlight arc */}
          <path
            d="M36 42 C41 36 50 34 60 34"
            fill="none"
            stroke="#e8a47c"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Subtle lower housing shade */}
          <path
            d="M37 91 C44 96 76 96 83 91"
            fill="none"
            stroke="#a25128"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.55"
          />

          {/* Warm cream dial face */}
          <circle cx="60" cy="65" r="27" fill="#faf4e6" stroke={STROKE} strokeWidth="2.5" />

          {/* Top gauge arc ticks + animated tiny needle */}
          <g stroke={STROKE} strokeWidth="1.5" strokeLinecap="round" opacity="0.45">
            <line x1="60" y1="41" x2="60" y2="44.5" />
            <line x1="47" y1="45" x2="49" y2="48" />
            <line x1="73" y1="45" x2="71" y2="48" />
            <line x1="39.5" y1="53.5" x2="42.5" y2="55" />
            <line x1="80.5" y1="53.5" x2="77.5" y2="55" />
          </g>
          <g
            className={styles.needle}
            style={{ transform: `rotate(${needleAngle}deg)` }}
            aria-hidden="true"
          >
            <line
              x1="60"
              y1="52"
              x2="60"
              y2="42.5"
              stroke="#c96f42"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="60" cy="52" r="1.9" fill={STROKE} />
          </g>

          {/* Soft copper blush cheeks */}
          <ellipse
            cx="44"
            cy="71"
            rx="4.4"
            ry="2.4"
            fill="#d98254"
            opacity={isCelebrate ? 0.65 : 0.4}
          />
          <ellipse
            cx="76"
            cy="71"
            rx="4.4"
            ry="2.4"
            fill="#d98254"
            opacity={isCelebrate ? 0.65 : 0.4}
          />

          {/* Expressive cursor-tracking eyes with glossy catchlights */}
          <g className={styles.eyes}>
            {isCelebrate ? (
              <g fill="none" stroke={STROKE} strokeWidth="2.6" strokeLinecap="round">
                <path d="M44.5 64 Q49 58.5 53.5 64" />
                <path d="M66.5 64 Q71 58.5 75.5 64" />
              </g>
            ) : (
              <>
                <g className={styles.eye}>
                  <circle
                    cx={isPoint ? 50 : 49}
                    cy={isThink ? 62 : 63.5}
                    r={isSurprise ? 4.1 : 3.5}
                    fill={STROKE}
                  />
                  <circle
                    cx={isPoint ? 51.1 : 50.1}
                    cy={isThink ? 60.8 : 62.2}
                    r="1.15"
                    fill="#fff"
                  />
                </g>
                <g className={styles.eye}>
                  <circle
                    cx={isPoint ? 72 : 71}
                    cy={isThink ? 61 : 63.5}
                    r={isSurprise ? 4.1 : 3.5}
                    fill={STROKE}
                  />
                  <circle
                    cx={isPoint ? 73.1 : 72.1}
                    cy={isThink ? 59.8 : 62.2}
                    r="1.15"
                    fill="#fff"
                  />
                </g>
              </>
            )}
            {isThink && (
              <line
                x1="66"
                y1="55"
                x2="75.5"
                y2="56.5"
                stroke={STROKE}
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </g>

          {/* Mouth (supports talking animation!) */}
          <g className={talking ? styles.mouthTalk : undefined}>
            {isSurprise ? (
              <ellipse
                cx="60"
                cy="76"
                rx="3.4"
                ry="4"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.1"
              />
            ) : isThink ? (
              <path
                d="M55 76.5 Q60 74.5 65 77"
                fill="none"
                stroke={STROKE}
                strokeWidth="2.3"
                strokeLinecap="round"
              />
            ) : isCelebrate ? (
              <path
                d="M52 73.5 Q60 82.5 68 73.5 Z"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
            ) : talking ? (
              <ellipse
                cx="60"
                cy="76"
                rx="4.5"
                ry="3.2"
                fill="#c96f42"
                stroke={STROKE}
                strokeWidth="2"
              />
            ) : (
              <path
                d="M53 73.5 Q60 80 67 73.5"
                fill="none"
                stroke={STROKE}
                strokeWidth="2.3"
                strokeLinecap="round"
              />
            )}
          </g>
        </g>
      </g>
    </svg>
  );

  if (onPoke) {
    return (
      <button
        type="button"
        className={styles.pokeBtn}
        onClick={handlePoke}
        aria-label="Poke Brévi for a fun workshop fact"
        title="Click Brévi!"
      >
        {svg}
      </button>
    );
  }
  return svg;
}
