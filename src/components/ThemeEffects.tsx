import type { ParticleStyle } from '../theme/themeTypes';

const GLYPHS: Record<Exclude<ParticleStyle, 'none'>, string[]> = {
  confetti: ['▪', '●', '▲', '◆'],
  lanterns: ['🪔', '✦', '•'],
  snow: ['❄', '•', '✧'],
  hearts: ['♥', '✦', '•'],
  petals: ['✿', '❀', '•'],
  sparks: ['✦', '✧', '•'],
};

const SEEDS = Array.from({ length: 14 }, (_, i) => ({
  id: i,
  left: ((i * 73) % 94) + 3,
  delay: (i * 0.9) % 8,
  duration: 9 + (i % 5) * 2.2,
  size: 10 + (i % 4) * 4,
}));

export function ThemeEffects({ style }: { style: ParticleStyle }) {
  if (!style || style === 'none') return null;
  const glyphs = GLYPHS[style] ?? GLYPHS.sparks;

  return (
    <div className={`theme-fx theme-fx--${style}`} aria-hidden="true">
      {SEEDS.map((p) => (
        <span
          key={p.id}
          className="theme-fx__particle"
          style={{
            left: `${p.left}%`,
            fontSize: `${p.size}px`,
            animationDelay: `-${p.delay}s`,
            animationDuration: `${p.duration}s`,
          }}
        >
          {glyphs[p.id % glyphs.length]}
        </span>
      ))}
    </div>
  );
}
