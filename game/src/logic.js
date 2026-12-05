// BANWORD v3 — core rules, pure logic with no DOM so the bot tests can play headlessly.
//
// The twist (unchanged since v1, it is the game's identity): every word you play
// permanently bans its most valuable letter. Your alphabet shrinks as you score,
// so every word is a choice — which letter do you sacrifice?
//
// What v3 changes after the round-2 result (score fell 522623 -> 436631):
// v2 tuned its ladder for a greedy bot and made level 1 far too hard for a casual
// first-time player (target 140 -> 235; a mid-skill bot won only 17% of L1 games),
// and it punished dictionary misses with a 3-strikes game over. v3 reverses both:
//   * No strikes. A rejected word costs nothing but a shake and an explanation.
//   * Hints are free ("Show a word"), so nobody sits stuck staring at a rack.
//   * The ladder is tuned so a casual player wins level 1 most of the time and
//     the challenge ramps from there (see tools/balance-probe.mjs output in NOTE).
//   * Wins earn 1-3 stars, giving a reason to replay a level you already beat.
//   * Modes are trimmed to 6 levels + Daily; the polish budget goes to feedback.

export const LETTER_VALUES = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10,
};

// How often each letter is dealt into a rack. Vowels and common consonants dominate;
// J/Q/X/Z are rare treats that make a rack feel lucky.
const DEAL_WEIGHTS = {
  A: 9, B: 2, C: 3, D: 4, E: 12, F: 2, G: 3, H: 3, I: 9, J: 1, K: 1, L: 4, M: 3,
  N: 7, O: 8, P: 3, Q: 1, R: 7, S: 7, T: 9, U: 4, V: 1, W: 2, X: 1, Y: 2, Z: 1,
};

// Six levels. Targets were set from bot probes (greedy / mid / casual, see
// tools/balance-probe.mjs): level 1 must be winnable by a casual bot most of the
// time, and each later level asks a little more of the mid bot. Late levels start
// with vowels already banned, which is where the alphabet squeeze really bites.
export const LEVELS = [
  { id: 1, name: 'First Ban', target: 150, quota: 10, rackSize: 9, minLen: 3, startBanned: [] },
  { id: 2, name: 'Freebies Gone', target: 170, quota: 10, rackSize: 9, minLen: 3, startBanned: ['Q', 'Z'] },
  { id: 3, name: 'Longer Words', target: 250, quota: 12, rackSize: 9, minLen: 4, startBanned: [] },
  { id: 4, name: 'No E!', target: 215, quota: 13, rackSize: 8, minLen: 4, startBanned: ['E'] },
  { id: 5, name: 'No A!', target: 250, quota: 13, rackSize: 8, minLen: 4, startBanned: ['A'] },
  // minLen 5 keeps the combo permanently on, so scores run hot: the target is set
  // far above the earlier levels to keep Last Letters the true finale.
  { id: 6, name: 'Last Letters', target: 590, quota: 14, rackSize: 8, minLen: 5, startBanned: ['E', 'A'] },
];

export const DAILY_BASE = { id: 'daily', name: 'Daily Ban', target: 225, quota: 11, rackSize: 9, minLen: 4, startBanned: [] };

export const UNDOS_PER_GAME = 3;
export const MERCY_EVERY = 5; // one Mercy token per 5 accepted words
export const MERCY_MAX_HELD = 2;
export const UNUSED_WORD_BONUS = 10; // points per unplayed word when you win
export const SACRIFICE_MIN_VALUE = 4; // banning a letter worth 4+ pays a bonus
export const FULL_RACK_BONUS = 25; // using every tile in the rack
export const COMBO_STEP = 0.5; // multiplier gain per chained 5+ letter word
export const COMBO_CAP = 3;

/** mulberry32 seeded RNG. State is a single number so snapshots restore it exactly. */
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

/** Stable seed for a calendar day string like '2026-12-05' (FNV-1a hash). */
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
 * The Daily Ban rotates a "curse" by date: same puzzle for everyone that day,
 * a different squeeze tomorrow. Targets drop when a vowel starts banned.
 */
