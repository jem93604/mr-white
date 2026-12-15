import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Returns `shaking` (apply the `.shake` class) and `triggerShake()` (restart
 * the short horizontal shake used for invalid actions).
 */
export function useShake(): { shaking: boolean; triggerShake: () => void } {
  const [shaking, setShaking] = useState(false);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  };

  const triggerShake = useCallback(() => {
    clearTimers();
    setShaking(false);
    // Two frames so removing + re-adding the class always restarts the animation.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setShaking(true));
    });
    timers.current.push(window.setTimeout(() => setShaking(false), 480));
  }, []);

  useEffect(() => clearTimers, []);

  return { shaking, triggerShake };
}
