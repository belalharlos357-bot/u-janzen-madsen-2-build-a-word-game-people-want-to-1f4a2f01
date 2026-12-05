// rack.js — no rack is ever dealt without a playable word hiding inside it.

import { playableWords, findUnbannedWord } from './dictionary.js';
import { letterValue } from './scoring.js';

export const RACK_SIZE = 9;

// Scrabble-style tile frequencies, so racks feel like real letter bags.
const BAG = [
  ['e', 12], ['a', 9], ['i', 9], ['o', 8], ['n', 6], ['r', 6], ['t', 6],
  ['l', 4], ['s', 4], ['u', 4], ['d', 4], ['g', 3], ['b', 2], ['c', 2],
  ['m', 2], ['p', 2], ['f', 2], ['h', 2], ['v', 2], ['w', 2], ['y', 2],
  ['k', 1], ['j', 1], ['x', 1], ['q', 1], ['z', 1],
];

// The opening rack always hides drama: a 6+ letter word and a tile
// worth 4+ points, so the first ban already matters.
export function dealOpeningRack(dict, rng, banned, minLen) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const rack = sampleRack(rng, banned);
    const words = playableWords(dict, rack, banned, minLen);
    const hasLong = words.some((w) => w.length >= 6);
    const hasBigTile = rack.some((ch) => letterValue(ch) >= 4);
    if (hasLong && hasBigTile) return rack;
  }
  const planted = plantedRack(dict, rng, banned, 6);
  if (planted && planted.some((ch) => letterValue(ch) >= 4)) return planted;
  return dealRack(dict, rng, banned, minLen);
}

// After a word is played its tiles leave and fresh letters refill the
// rack; if the result would be a dead rack, the whole rack is rebuilt.
export function refillRack(dict, rng, rack, usedWord, banned, minLen) {
  // The played tiles leave, and so does every remaining tile of a
  // banned letter: a redacted letter never sits in the rack again.
  const kept = rack.filter((ch) => !banned.has(ch));
  for (const ch of usedWord) {
    const i = kept.indexOf(ch);
    if (i >= 0) kept.splice(i, 1);
  }
  while (kept.length < RACK_SIZE) kept.push(drawLetter(rng, banned));
  if (rackIsPlayable(dict, kept, banned, minLen)) {
    return { rack: shuffled(rng, kept), rebuilt: false };
  }
  return { rack: dealRack(dict, rng, banned, minLen), rebuilt: true };
}

// Deal a rack with at least one playable word; rebuilds until it does.
export function dealRack(dict, rng, banned, minLen) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const rack = sampleRack(rng, banned);
    if (rackIsPlayable(dict, rack, banned, minLen)) return rack;
  }
  const planted = plantedRack(dict, rng, banned, minLen);
  if (planted) return planted;
  return sampleRack(rng, banned);
}

export function rackIsPlayable(dict, rack, banned, minLen) {
  return playableWords(dict, rack, banned, minLen).length > 0;
}

// Deterministic RNG (mulberry32): same seed, same racks, every replay.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function drawLetter(rng, banned) {
  let total = 0;
  for (const [ch, n] of BAG) if (!banned.has(ch)) total += n;
  let roll = rng() * total;
  for (const [ch, n] of BAG) {
    if (banned.has(ch)) continue;
    roll -= n;
    if (roll <= 0) return ch;
  }
  return 'e';
}

function sampleRack(rng, banned) {
  const rack = [];
  for (let i = 0; i < RACK_SIZE; i += 1) rack.push(drawLetter(rng, banned));
  return rack;
}

function shuffled(rng, letters) {
  const out = [...letters];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Constructive fallback: plant a real unbanned word in the rack, then
// fill the rest from the bag. Guarantees at least one playable word.
function plantedRack(dict, rng, banned, minLen) {
  const seedWord = findUnbannedWord(dict, banned, Math.max(minLen, 4), rng)
    ?? findUnbannedWord(dict, banned, minLen, rng);
  if (!seedWord) return null;
  const rack = [...seedWord];
  while (rack.length < RACK_SIZE) rack.push(drawLetter(rng, banned));
  return shuffled(rng, rack);
}
