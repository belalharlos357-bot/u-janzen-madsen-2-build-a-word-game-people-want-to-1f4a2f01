// levels.js — the six-level ladder, Daily Ban curses, and star thresholds.

import { hashSeed } from './rack.js';

// Targets tuned on this engine's bot score distributions so the ladder
// is winnable in minute one and ramps without cliffs: mid-bot win rates
// measure 89/81/74/61/47/32 percent from L1 to L6 (200 seeds/cell,
// review-probe calibre; adjacent drops 8/7/13/14/15pp).
export const LEVELS = [
  { id: 1, name: 'First Ban', target: 125, maxWords: 10, minLen: 3, preBan: [] },
  { id: 2, name: 'Freebies Gone', target: 145, maxWords: 10, minLen: 3, preBan: [] },
  { id: 3, name: 'Longer Words', target: 195, maxWords: 12, minLen: 4, preBan: [] },
  { id: 4, name: 'No E!', target: 185, maxWords: 13, minLen: 3, preBan: ['e'] },
  { id: 5, name: 'No A!', target: 215, maxWords: 13, minLen: 3, preBan: ['a'] },
  { id: 6, name: 'Last Letters', target: 600, maxWords: 14, minLen: 5, preBan: [] },
];

export const DAILY_CURSES = [
  { id: 'no-a', label: 'No A Day', preBan: ['a'], minLen: 3, target: 240, maxWords: 12 },
  { id: 'no-e', label: 'No E Day', preBan: ['e'], minLen: 3, target: 230, maxWords: 12 },
  { id: 'long', label: 'Long Words Day', preBan: [], minLen: 5, target: 420, maxWords: 12 },
  { id: 'no-s', label: 'No S Day', preBan: ['s'], minLen: 3, target: 240, maxWords: 12 },
  { id: 'no-t', label: 'No T Day', preBan: ['t'], minLen: 3, target: 240, maxWords: 12 },
];

// One Daily per calendar day: the date string seeds both the curse
// rotation and the racks, so everyone plays the same Daily Ban.
export function dailyLevel(dateText) {
  const seed = hashSeed(`banword-daily-${dateText}`);
  const curse = DAILY_CURSES[seed % DAILY_CURSES.length];
  return {
    id: 'daily',
    name: `Daily Ban — ${curse.label}`,
    curse: curse.label,
    target: curse.target,
    maxWords: curse.maxWords,
    minLen: curse.minLen,
    preBan: [...curse.preBan],
    seed,
  };
}

export function todayText(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// 1 star for winning, 2 at target x1.12, 3 at target x1.30.
export function starsForScore(score, target) {
  if (score < target) return 0;
  if (score >= target * 1.3) return 3;
  if (score >= target * 1.12) return 2;
  return 1;
}
