/**
 * Pure Web Audio API sound effects synthesizer.
 * Zero external audio files and zero dependencies; all calls fail silently when
 * audio or localStorage is unavailable.
 */

const STORAGE_KEY = 'mrwhite.soundEnabled';

let cachedEnabled = true;
let fallbackOnly = false;
let audioCtx: AudioContext | null = null;

type AudioContextConstructor = typeof AudioContext;

/** Returns whether sound effects are enabled (defaults to true). */
export function isSoundEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') {
      return cachedEnabled;
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) {
      return fallbackOnly ? cachedEnabled : true;
    }
    const enabled = stored !== '0' && stored !== 'false';
    cachedEnabled = enabled;
    fallbackOnly = false;
    return enabled;
  } catch {
    return cachedEnabled;
  }
}

/** Enables or disables sound effects and persists the preference when possible. */
export function setSoundEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  try {
    if (typeof localStorage === 'undefined') {
      fallbackOnly = true;
      return;
    }
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    fallbackOnly = false;
  } catch {
    fallbackOnly = true;
  }
}

function getAudioContext(): AudioContext | null {
  if (!isSoundEnabled() || typeof window === 'undefined') {
    return null;
  }
  try {
    if (!audioCtx) {
      const Ctor: AudioContextConstructor | undefined =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
      if (!Ctor) {
        return null;
      }
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {
        /* ignore autoplay resume errors */
      });
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function withAudio(fn: (ctx: AudioContext) => void): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    fn(ctx);
  } catch {
    /* Web Audio unavailable or restricted — ignore */
  }
}

interface ToneOptions {
  type?: OscillatorType;
  frequency: number;
  endFrequency?: number;
  startOffset?: number;
  duration: number;
  gain: number;
}

function playTone(ctx: AudioContext, opts: ToneOptions): void {
  const now = ctx.currentTime + (opts.startOffset ?? 0);
  const end = now + opts.duration;
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.frequency, now);
  if (opts.endFrequency !== undefined && opts.endFrequency !== opts.frequency) {
    osc.frequency.exponentialRampToValueAtTime(opts.endFrequency, end);
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.linearRampToValueAtTime(opts.gain, now + Math.min(0.01, opts.duration * 0.25));
  gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(now);
  osc.stop(end + 0.01);
}

/** Short soft click for button presses (~40ms). */
export function playTap(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'triangle',
      frequency: 680,
      endFrequency: 520,
      duration: 0.04,
      gain: 0.06,
    });
  });
}

/** Subtle upward card flip chirp (~90ms). */
export function playFlip(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'sine',
      frequency: 320,
      endFrequency: 760,
      duration: 0.09,
      gain: 0.075,
    });
  });
}

/** Friendly upward two-note pop when a player joins. */
export function playJoin(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'sine',
      frequency: 523.25,
      duration: 0.08,
      gain: 0.07,
    });
    playTone(ctx, {
      type: 'sine',
      frequency: 659.25,
      startOffset: 0.065,
      duration: 0.11,
      gain: 0.08,
    });
  });
}

/** Crisp lock-in tick/blip for casting a vote. */
export function playVote(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'triangle',
      frequency: 880,
      endFrequency: 620,
      duration: 0.055,
      gain: 0.08,
    });
    playTone(ctx, {
      type: 'sine',
      frequency: 1174.66,
      startOffset: 0.03,
      duration: 0.05,
      gain: 0.045,
    });
  });
}

/** Low dramatic two-tone downward sting on elimination. */
export function playEliminate(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'triangle',
      frequency: 293.66,
      endFrequency: 261.63,
      duration: 0.18,
      gain: 0.1,
    });
    playTone(ctx, {
      type: 'triangle',
      frequency: 220,
      endFrequency: 146.83,
      startOffset: 0.15,
      duration: 0.34,
      gain: 0.11,
    });
  });
}

/** Bright short major-chord arpeggio chime on win. */
export function playWin(): void {
  withAudio((ctx) => {
    const notes = [
      { frequency: 523.25, startOffset: 0, duration: 0.18, gain: 0.075 },
      { frequency: 659.25, startOffset: 0.075, duration: 0.18, gain: 0.075 },
      { frequency: 783.99, startOffset: 0.15, duration: 0.2, gain: 0.08 },
      { frequency: 1046.5, startOffset: 0.225, duration: 0.32, gain: 0.09 },
    ];
    for (const note of notes) {
      playTone(ctx, { type: 'sine', ...note });
    }
  });
}

/** Muted short downward thud when kicking a player. */
export function playKick(): void {
  withAudio((ctx) => {
    playTone(ctx, {
      type: 'sine',
      frequency: 165,
      endFrequency: 62,
      duration: 0.11,
      gain: 0.11,
    });
  });
}