export function dailyLevelFor(dateString) {
  const curses = [
    { curse: 'Clear Skies', target: 235, minLen: 4, startBanned: [] },
    { curse: 'No E Day', target: 200, minLen: 4, startBanned: ['E'] },
    { curse: 'Long Words Day', target: 430, minLen: 5, startBanned: [] },
    { curse: 'No A Day', target: 200, minLen: 4, startBanned: ['A'] },
  ];
  const picked = curses[dailySeedFor(dateString) % curses.length];
  return { ...DAILY_BASE, ...picked };
}

function countLetters(text) {
  const counts = {};
  for (const ch of text) counts[ch] = (counts[ch] || 0) + 1;
  return counts;
}

function fitsCounts(need, rackCounts) {
  for (const ch in need) {
    if ((rackCounts[ch] || 0) < need[ch]) return false;
  }
  return true;
}

function fitsRack(word, rackCounts) {
  return fitsCounts(countLetters(word), rackCounts);
}

function usesBanned(word, bannedSet) {
  for (const ch of word) if (bannedSet.has(ch)) return true;
  return false;
}

function dealLetter(rng, bannedSet) {
  let total = 0;
  for (const ch in DEAL_WEIGHTS) if (!bannedSet.has(ch)) total += DEAL_WEIGHTS[ch];
  let roll = rng.next() * total;
  for (const ch in DEAL_WEIGHTS) {
    if (bannedSet.has(ch)) continue;
    roll -= DEAL_WEIGHTS[ch];
    if (roll < 0) return ch;
  }
  return 'E';
}

/** How many dictionary words are playable from this rack right now (stops at `cap`). */
export function countPlayable(dict, rack, bannedSet, minLen, playedSet, cap = 99) {
  const rackCounts = countLetters(rack.join(''));
  let count = 0;
  for (const entry of dict.entries) {
    const word = entry.word;
    if (word.length < minLen || word.length > rack.length) continue;
    if (playedSet.has(word) || usesBanned(word, bannedSet)) continue;
    if (fitsCounts(entry.counts, rackCounts)) {
      count += 1;
      if (count >= cap) return count;
    }
  }
  return count;
}

/** Length of the longest word playable right now (0 if none). Drives the "a big word is hiding" nudge. */
export function longestPlayable(dict, state) {
  if (state.status !== 'playing') return 0;
  const bannedSet = new Set(state.banned);
  const rackCounts = countLetters(state.rack.join(''));
  const playedSet = new Set(state.played.map((p) => p.word));
  let best = 0;
  for (const entry of dict.entries) {
    const word = entry.word;
    if (word.length <= best || word.length < state.level.minLen || word.length > state.rack.length) continue;
    if (playedSet.has(word) || usesBanned(word, bannedSet)) continue;
    if (fitsCounts(entry.counts, rackCounts)) best = word.length;
  }
  return best;
}

/**
 * Deal a rack that is guaranteed playable: seed it with the letters of a real
 * dictionary word (5-7 letters, none banned), top up with weighted deals, shuffle,
 * then verify enough words fit. Returns null only when the surviving alphabet is
 * too small to spell anything — the game's one true dead end.
 */
function dealRack(dict, rng, rackSize, bannedSet, minLen, playedSet, want = 3) {
  const seeds = dict.seedWords.filter((w) => !usesBanned(w, bannedSet));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rack = [];
    if (seeds.length > 0) {
      const seedWord = seeds[rng.int(seeds.length)];
      for (const ch of seedWord) rack.push(ch);
    }
    while (rack.length < rackSize) rack.push(dealLetter(rng, bannedSet));
    for (let i = rack.length - 1; i > 0; i -= 1) {
      const j = rng.int(i + 1);
      const tmp = rack[i]; rack[i] = rack[j]; rack[j] = tmp;
    }
    if (countPlayable(dict, rack, bannedSet, minLen, playedSet, want) >= Math.min(want, 2)) {
      return rack;
    }
  }
  return null;
}

