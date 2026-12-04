// BANWORD core logic: pure game rules with no DOM, so tools/bot-test.mjs can play it headlessly.
// The twist: every word you play permanently bans its most valuable letter. Your alphabet
// shrinks as you score, so you choose which letter to sacrifice with every word.
// v2 adds: a Sacrifice Bonus (banning a 4+ point letter pays bonus points, so the sacrifice
// stings AND rewards), a Full-Rack bonus, a guaranteed dramatic opening rack, 8 levels with a
// bot-tuned difficulty ladder, a Blitz mode (steeper combo, faster mercy), rotating Daily
// curses, an in-game tutorial, and a shareable end-of-game summary.

export const LETTER_VALUES = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

// Draw weights for rack refill: common letters come up often, rare ones are treats.
const DRAW_WEIGHTS = {
  A: 9, B: 2, C: 3, D: 4, E: 12, F: 2, G: 3, H: 3, I: 9, J: 1, K: 1, L: 4, M: 3,
  N: 7, O: 8, P: 3, Q: 1, R: 7, S: 7, T: 9, U: 4, V: 1, W: 2, X: 1, Y: 2, Z: 1,
};

// Targets tuned with tools/balance-probe.mjs (greedy / mid / casual bots, 30 seeds per cell)
// so the greedy win-rate ladder falls monotonically instead of v1's 83/57/60/13/13/63 cliff.
export const LEVELS = [
  { id: 1, name: 'First Ban', target: 235, quota: 10, rackSize: 9, minLen: 3, startBanned: [] },
  { id: 2, name: 'Freebies Gone', target: 255, quota: 10, rackSize: 9, minLen: 3, startBanned: ['Q', 'Z'] },
  { id: 3, name: 'Longer Words', target: 315, quota: 12, rackSize: 9, minLen: 4, startBanned: [] },
  { id: 4, name: 'No E!', target: 325, quota: 12, rackSize: 8, minLen: 4, startBanned: ['E'] },
  { id: 5, name: 'No A!', target: 385, quota: 13, rackSize: 8, minLen: 4, startBanned: ['A'] },
  { id: 6, name: 'Final Alphabet', target: 600, quota: 12, rackSize: 8, minLen: 5, startBanned: ['E', 'A'] },
  { id: 7, name: 'Vowel Drought', target: 615, quota: 13, rackSize: 8, minLen: 5, startBanned: ['E', 'I'] },
  { id: 8, name: 'Last Letters', target: 630, quota: 14, rackSize: 8, minLen: 5, startBanned: ['E', 'A', 'I'] },
];

export const DAILY_LEVEL = { id: 'daily', name: 'Daily Ban', target: 380, quota: 11, rackSize: 9, minLen: 4, startBanned: [] };
export const ENDLESS_LEVEL = { id: 'endless', name: 'Endless', target: Infinity, quota: Infinity, rackSize: 9, minLen: 3, startBanned: [] };
// Blitz: 8 words only, but the combo climbs +1.0 per long word (cap x4) and mercy comes
// every 4 words. Short, loud, replayable — the "one more run" mode.
export const BLITZ_LEVEL = { id: 'blitz', name: 'Blitz Ban', target: 300, quota: 8, rackSize: 9, minLen: 4, startBanned: [], comboStep: 1, comboCap: 4, mercyEvery: 4 };

export const HINT_COST = 15;
export const MAX_STRIKES = 3;
export const UNDOS_PER_GAME = 3;
export const MERCY_EVERY = 5; // one mercy token per 5 accepted words (levels may override)
export const MERCY_MAX_HELD = 2;
export const WIN_BONUS_PER_UNUSED_WORD = 10;
export const SACRIFICE_MIN_VALUE = 4; // banning a letter worth this much or more pays a bonus
export const FULL_RACK_BONUS = 25; // playing a word that uses every tile in the rack

