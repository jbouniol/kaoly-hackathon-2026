import styles from './buddy.module.css';

export type BuddyMood = 'wave' | 'think' | 'point' | 'happy' | 'celebrate';

export function Buddy({
  mood = 'happy',
  size = 96,
  className,
  decorative = true,
}: {
  mood?: BuddyMood;
  size?: number;
  className?: string;
  decorative?: boolean;
}) {
  const isWave = mood === 'wave';
  const isThink = mood === 'think';
  const isPoint = mood === 'point';
  const isCelebrate = mood === 'celebrate';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className ? `${styles.buddy} ${className}` : styles.buddy}
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : `Brévi workshop companion (${mood})`}
    >
      {/* Soft grounded workshop shadow */}
      <ellipse cx="60" cy="109" rx="28" ry="5" fill="var(--ink)" opacity="0.1" />

      <g className={styles.body}>
        {/* Brass pressure-gauge stem & crown dial antenna */}
        <rect
          x="54"
          y="20"
          width="12"
          height="11"
          rx="2"
          fill="#d6a34c"
          stroke="var(--ink)"
          strokeWidth="2.6"
        />
        <line
          x1="60"
          y1="20"
          x2="60"
          y2="11"
          stroke="var(--ink)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle
          cx="60"
          cy="10"
          r="5"
          fill={isCelebrate ? 'var(--success)' : '#d6a34c'}
          stroke="var(--ink)"
          strokeWidth="2.4"
        />
        <circle cx="60" cy="10" r="1.4" fill="var(--ink)" />

        {/* Small editorial sparks / thought dots */}
        {isThink && (
          <g fill="#d6a34c" stroke="var(--ink)" strokeWidth="1.8">
            <circle cx="94" cy="24" r="3" />
            <circle cx="103" cy="15" r="4.5" />
          </g>
        )}
        {isCelebrate && (
          <g
            className={styles.spark}
            stroke="var(--copper)"
            strokeWidth="2.4"
            strokeLinecap="round"
          >
            <line x1="20" y1="22" x2="26" y2="28" />
            <line x1="26" y1="22" x2="20" y2="28" />
            <line x1="94" y1="20" x2="100" y2="26" />
            <line x1="100" y1="20" x2="94" y2="26" />
            <circle cx="60" cy="2" r="2" fill="var(--success)" stroke="none" />
          </g>
        )}

        {/* Left stubby brass/terracotta arm */}
        <g className={isCelebrate ? styles.leftArmCelebrate : undefined}>
          {isCelebrate ? (
            <path
              d="M27 58 C16 52 14 40 20 34 C25 29 31 35 28 45"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : isThink ? (
            <path
              d="M25 65 C15 66 15 76 26 78 C31 79 34 76 34 73"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <path
              d="M25 64 C15 67 16 79 25 79"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          )}
        </g>

        {/* Right arm (waves, points, or cheers) */}
        <g
          className={
            isWave ? styles.rightArmWave : isCelebrate ? styles.rightArmCelebrate : undefined
          }
        >
          {isWave ? (
            <path
              d="M93 58 C105 52 108 38 101 32 C96 28 90 34 93 45"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : isPoint ? (
            <path
              d="M94 64 L111 59 C114 58 115 63 111 65 L95 72"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : isCelebrate ? (
            <path
              d="M93 58 C104 52 106 40 100 34 C95 29 89 35 92 45"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : isThink ? (
            <path
              d="M94 66 C103 70 98 83 84 82"
              fill="none"
              stroke="var(--ink)"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M95 64 C105 67 104 79 95 79"
              fill="#c96f42"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          )}
          {isThink && (
            <path
              d="M94 66 C103 70 98 83 84 82"
              fill="none"
              stroke="#c96f42"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}
        </g>

        {/* Little grounded feet */}
        <rect
          x="42"
          y="96"
          width="12"
          height="10"
          rx="5"
          fill="#d6a34c"
          stroke="var(--ink)"
          strokeWidth="2.6"
        />
        <rect
          x="66"
          y="96"
          width="12"
          height="10"
          rx="5"
          fill="#d6a34c"
          stroke="var(--ink)"
          strokeWidth="2.6"
        />

        {/* Rounded warm terracotta gauge housing */}
        <rect
          x="24"
          y="29"
          width="72"
          height="71"
          rx="32"
          fill="#c96f42"
          stroke="var(--ink)"
          strokeWidth="2.8"
        />

        {/* Subtle flat highlight arc on outer bezel */}
        <path
          d="M36 42 C41 36 50 34 60 34"
          fill="none"
          stroke="#e59c73"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Warm cream dial face */}
        <circle cx="60" cy="65" r="27" fill="#faf4e6" stroke="var(--ink)" strokeWidth="2.6" />

        {/* Tiny gauge ticks around top of dial */}
        <g stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" opacity="0.5">
          <line x1="60" y1="41" x2="60" y2="44.5" />
          <line x1="47" y1="45" x2="49" y2="48" />
          <line x1="73" y1="45" x2="71" y2="48" />
          <line x1="39" y1="54" x2="42.5" y2="55.5" />
          <line x1="81" y1="54" x2="77.5" y2="55.5" />
        </g>

        {/* Soft copper blush cheeks */}
        <ellipse cx="44" cy="70" rx="4.2" ry="2.4" fill="#d98254" opacity="0.4" />
        <ellipse cx="76" cy="70" rx="4.2" ry="2.4" fill="#d98254" opacity="0.4" />

        {/* Expressive eyes */}
        {isCelebrate ? (
          <g fill="none" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round">
            <path d="M45 63 Q49 58 53 63" />
            <path d="M67 63 Q71 58 75 63" />
          </g>
        ) : (
          <g fill="var(--ink)">
            <circle
              className={styles.eye}
              cx={isPoint ? 51 : isThink ? 50 : 49}
              cy={isThink ? 60 : 62}
              r="3.2"
            />
            <circle
              className={styles.eye}
              cx={isPoint ? 73 : isThink ? 72 : 71}
              cy={isThink ? 59 : 62}
              r="3.2"
            />
          </g>
        )}

        {/* Thinking brow tilt */}
        {isThink && (
          <line
            x1="66"
            y1="53"
            x2="75"
            y2="54.5"
            stroke="var(--ink)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}

        {/* Mouth */}
        {isThink ? (
          <path
            d="M55 75 Q60 73 65 75.5"
            fill="none"
            stroke="var(--ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ) : isCelebrate ? (
          <path
            d="M52 72 Q60 81 68 72 Z"
            fill="#c96f42"
            stroke="var(--ink)"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d="M53 72 Q60 78.5 67 72"
            fill="none"
            stroke="var(--ink)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
      </g>
    </svg>
  );
}
