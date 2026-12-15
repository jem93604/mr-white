import type { CSSProperties } from 'react';

const COLORS = ['#FFC93C', '#3DDC97', '#FF5C7A', '#FFF6E5', '#6C8CFF', '#C77DFF', '#FFC93C', '#3DDC97'];
const PIECE_COUNT = 64;

/** Tiny deterministic PRNG so the burst looks the same every time (and screenshots are repeatable). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type ConfettiStyle = CSSProperties & Record<`--${string}`, string | number>;

/**
 * CSS-only confetti burst made of plain divs. The parent remounts it with a
 * new key to replay the ~1.5s animation.
 */
export function Confetti({ seed = 7 }: { seed?: number }) {
  const rand = seeded(seed);
  const pieces = Array.from({ length: PIECE_COUNT }, (_, i) => {
    // Two bursts: a dense ring around the middle plus a wide shower that
    // reaches the top and bottom of the screen.
    const wide = i % 3 === 0;
    const angle = (i / PIECE_COUNT) * Math.PI * 2 + rand() * 0.9;
    const distance = wide ? 190 + rand() * 230 : 120 + rand() * 170;
    const shape = rand();
    const isStrip = shape > 0.62;
    const isCircle = shape < 0.28;
    const style: ConfettiStyle = {
      '--dx': `${Math.cos(angle) * distance}px`,
      '--dy': `${Math.sin(angle) * distance * 1.25 + (wide ? 40 : 90)}px`,
      '--rot': `${Math.round((rand() - 0.5) * 900)}deg`,
      '--delay': `${Math.round(rand() * 160)}ms`,
      '--color': COLORS[Math.floor(rand() * COLORS.length)],
      '--w': `${isStrip ? 8 : 10 + Math.round(rand() * 9)}px`,
      '--h': `${isStrip ? 22 : 10 + Math.round(rand() * 9)}px`,
      '--radius': isCircle ? '50%' : '3px',
    };
    return <div key={i} className="confetti__piece" style={style} />;
  });

  return (
    <div className="confetti" aria-hidden="true">
      {pieces}
    </div>
  );
}