/** mulberry32: small seeded RNG. The state is one number so game snapshots restore it exactly. */
export function makeRng(seed) {
  return {
    s: seed >>> 0,
    next() {
      this.s = (this.s + 0x6d2b79f5) >>> 0;
      let t = this.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(n) {
      return Math.floor(this.next() * n);
    },
  };
}

/** Deterministic seed for a calendar day, e.g. dailySeedFor('2026-12-03'). */
export function dailySeedFor(dateString) {
  let h = 2166136261;
  const text = 'BANWORD-' + dateString;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * The Daily Ban's rotating curse: the same for everyone on a given date, different across
 * days. Four curses cycle by date hash — a reason to come back tomorrow, Wordle-style.
 */
export function dailyLevelFor(dateString) {
  const curses = [
    { curse: 'Clear Skies', target: 380, minLen: 4, startBanned: [] },
    { curse: 'No E Day', target: 340, minLen: 4, startBanned: ['E'] },
    { curse: 'Long Words Day', target: 430, minLen: 5, startBanned: [] },
    { curse: 'No A Day', target: 340, minLen: 4, startBanned: ['A'] },
  ];
  const picked = curses[dailySeedFor(dateString) % curses.length];
  return { ...DAILY_LEVEL, ...picked };
}

function letterCounts(word) {
  const counts = {};
  for (const ch of word) counts[ch] = (counts[ch] || 0) + 1;
  return counts;
}

function fitsRack(word, rackCounts) {
  const need = letterCounts(word);
  for (const ch in need) {
    if ((rackCounts[ch] || 0) < need[ch]) return false;
  }
  return true;
}

function drawLetter(rng, bannedSet) {
  let total = 0;
  for (const ch in DRAW_WEIGHTS) if (!bannedSet.has(ch)) total += DRAW_WEIGHTS[ch];
  let roll = rng.next() * total;
  for (const ch in DRAW_WEIGHTS) {
    if (bannedSet.has(ch)) continue;
    roll -= DRAW_WEIGHTS[ch];
    if (roll < 0) return ch;
  }
  return 'E';
}

/** Words from the dictionary that could be played from this rack right now (capped count). */
export function countPlayableWords(dict, rack, bannedSet, minLen, playedSet, cap = 8) {
  const rackCounts = letterCounts(rack.join(''));
  let count = 0;
  for (const word of dict.list) {
    if (word.length < minLen || word.length > rack.length) continue;
    if (playedSet.has(word)) continue;
    let bannedHit = false;
    for (const ch of word) if (bannedSet.has(ch)) { bannedHit = true; break; }
    if (bannedHit) continue;
    if (fitsRack(word, rackCounts)) {
      count += 1;
      if (count >= cap) return count;
    }
  }
  return count;
}

/** Length of the longest word playable from the current rack (0 if none). Drives UI nudges. */
export function longestPlayable(dict, state) {
  if (state.status !== 'playing') return 0;
  const bannedSet = new Set(state.banned);
  const rackCounts = letterCounts(state.rack.join(''));
  const playedSet = new Set(state.played.map((p) => p.word));
  let best = 0;
  for (const word of dict.list) {
    if (word.length <= best || word.length < state.level.minLen || word.length > state.rack.length) continue;
    if (playedSet.has(word)) continue;
    let bannedHit = false;
    for (const ch of word) if (bannedSet.has(ch)) { bannedHit = true; break; }
    if (bannedHit) continue;
    if (fitsRack(word, rackCounts)) best = word.length;
  }
  return best;
}

/**
 * Build a rack that is guaranteed playable: seed it with the letters of a real dictionary
 * word (5-7 letters, no banned letters), fill the rest with weighted draws, then verify at
 * least `want` dictionary words fit. Retries on the same RNG stream stay deterministic.
 */
function buildRack(dict, rng, rackSize, bannedSet, minLen, playedSet, want = 4) {
  const seeds = dict.seedWords.filter((w) => {
    for (const ch of w) if (bannedSet.has(ch)) return false;
    return true;
  });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rack = [];
    if (seeds.length > 0) {
      const seedWord = seeds[rng.int(seeds.length)];
      for (const ch of seedWord) rack.push(ch);
    }
    while (rack.length < rackSize) rack.push(drawLetter(rng, bannedSet));
    // Shuffle so the seed word is not sitting in order.
    for (let i = rack.length - 1; i > 0; i -= 1) {
      const j = rng.int(i + 1);
      const tmp = rack[i]; rack[i] = rack[j]; rack[j] = tmp;
    }
    if (countPlayableWords(dict, rack, bannedSet, minLen, playedSet, want) >= Math.min(want, 2)) {
      return rack;
    }
  }
  return null; // alphabet too banned to build a playable rack
}

/**
 * The opening rack is the game's first impression, so it is built to guarantee a dramatic
 * first move: a playable word of 6+ letters exists AND the rack holds a 4+ point letter, so
 * the very first word can already trigger a big red ban. Falls back to a normal rack when
 * the level's bans make that impossible (e.g. tiny late-game alphabets).
 */
function buildOpeningRack(dict, rng, level, bannedSet) {
  const longSeeds = dict.seedWords.filter((w) => {
    if (w.length < 6) return false;
    let hasHigh = false;
    for (const ch of w) {
      if (bannedSet.has(ch)) return false;
      if ((LETTER_VALUES[ch] || 0) >= SACRIFICE_MIN_VALUE) hasHigh = true;
    }
    return hasHigh;
  });
  const playedSet = new Set();
  for (let attempt = 0; attempt < 60 && longSeeds.length > 0; attempt += 1) {
    const rack = [];
    const seedWord = longSeeds[rng.int(longSeeds.length)];
    for (const ch of seedWord) rack.push(ch);
    while (rack.length < level.rackSize) rack.push(drawLetter(rng, bannedSet));
    for (let i = rack.length - 1; i > 0; i -= 1) {
      const j = rng.int(i + 1);
      const tmp = rack[i]; rack[i] = rack[j]; rack[j] = tmp;
    }
    const hasHighTile = rack.some((ch) => (LETTER_VALUES[ch] || 0) >= SACRIFICE_MIN_VALUE);
    const longOk = countPlayableWords(dict, rack, bannedSet, Math.max(level.minLen, 6), playedSet, 1) >= 1;
    const playableOk = countPlayableWords(dict, rack, bannedSet, level.minLen, playedSet, 4) >= 3;
    if (hasHighTile && longOk && playableOk) return rack;
  }
  return buildRack(dict, rng, level.rackSize, bannedSet, level.minLen, playedSet);
}

/** Wrap a raw word list (lowercase, whitespace-separated) into the dictionary the logic uses. */
export function makeDictionary(words) {
  const list = words
    .map((w) => w.trim().toUpperCase())
    .filter((w) => /^[A-Z]{3,9}$/.test(w));
  const set = new Set(list);
  const seedWords = list.filter((w) => w.length >= 5 && w.length <= 7);
  return { list, set, seedWords };
}

export function createGame(dict, level, seed, opts = {}) {
  const rng = makeRng(seed);
  const banned = [...level.startBanned];
  const bannedSet = new Set(banned);
  const played = [];
  const rack = buildOpeningRack(dict, rng, level, bannedSet);
  return {
    level,
    seed,
    rngState: rng.s,
    rack: rack || [],
    banned,
    played, // [{ word, points, bannedLetter }]
    score: 0,
    strikes: 0,
    chain: 0, // consecutive accepted words of length >= 5, ending with the last one
    peakChain: 0, // longest chain reached this game (for the end-of-game summary)
    mercyTokens: 0,
    undosLeft: UNDOS_PER_GAME,
    hintsUsed: 0,
    tutorial: opts.tutorial === true,
    status: rack ? 'playing' : 'lost', // 'playing' | 'won' | 'lost'
    loseReason: rack ? null : 'alphabet-exhausted',
    finalScore: null,
    snapshots: [], // pre-word snapshots for undo
    log: [], // human-readable event lines, newest last
  };
}

function snapshotOf(state) {
  return JSON.stringify({
    rngState: state.rngState, rack: state.rack, banned: state.banned, played: state.played,
    score: state.score, strikes: state.strikes, chain: state.chain, peakChain: state.peakChain,
    mercyTokens: state.mercyTokens, status: state.status, loseReason: state.loseReason,
    finalScore: state.finalScore, log: state.log,
  });
}

function restoreSnapshot(state, snap) {
  const data = JSON.parse(snap);
  state.rngState = data.rngState;
  state.rack = data.rack;
  state.banned = data.banned;
  state.played = data.played;
  state.score = data.score;
  state.strikes = data.strikes;
  state.chain = data.chain;
  state.peakChain = data.peakChain || 0;
  state.mercyTokens = data.mercyTokens;
  state.status = data.status;
  state.loseReason = data.loseReason;
  state.finalScore = data.finalScore;
  state.log = data.log;
}

/** The letter a word would ban: its most valuable letter, ties broken by first appearance. */
export function previewBan(word) {
  const w = word.toUpperCase();
  let best = null;
  let bestValue = -1;
  for (const ch of w) {
    const value = LETTER_VALUES[ch] || 0;
    if (value > bestValue) { bestValue = value; best = ch; }
  }
  return best;
}

/** Sacrifice Bonus: banning a letter worth 4+ pays twice its value, flat (not multiplied). */
export function sacrificeBonus(word) {
  const banned = previewBan(word);
  const value = banned ? (LETTER_VALUES[banned] || 0) : 0;
  return value >= SACRIFICE_MIN_VALUE ? value * 2 : 0;
}

export function comboMultiplier(state) {
  const step = state.level && state.level.comboStep ? state.level.comboStep : 0.5;
  const cap = state.level && state.level.comboCap ? state.level.comboCap : 3;
  return Math.min(cap, 1 + step * state.chain);
}

/**
 * Points a word scores right now: (letter values + length bonus) x combo multiplier,
 * plus the flat Sacrifice Bonus, plus the Full-Rack bonus when the word uses every tile.
 */
export function scoreWord(state, word) {
  const w = word.toUpperCase();
  let base = 0;
  for (const ch of w) base += LETTER_VALUES[ch] || 0;
  const lengthBonus = (w.length - 3) * 3;
  const rackSize = state.rack ? state.rack.length : 0;
  const fullRack = rackSize > 0 && w.length === rackSize ? FULL_RACK_BONUS : 0;
  return Math.round((base + lengthBonus) * comboMultiplier(state)) + sacrificeBonus(w) + fullRack;
}

/**
 * Why a word can or cannot be played. Reasons are checked in the order a player cares about:
 * too short, uses a banned letter, letters not in the rack, not a dictionary word, already played.
 */
export function validateWord(dict, state, rawWord) {
  const word = rawWord.toUpperCase();
  if (state.status !== 'playing') return { ok: false, reason: 'game-over', word };
  if (word.length < state.level.minLen) return { ok: false, reason: 'too-short', word };
  const bannedSet = new Set(state.banned);
  for (const ch of word) {
    if (bannedSet.has(ch)) return { ok: false, reason: 'banned-letter', word, letter: ch };
  }
  if (!fitsRack(word, letterCounts(state.rack.join('')))) {
    return { ok: false, reason: 'not-in-rack', word };
  }
  if (!dict.set.has(word)) return { ok: false, reason: 'not-a-word', word };
  if (state.played.some((p) => p.word === word)) return { ok: false, reason: 'already-played', word };
  return { ok: true, reason: 'ok', word };
}

function endIfNeeded(state) {
  if (state.status !== 'playing') return;
  if (state.score >= state.level.target) {
    const unused = Math.max(0, state.level.quota - state.played.length);
    state.finalScore = state.score + unused * WIN_BONUS_PER_UNUSED_WORD;
    state.status = 'won';
    state.log.push('Target reached! +' + unused * WIN_BONUS_PER_UNUSED_WORD + ' bonus for unused words.');
    return;
  }
  if (state.strikes >= MAX_STRIKES) {
    state.status = 'lost';
    state.loseReason = 'strikes';
    state.finalScore = state.score;
    return;
  }
  if (state.played.length >= state.level.quota) {
    state.status = 'lost';
    state.loseReason = 'quota';
    state.finalScore = state.score;
  }
}

/**
 * Play a word. Accepted words score, ban their most valuable letter, and refill the rack.
 * Rejected words cost a strike. Returns the event so the UI can show readable feedback.
 */
export function playWord(dict, state, rawWord) {
  const verdict = validateWord(dict, state, rawWord);
  if (!verdict.ok) {
    if (verdict.reason !== 'game-over' && verdict.reason !== 'too-short') {
      state.strikes += 1;
      state.log.push('Strike ' + state.strikes + ': ' + verdict.word + ' rejected (' + verdict.reason + ').');
      endIfNeeded(state);
    }
    return { accepted: false, ...verdict, strikes: state.strikes, status: state.status };
  }

  const word = verdict.word;
  state.snapshots.push(snapshotOf(state));
  if (state.snapshots.length > 12) state.snapshots.shift();

  const points = scoreWord(state, word);
  const multiplier = comboMultiplier(state);
  const bannedLetter = previewBan(word);
  const sacrifice = sacrificeBonus(word);
  const fullRackBonus = word.length === state.rack.length ? FULL_RACK_BONUS : 0;
  state.score += points;
  state.chain = word.length >= 5 ? state.chain + 1 : 0;
  if (state.chain > state.peakChain) state.peakChain = state.chain;
  if (!state.banned.includes(bannedLetter)) state.banned.push(bannedLetter);
  state.played.push({ word, points, bannedLetter });
  state.log.push(
    word + ' +' + points + (multiplier > 1 ? ' (combo x' + multiplier + ')' : '') +
    (sacrifice ? ' incl. +' + sacrifice + ' sacrifice bonus' : '') +
    (fullRackBonus ? ' FULL RACK +' + fullRackBonus + '!' : '') +
    ' — ' + bannedLetter + ' is banned!'
  );

  const mercyEvery = state.level.mercyEvery || MERCY_EVERY;
  if (state.played.length % mercyEvery === 0 && state.mercyTokens < MERCY_MAX_HELD) {
    state.mercyTokens += 1;
    state.log.push('Mercy earned: click a banned letter to restore it.');
  }

  // Remove the used letters and refill from the surviving alphabet.
  const rng = makeRng(state.rngState);
  const bannedSet = new Set(state.banned);
  const remaining = [...state.rack];
  for (const ch of word) {
    const at = remaining.indexOf(ch);
    if (at >= 0) remaining.splice(at, 1);
  }
  while (remaining.length < state.level.rackSize) remaining.push(drawLetter(rng, bannedSet));
  state.rack = remaining;

  // If the refill left a dead rack, rebuild it from a fresh seed word; if even that fails,
  // the alphabet is exhausted and the dictionary wins.
  const playedSet = new Set(state.played.map((p) => p.word));
  if (countPlayableWords(dict, state.rack, bannedSet, state.level.minLen, playedSet, 2) < 1) {
    const rebuilt = buildRack(dict, rng, state.level.rackSize, bannedSet, state.level.minLen, playedSet);
    if (rebuilt) {
      state.rack = rebuilt;
      state.log.push('Dead rack — fresh letters dealt.');
    } else {
      state.status = 'lost';
      state.loseReason = 'alphabet-exhausted';
      state.finalScore = state.score;
      state.log.push('No playable word remains. The alphabet is exhausted.');
    }
  }
  state.rngState = rng.s;

  endIfNeeded(state);
  return {
    accepted: true, word, points, multiplier, bannedLetter,
    sacrificeBonus: sacrifice, fullRackBonus,
    chain: state.chain, peakChain: state.peakChain,
    score: state.score, status: state.status, mercyTokens: state.mercyTokens,
  };
}

/** The best playable word right now (most points; ties: longer, then alphabetical). */
export function findHint(dict, state) {
  if (state.status !== 'playing') return null;
  const bannedSet = new Set(state.banned);
  const rackCounts = letterCounts(state.rack.join(''));
  const playedSet = new Set(state.played.map((p) => p.word));
  let best = null;
  for (const word of dict.list) {
    if (word.length < state.level.minLen || word.length > state.rack.length) continue;
    if (playedSet.has(word)) continue;
    let bannedHit = false;
    for (const ch of word) if (bannedSet.has(ch)) { bannedHit = true; break; }
    if (bannedHit) continue;
    if (!fitsRack(word, rackCounts)) continue;
    const points = scoreWord(state, word);
    if (
      best === null || points > best.points ||
      (points === best.points && word.length > best.word.length) ||
      (points === best.points && word.length === best.word.length && word < best.word)
    ) {
      best = { word, points, bannedLetter: previewBan(word) };
    }
  }
  return best;
}

/** Buy a hint: reveals the best word for HINT_COST points. Returns the hint or null. */
export function buyHint(dict, state) {
  const hint = findHint(dict, state);
  if (!hint) return null;
  state.score = Math.max(0, state.score - HINT_COST);
  state.hintsUsed += 1;
  state.log.push('Hint (-' + HINT_COST + '): try ' + hint.word + ' for +' + hint.points + ' (bans ' + hint.bannedLetter + ').');
  return hint;
}

/** Spend a mercy token to restore one banned letter. */
export function spendMercy(state, letter) {
  const ch = letter.toUpperCase();
  if (state.mercyTokens <= 0) return { ok: false, reason: 'no-token' };
  const at = state.banned.indexOf(ch);
  if (at < 0) return { ok: false, reason: 'not-banned' };
  state.banned.splice(at, 1);
  state.mercyTokens -= 1;
  state.log.push('Mercy: ' + ch + ' is restored to the alphabet.');
  return { ok: true, letter: ch, mercyTokens: state.mercyTokens };
}

/** Undo the last accepted word (limited per game). Restores score, bans, rack and RNG. */
export function undoLastWord(state) {
  if (state.undosLeft <= 0) return { ok: false, reason: 'no-undos' };
  const snap = state.snapshots.pop();
  if (!snap) return { ok: false, reason: 'nothing-to-undo' };
  const undosLeft = state.undosLeft - 1;
  const hintsUsed = state.hintsUsed;
  restoreSnapshot(state, snap);
  state.undosLeft = undosLeft;
  state.hintsUsed = hintsUsed;
  state.log.push('Undone. ' + state.undosLeft + ' undo(s) left.');
  return { ok: true, undosLeft: state.undosLeft };
}

/** Shuffle the rack order (free, unlimited). */
export function shuffleRack(state) {
  const rng = makeRng(state.rngState);
  for (let i = state.rack.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    const tmp = state.rack[i]; state.rack[i] = state.rack[j]; state.rack[j] = tmp;
  }
  state.rngState = rng.s;
  return state.rack;
}

/**
 * In-game tutorial steps (pure function of state, so the bot test can walk them).
 * Returns { id, text } or null when the tutorial is off or finished. The UI renders the
 * text as a coach banner and highlights the suggested word during 'first-word'.
 */
export function tutorialStep(state) {
  if (!state.tutorial || state.status !== 'playing') return null;
  if (state.played.length === 0) {
    return { id: 'first-word', text: 'Try the glowing word — watch what happens to its best letter when you play it.' };
  }
  if (state.played.length === 1) {
    const banned = state.played[0].bannedLetter;
    return { id: 'see-ban', text: banned + ' is BANNED — gone for the rest of the game. Every word costs you its best letter. Now chain a 5+ letter word to start a combo.' };
  }
  if (state.chain === 0 && state.played.length < 4) {
    return { id: 'build-combo', text: 'Words of 5+ letters in a row build a combo multiplier (up to x3). A short word resets it.' };
  }
  if (state.played.length < 5) {
    return { id: 'earn-mercy', text: 'Play ' + (5 - state.played.length) + ' more word(s) to earn a Mercy token — it restores one banned letter.' };
  }
  return { id: 'done', text: 'You know the game: score big, sacrifice smart, reach the target before your words run out.' };
}

/**
 * End-of-game summary for the settlement screen and the share text: best word, longest
 * word, peak combo, and the full ban trail (which word banned which letter, in order).
 */
export function summarizeGame(state) {
  let bestWord = null;
  let longestWord = null;
  for (const p of state.played) {
    if (!bestWord || p.points > bestWord.points) bestWord = p;
    if (!longestWord || p.word.length > longestWord.word.length) longestWord = p;
  }
  const peakMultiplier = comboMultiplier({ ...state, chain: state.peakChain });
  const finalScore = state.finalScore ?? state.score;
  const won = state.status === 'won';
  const squares = state.played.map((p) => (p.word.length >= 5 ? '🟩' : '🟨')).join('');
  const banTrail = state.played.map((p) => ({ word: p.word, letter: p.bannedLetter, points: p.points }));
  const shareText = [
    'BANWORD — ' + state.level.name + (state.level.curse ? ' (' + state.level.curse + ')' : ''),
    (won ? '🏆 ' : '💀 ') + finalScore + ' pts · ' + state.played.length + ' words',
    squares,
    '⛔ Banned: ' + (state.banned.length ? state.banned.join(' ') : 'none'),
    bestWord ? 'Best: ' + bestWord.word + ' +' + bestWord.points + ' · Peak combo x' + peakMultiplier : 'No words played',
    'Every word bans its best letter. Can you beat it?',
  ].join('\n');
  return {
    won,
    finalScore,
    wordsPlayed: state.played.length,
    bestWord,
    longestWord,
    peakChain: state.peakChain,
    peakMultiplier,
    banTrail,
    bannedLetters: [...state.banned],
    hintsUsed: state.hintsUsed,
    strikes: state.strikes,
    shareText,
  };
}
