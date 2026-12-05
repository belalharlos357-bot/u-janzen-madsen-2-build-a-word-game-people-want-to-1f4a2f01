// ban-engine.js — play a word, watch the dictionary redact its best letter.

import { playableWords, isInDictionary, letterCounts, rackCounts } from './dictionary.js';
import { scoreWord, letterValue } from './scoring.js';
import { makeRng, dealOpeningRack, refillRack, RACK_SIZE } from './rack.js';
import { starsForScore } from './levels.js';

export const MERCY_EVERY = 5;
export const MERCY_MAX = 2;
export const UNDO_MAX = 3;

export function createGame(dict, level, seed) {
  const rng = makeRng(seed);
  const banned = new Set(level.preBan);
  return {
    level,
    seed,
    rng,
    score: 0,
    chain: 0,
    peakChain: 0,
    wordsPlayed: 0,
    mercy: 0,
    undosLeft: UNDO_MAX,
    banned,
    banTrail: level.preBan.map((ch) => ({ letter: ch, word: null })),
    rack: dealOpeningRack(dict, rng, banned, level.minLen),
    history: [],
    over: false,
    won: false,
    rebuilds: 0,
    lastRejection: null,
    snapshots: [],
  };
}

// Play a word: score it, redact its best letter, refill the rack.
// Returns the scored breakdown, or a rejection that changes nothing.
export function playWord(dict, state, word) {
  const w = word.toLowerCase();
  if (state.over) return { ok: false, reason: 'This level is over.' };
  const reason = rejectionReason(dict, state, w);
  if (reason) {
    state.lastRejection = reason;
    return { ok: false, reason };
  }
  state.snapshots.push(snapshot(state));
  const scored = scoreWord(w, state.chain, RACK_SIZE);
  state.score += scored.total;
  state.chain = scored.chain;
  state.peakChain = Math.max(state.peakChain, state.chain);
  state.wordsPlayed += 1;
  state.banned.add(scored.ban);
  state.banTrail.push({ letter: scored.ban, word: w });
  state.history.push({ word: w, total: scored.total, ban: scored.ban, mult: scored.mult });
  if (state.wordsPlayed % MERCY_EVERY === 0 && state.mercy < MERCY_MAX) {
    state.mercy += 1;
    scored.mercyEarned = true;
  }
  const refilled = refillRack(dict, state.rng, state.rack, w, state.banned, state.level.minLen);
  state.rack = refilled.rack;
  if (refilled.rebuilt) state.rebuilds += 1;
  state.lastRejection = null;
  if (wordsLeft(state) <= 0) finishGame(state);
  return { ok: true, ...scored, rebuilt: refilled.rebuilt };
}

export function previewWord(dict, state, word) {
  const w = word.toLowerCase();
  if (!w) return null;
  const reason = rejectionReason(dict, state, w);
  if (reason) return { ok: false, reason };
  return { ok: true, ...scoreWord(w, state.chain, RACK_SIZE) };
}

// Spend one Mercy token to un-redact a banned letter.
export function spendMercy(dict, state, letter) {
  const ch = letter.toLowerCase();
  if (state.over) return { ok: false, reason: 'This level is over.' };
  if (state.mercy <= 0) return { ok: false, reason: 'No Mercy tokens — earn one every 5 words.' };
  if (!state.banned.has(ch)) return { ok: false, reason: `${ch.toUpperCase()} is not banned.` };
  state.snapshots.push(snapshot(state));
  state.mercy -= 1;
  state.banned.delete(ch);
  state.banTrail = state.banTrail.filter((t) => t.letter !== ch);
  return { ok: true, letter: ch };
}

export function undo(state) {
  if (state.undosLeft <= 0 || state.snapshots.length === 0) {
    return { ok: false, reason: 'No undos left.' };
  }
  const snap = state.snapshots.pop();
  state.score = snap.score;
  state.chain = snap.chain;
  state.peakChain = snap.peakChain;
  state.wordsPlayed = snap.wordsPlayed;
  state.mercy = snap.mercy;
  state.banned = snap.banned;
  state.banTrail = snap.banTrail;
  state.rack = snap.rack;
  state.history = snap.history;
  state.rebuilds = snap.rebuilds;
  state.over = false;
  state.won = false;
  state.undosLeft -= 1;
  return { ok: true };
}