/**
 * The opening rack is the game's first impression, so it guarantees a dramatic
 * first move: a playable 6+ letter word exists AND the rack holds a 4+ point
 * letter, so the very first word can already slam a big red ban onto the alphabet.
 * Falls back to a plain playable rack when a level's starting bans prevent that.
 */
function dealOpeningRack(dict, rng, level, bannedSet) {
  const dramatic = dict.seedWords.filter((w) => {
    if (w.length < 6 || usesBanned(w, bannedSet)) return false;
    return [...w].some((ch) => (LETTER_VALUES[ch] || 0) >= SACRIFICE_MIN_VALUE);
  });
  const playedSet = new Set();
  for (let attempt = 0; attempt < 60 && dramatic.length > 0; attempt += 1) {
    const rack = [];
    const seedWord = dramatic[rng.int(dramatic.length)];
    for (const ch of seedWord) rack.push(ch);
    while (rack.length < level.rackSize) rack.push(dealLetter(rng, bannedSet));
    for (let i = rack.length - 1; i > 0; i -= 1) {
      const j = rng.int(i + 1);
      const tmp = rack[i]; rack[i] = rack[j]; rack[j] = tmp;
    }
    const hasHighTile = rack.some((ch) => (LETTER_VALUES[ch] || 0) >= SACRIFICE_MIN_VALUE);
    const longOk = countPlayable(dict, rack, bannedSet, Math.max(level.minLen, 6), playedSet, 1) >= 1;
    const playableOk = countPlayable(dict, rack, bannedSet, level.minLen, playedSet, 4) >= 3;
    if (hasHighTile && longOk && playableOk) return rack;
  }
  return dealRack(dict, rng, level.rackSize, bannedSet, level.minLen, playedSet);
}

/** Wrap a raw word list (lowercase, whitespace-separated) into the dictionary the rules use. */
export function makeDictionary(words) {
  const list = words
    .map((w) => w.trim().toUpperCase())
    .filter((w) => /^[A-Z]{3,9}$/.test(w));
  const set = new Set(list);
  const seedWords = list.filter((w) => w.length >= 5 && w.length <= 7);
  // Precomputed per-word letter counts: rack-fit checks run against the whole
  // dictionary on every hint/render, so counting letters once here keeps each
  // scan in the low milliseconds instead of rebuilding objects per word.
  const entries = list.map((word) => ({ word, counts: countLetters(word) }));
  return { list, set, seedWords, entries };
}

export function createGame(dict, level, seed, opts = {}) {
  const rng = makeRng(seed);
  const banned = [...level.startBanned];
  const rack = dealOpeningRack(dict, rng, level, new Set(banned));
  return {
    level,
    seed,
    rngState: rng.s,
    rack: rack || [],
    banned,
    played: [], // [{ word, points, bannedLetter }]
    score: 0,
    chain: 0, // consecutive accepted 5+ letter words ending with the last one
    peakChain: 0,
    mercyTokens: 0,
    undosLeft: UNDOS_PER_GAME,
    hintsUsed: 0,
    coach: opts.coach === true, // first-visit guided opening
    status: rack ? 'playing' : 'lost', // 'playing' | 'won' | 'lost'
    loseReason: rack ? null : 'alphabet-exhausted',
    finalScore: null,
    stars: 0,
    snapshots: [], // pre-word snapshots for undo
    log: [], // human-readable event lines, newest last
  };
}

function snapshotOf(state) {
  return JSON.stringify({
    rngState: state.rngState, rack: state.rack, banned: state.banned, played: state.played,
    score: state.score, chain: state.chain, peakChain: state.peakChain,
    mercyTokens: state.mercyTokens, status: state.status, loseReason: state.loseReason,
    finalScore: state.finalScore, stars: state.stars, log: state.log,
  });
}

function restoreSnapshot(state, snap) {
  const data = JSON.parse(snap);
  state.rngState = data.rngState;
  state.rack = data.rack;
  state.banned = data.banned;
  state.played = data.played;
  state.score = data.score;
  state.chain = data.chain;
  state.peakChain = data.peakChain || 0;
  state.mercyTokens = data.mercyTokens;
  state.status = data.status;
  state.loseReason = data.loseReason;
  state.finalScore = data.finalScore;
  state.stars = data.stars || 0;
  state.log = data.log;
}

