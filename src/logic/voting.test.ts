import { describe, expect, it } from 'vitest';
import type { Deal } from './deal';
import type { Role } from './types';
import { activeStarter, checkWin, guessWin, isCorrectGuess, survivors, winEntries } from './voting';

/** Build a deal whose roles are given in player-id order. */
function makeDeal(roles: Role[]): Deal {
  const playerIds = roles.map((_, i) => `p${i + 1}`);
  return {
    playerIds,
    roles: playerIds.map((playerId, i) => ({ playerId, role: roles[i] })),
    civilianWord: 'apple',
    undercoverWord: 'pear',
    category: 'Fruit',
    starterId: 'p1',
    pairKey: 'Fruit::apple::pear',
    usedKeys: ['Fruit::apple::pear'],
  };
}

function pointsOf(entries: ReturnType<typeof winEntries>): Record<string, number> {
  return Object.fromEntries(entries.map((entry) => [entry.playerId, entry.points]));
}

describe('survivors', () => {
  it('removes eliminated players and keeps the original order', () => {
    const deal = makeDeal(['civilian', 'civilian', 'undercover', 'mrwhite']);
    expect(survivors(deal, ['p2', 'p4'])).toEqual(['p1', 'p3']);
  });
});

describe('checkWin', () => {
  it('returns null while both sides can still win', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    expect(checkWin(deal, ['p1'])).toBeNull();
  });

  it('gives the Civilians the win when every special is eliminated', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    const win = checkWin(deal, ['p5', 'p6']);
    expect(win?.outcome).toBe('civilians');
    expect(win?.reason).toBe('specials-eliminated');
  });

  it('gives the win to the surviving Civilians only', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    const win = checkWin(deal, ['p1', 'p2', 'p5', 'p6']);
    expect(win?.outcome).toBe('civilians');
    expect(pointsOf(winEntries(deal, win!))).toEqual({
      p1: 0,
      p2: 0,
      p3: 2,
      p4: 2,
      p5: 0,
      p6: 0,
    });
  });

  it('lets the specials win at parity, scoring Undercover and Mr. White by role', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    const win = checkWin(deal, ['p1', 'p2']);
    expect(win?.outcome).toBe('undercover');
    expect(win?.reason).toBe('parity');
    expect(pointsOf(winEntries(deal, win!))).toEqual({
      p1: 0,
      p2: 0,
      p3: 0,
      p4: 0,
      p5: 4,
      p6: 6,
    });
  });

  it('gives Mr. White the win when only Mr. White survives at parity', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'mrwhite']);
    const win = checkWin(deal, ['p1', 'p2']);
    expect(win?.outcome).toBe('mrwhite');
    expect(win?.reason).toBe('parity');
    expect(pointsOf(winEntries(deal, win!))).toEqual({ p1: 0, p2: 0, p3: 0, p4: 6 });
  });

  it('gives Mr. White the win when the Undercover is out and only Mr. White reaches parity', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    // Three Civilians and the Undercover are out: one Civilian faces one Mr. White.
    const win = checkWin(deal, ['p1', 'p2', 'p3', 'p5']);
    expect(win?.outcome).toBe('mrwhite');
    expect(pointsOf(winEntries(deal, win!))).toMatchObject({ p4: 0, p5: 0, p6: 6 });
  });
});

describe('guessWin', () => {
  it('awards Mr. White points to the voted-out guesser even though he is out', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'undercover', 'mrwhite']);
    const win = guessWin(deal, 'p6', ['p6']);
    expect(win.outcome).toBe('mrwhite');
    expect(win.reason).toBe('mrwhite-guess');
    expect(pointsOf(winEntries(deal, win))).toEqual({
      p1: 0,
      p2: 0,
      p3: 0,
      p4: 0,
      p5: 0,
      p6: 6,
    });
  });

  it('also scores any other Mr. White who is still in the game', () => {
    const deal = makeDeal(['civilian', 'civilian', 'civilian', 'civilian', 'mrwhite', 'mrwhite']);
    const win = guessWin(deal, 'p5', ['p5']);
    expect(pointsOf(winEntries(deal, win))).toMatchObject({ p5: 6, p6: 6 });
  });
});

describe('isCorrectGuess', () => {
  it('matches the Civilian word ignoring case and surrounding spaces', () => {
    const deal = makeDeal(['civilian', 'civilian', 'undercover', 'mrwhite']);
    expect(isCorrectGuess(deal, 'apple')).toBe(true);
    expect(isCorrectGuess(deal, '  ApPlE  ')).toBe(true);
  });

  it('rejects wrong words, the Undercover word, and blank guesses', () => {
    const deal = makeDeal(['civilian', 'civilian', 'undercover', 'mrwhite']);
    expect(isCorrectGuess(deal, 'pear')).toBe(false);
    expect(isCorrectGuess(deal, 'banana')).toBe(false);
    expect(isCorrectGuess(deal, '')).toBe(false);
    expect(isCorrectGuess(deal, '   ')).toBe(false);
  });
});

describe('activeStarter', () => {
  it('keeps the dealt starter while they are still in the game', () => {
    const deal = makeDeal(['civilian', 'undercover', 'mrwhite']);
    expect(activeStarter(deal, ['p3'])).toBe('p1');
  });

  it('moves to the next surviving player after the starter is voted out', () => {
    const deal = makeDeal(['civilian', 'undercover', 'mrwhite']);
    expect(activeStarter(deal, ['p1'])).toBe('p2');
    expect(activeStarter(deal, ['p1', 'p2'])).toBe('p3');
  });
});