// The free hint: the highest-scoring word the rack can play right now.
export function bestWord(dict, state) {
  const words = playableWords(dict, state.rack, state.banned, state.level.minLen);
  let best = null;
  for (const w of words) {
    const s = scoreWord(w, state.chain, RACK_SIZE);
    if (!best || s.total > best.total) best = s;
  }
  return best;
}

export function finishGame(state) {
  state.over = true;
  state.won = targetReached(state);
  state.stars = starsForScore(state.score, state.level.target);
  return state;
}

export function wordsLeft(state) {
  return state.level.maxWords - state.wordsPlayed;
}

export function targetReached(state) {
  return state.score >= state.level.target;
}

// Why a word was refused, in words a player can act on. A refusal
// never costs anything: no strike, no score loss, no turn spent.
export function rejectionReason(dict, state, word) {
  const w = word.toLowerCase();
  if (w.length < state.level.minLen) {
    return `Words need at least ${state.level.minLen} letters here. No penalty — try another!`;
  }
  const bannedHit = [...w].find((ch) => state.banned.has(ch));
  if (bannedHit) {
    return `The dictionary banned ${bannedHit.toUpperCase()} — that letter is gone. No penalty!`;
  }
  if (!isInDictionary(dict, w)) {
    return `${w.toUpperCase()} is not in the dictionary. No penalty — try another!`;
  }
  const need = letterCounts(w);
  const have = rackCounts(state.rack);
  for (let i = 0; i < 26; i += 1) {
    if (need[i] > have[i]) {
      return `Your rack has no ${String.fromCharCode(65 + i)} to spare. No penalty!`;
    }
  }
  return null;
}

export function rankedWords(dict, state) {
  return playableWords(dict, state.rack, state.banned, state.level.minLen)
    .map((w) => scoreWord(w, state.chain, RACK_SIZE))
    .sort((a, b) => b.total - a.total);
}

export function hidingCount(dict, state) {
  return playableWords(dict, state.rack, state.banned, state.level.minLen).length;
}

// First-visit coach, three beats: play the glowing word, watch the
// ban land, then you are free. Pure function of game progress.
export function coachStep(state, coachDone) {
  if (coachDone || state.level.id !== 1) return 0;
  if (state.wordsPlayed === 0) return 1;
  if (state.wordsPlayed === 1) return 2;
  if (state.wordsPlayed === 2) return 3;
  return 0;
}

export function coachText(step, state) {
  if (step === 1) return 'Tap the glowing tiles to build a word — then press Play.';
  if (step === 2) {
    const last = state.history[state.history.length - 1];
    return `See that? The dictionary blacked out ${last.ban.toUpperCase()}. It is gone for this level.`;
  }
  if (step === 3) return `Now you are free: reach ${state.level.target} points. Wrong guesses cost nothing.`;
  return '';
}

export function bannedLettersText(state) {
  const letters = [...state.banned].map((c) => c.toUpperCase());
  return letters.length ? `The dictionary has banned: ${letters.join(', ')}` : 'The dictionary has banned nothing… yet.';
}

export function shareText(state) {
  const stars = '★'.repeat(state.stars ?? 0) + '☆'.repeat(3 - (state.stars ?? 0));
  const trail = state.banTrail.map((t) => t.letter.toUpperCase()).join('');
  return `BANWORD ${state.level.name}: ${state.score}/${state.level.target} ${stars} — banned ${trail || 'nothing'}. Every word bans its best letter!`;
}

function snapshot(state) {
  return {
    score: state.score,
    chain: state.chain,
    peakChain: state.peakChain,
    wordsPlayed: state.wordsPlayed,
    mercy: state.mercy,
    banned: new Set(state.banned),
    banTrail: state.banTrail.map((t) => ({ ...t })),
    rack: [...state.rack],
    history: state.history.map((h) => ({ ...h })),
    rebuilds: state.rebuilds,
  };
}

export { letterValue };