/** The letter a word would ban: its most valuable letter; ties go to the one that appears first. */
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

/** Sacrifice Bonus: banning a letter worth 4+ pays twice its value, flat (never multiplied). */
export function sacrificeBonus(word) {
  const banned = previewBan(word);
  const value = banned ? (LETTER_VALUES[banned] || 0) : 0;
  return value >= SACRIFICE_MIN_VALUE ? value * 2 : 0;
}

export function comboMultiplier(state) {
  return Math.min(COMBO_CAP, 1 + COMBO_STEP * state.chain);
}

/**
 * Points a word scores right now: (letter values + length bonus) x combo,
 * plus the flat Sacrifice Bonus, plus the Full-Rack bonus for using every tile.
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
 * Why a word can or cannot be played, checked in the order a player cares about.
 * v3 never punishes a rejection: the reason is feedback, not a strike.
 */
export function validateWord(dict, state, rawWord) {
  const word = rawWord.toUpperCase();
  if (state.status !== 'playing') return { ok: false, reason: 'game-over', word };
  if (word.length < state.level.minLen) return { ok: false, reason: 'too-short', word };
  const bannedSet = new Set(state.banned);
  for (const ch of word) {
    if (bannedSet.has(ch)) return { ok: false, reason: 'banned-letter', word, letter: ch };
  }
  if (!fitsRack(word, countLetters(state.rack.join('')))) {
    return { ok: false, reason: 'not-in-rack', word };
  }
  if (!dict.set.has(word)) return { ok: false, reason: 'not-a-word', word };
  if (state.played.some((p) => p.word === word)) return { ok: false, reason: 'already-played', word };
  return { ok: true, reason: 'ok', word };
}

/** Stars for a win: finishing well past the target earns more. Integer math, no float edges. */
export function starsFor(finalScore, target) {
  if (!Number.isFinite(target) || target <= 0) return 1;
  if (finalScore * 100 >= target * 130) return 3;
  if (finalScore * 100 >= target * 112) return 2;
  return 1;
}

function endIfNeeded(state) {
  if (state.status !== 'playing') return;
  if (state.score >= state.level.target) {
    const unused = Math.max(0, state.level.quota - state.played.length);
    state.finalScore = state.score + unused * UNUSED_WORD_BONUS;
    state.stars = starsFor(state.finalScore, state.level.target);
    state.status = 'won';
    state.log.push('Target reached! +' + unused * UNUSED_WORD_BONUS + ' for ' + unused + ' unused word(s).');
    return;
  }
  if (state.played.length >= state.level.quota) {
    state.status = 'lost';
    state.loseReason = 'quota';
    state.finalScore = state.score;
  }
}

/**
 * Play a word. Accepted words score, ban their most valuable letter, earn Mercy
 * on cadence, and refill the rack (rebuilding it if the refill would be dead).
 * Rejected words change nothing — the returned reason is the feedback.
 */
