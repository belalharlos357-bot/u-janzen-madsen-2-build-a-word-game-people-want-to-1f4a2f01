// scoring.js — every played word bans its most valuable letter, forever.

// The letter the dictionary redacts: the word's most valuable letter,
// ties broken by first appearance in the word.
export function banLetterFor(word) {
  let best = word[0];
  for (const ch of word) {
    if (letterValue(ch) > letterValue(best)) best = ch;
  }
  return best;
}

// Full price of a word before it is played: points, the letter it will
// ban, and every bonus spelled out so the UI can preview the cost.
export function scoreWord(word, chain, rackSize) {
  const letters = wordLetterSum(word);
  const lengthBonus = LENGTH_BONUS[word.length] ?? 0;
  const newChain = nextChain(chain, word.length);
  const mult = comboMultiplier(newChain);
  const base = Math.round((letters + lengthBonus) * mult);
  const ban = banLetterFor(word);
  const sacrifice = letterValue(ban) >= SACRIFICE_MIN_VALUE ? letterValue(ban) * 2 : 0;
  const fullRack = word.length === rackSize ? FULL_RACK_BONUS : 0;
  return {
    word,
    letters,
    lengthBonus,
    chain: newChain,
    mult,
    base,
    ban,
    sacrifice,
    fullRack,
    total: base + sacrifice + fullRack,
  };
}

export const LETTER_VALUES = {
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1,
  m: 3, n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8,
  y: 4, z: 10,
};

// Flat bonus added to the letter sum before the combo multiplier.
export const LENGTH_BONUS = { 3: 0, 4: 2, 5: 5, 6: 9, 7: 14, 8: 20, 9: 27 };

export const FULL_RACK_BONUS = 25;
export const SACRIFICE_MIN_VALUE = 4;
export const COMBO_MIN_LENGTH = 5;
export const COMBO_CAP = 3;

export function letterValue(ch) {
  return LETTER_VALUES[ch] ?? 0;
}

export function wordLetterSum(word) {
  let sum = 0;
  for (const ch of word) sum += letterValue(ch);
  return sum;
}

// Consecutive 5+ letter words chain: x1, x1.5, x2, x2.5, x3 (capped).
export function comboMultiplier(chain) {
  if (chain <= 0) return 1;
  return Math.min(COMBO_CAP, 1 + 0.5 * (chain - 1));
}

export function nextChain(chain, wordLength) {
  return wordLength >= COMBO_MIN_LENGTH ? chain + 1 : 0;
}