export function playWord(dict, state, rawWord) {
  const verdict = validateWord(dict, state, rawWord);
  if (!verdict.ok) {
    return { accepted: false, ...verdict, status: state.status };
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

  if (state.played.length % MERCY_EVERY === 0 && state.mercyTokens < MERCY_MAX_HELD) {
    state.mercyTokens += 1;
    state.log.push('Mercy earned: tap a banned letter to bring it back.');
  }

  const rng = makeRng(state.rngState);
  const bannedSet = new Set(state.banned);
  const remaining = [...state.rack];
  for (const ch of word) {
    const at = remaining.indexOf(ch);
    if (at >= 0) remaining.splice(at, 1);
  }
  while (remaining.length < state.level.rackSize) remaining.push(dealLetter(rng, bannedSet));
  state.rack = remaining;

  const playedSet = new Set(state.played.map((p) => p.word));
  if (countPlayable(dict, state.rack, bannedSet, state.level.minLen, playedSet, 2) < 1) {
    const rebuilt = dealRack(dict, rng, state.level.rackSize, bannedSet, state.level.minLen, playedSet);
    if (rebuilt) {
      state.rack = rebuilt;
      state.log.push('No words in that rack — fresh letters dealt.');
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
    stars: state.stars,
  };
}

/** Every word playable right now, best first (points, then length, then A-Z). */
export function playableWords(dict, state) {
  if (state.status !== 'playing') return [];
  const bannedSet = new Set(state.banned);
  const rackCounts = countLetters(state.rack.join(''));
  const playedSet = new Set(state.played.map((p) => p.word));
  const found = [];
  for (const entry of dict.entries) {
    const word = entry.word;
    if (word.length < state.level.minLen || word.length > state.rack.length) continue;
    if (playedSet.has(word) || usesBanned(word, bannedSet)) continue;
    if (!fitsCounts(entry.counts, rackCounts)) continue;
    found.push({ word, points: scoreWord(state, word), bannedLetter: previewBan(word) });
  }
  found.sort((a, b) =>
    b.points - a.points || b.word.length - a.word.length || (a.word < b.word ? -1 : 1));
  return found;
}

/** The single best word right now — the free "Show a word" help. */
export function findHint(dict, state) {
  const words = playableWords(dict, state);
  return words.length ? words[0] : null;
}

/** Record a hint use (free in v3; counted only for the end-of-game summary). */
export function useHint(dict, state) {
  const hint = findHint(dict, state);
  if (!hint) return null;
  state.hintsUsed += 1;
  return hint;
}

/** Spend a Mercy token to restore one banned letter. */
export function spendMercy(state, letter) {
  const ch = letter.toUpperCase();
  if (state.mercyTokens <= 0) return { ok: false, reason: 'no-token' };
  const at = state.banned.indexOf(ch);
  if (at < 0) return { ok: false, reason: 'not-banned' };
  state.banned.splice(at, 1);
  state.mercyTokens -= 1;
  state.log.push('Mercy: ' + ch + ' is back in the alphabet.');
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
 * First-visit coach steps (pure function of state, so tests can walk them).
 * Three beats only: play the glowing word, see the ban land, then you're free.
 */
export function coachStep(state) {
  if (!state.coach || state.status !== 'playing') return null;
  if (state.played.length === 0) {
    return { id: 'first-word', text: 'Tap the glowing letters to build the word, then press PLAY. Watch the red tile!' };
  }
  if (state.played.length === 1) {
    const banned = state.played[0].bannedLetter;
    return { id: 'see-ban', text: banned + ' is BANNED for the rest of the game. Every word costs its best letter — reach the target before your words run out!' };
  }
  return { id: 'done', text: 'You have it: score big, sacrifice smart. 5+ letter words in a row build your combo.' };
}

/**
 * End-of-game summary for the settlement card and share text: stars, best word,
 * peak combo, and the full ban trail (which word banned which letter, in order).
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
  const starText = won ? '★'.repeat(state.stars) + '☆'.repeat(3 - state.stars) : '';
  const shareText = [
    'BANWORD — ' + state.level.name + (state.level.curse ? ' (' + state.level.curse + ')' : ''),
    (won ? '🏆 ' + starText + ' ' : '💀 ') + finalScore + ' pts · ' + state.played.length + ' words',
    squares,
    '⛔ Banned: ' + (state.banned.length ? state.banned.join(' ') : 'none'),
    bestWord ? 'Best: ' + bestWord.word + ' +' + bestWord.points + ' · Peak combo x' + peakMultiplier : 'No words played',
    'Every word bans its best letter. Can you beat it?',
  ].join('\n');
  return {
    won,
    finalScore,
    stars: state.stars,
    wordsPlayed: state.played.length,
    bestWord,
    longestWord,
    peakChain: state.peakChain,
    peakMultiplier,
    banTrail,
    bannedLetters: [...state.banned],
    hintsUsed: state.hintsUsed,
    shareText,
  };
}
