// BANWORD bot test: plays the real game logic headlessly and checks the rules end to end.
// Run: node tools/bot-test.mjs   (exit code 0 = all checks passed)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEVELS, DAILY_LEVEL, ENDLESS_LEVEL, BLITZ_LEVEL, LETTER_VALUES, HINT_COST,
  makeDictionary, createGame, validateWord, playWord, previewBan, scoreWord,
  comboMultiplier, findHint, buyHint, spendMercy, undoLastWord, shuffleRack,
  countPlayableWords, dailySeedFor, dailyLevelFor, makeRng,
  sacrificeBonus, summarizeGame, tutorialStep, longestPlayable,
  FULL_RACK_BONUS, SACRIFICE_MIN_VALUE,
} from '../game/src/logic.js';

const here = dirname(fileURLToPath(import.meta.url));
const wordsText = readFileSync(join(here, '..', 'game', 'assets', 'words.txt'), 'utf8');
const dict = makeDictionary(wordsText.split(/\s+/).filter(Boolean));

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) { passed += 1; console.log('PASS  ' + name); }
  else { failed += 1; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}
function eq(name, actual, expected) {
  check(name, actual === expected, 'got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected));
}

// --- Dictionary -------------------------------------------------------------
check('dictionary loaded (>5000 words)', dict.list.length > 5000, String(dict.list.length));
check('dictionary accepts QUEST', dict.set.has('QUEST'));
check('dictionary rejects QXJZB', !dict.set.has('QXJZB'));

// --- Ban preview ------------------------------------------------------------
eq('previewBan(QUEST) bans Q (10 pts)', previewBan('QUEST'), 'Q');
eq('previewBan(JAZZ) bans Z (tie J/Z? J=8 Z=10)', previewBan('JAZZ'), 'Z');
eq('previewBan(ABC) tie 3/3 picks first B', previewBan('ABC'), 'B');
eq('previewBan(TRAIN) all 1s picks T', previewBan('TRAIN'), 'T');

// --- Scoring math -----------------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 42);
  // QUEST: Q10+U1+E1+S1+T1 = 14, length bonus (5-3)*3 = 6, chain 0 -> x1 => 20,
  // plus Sacrifice Bonus for banning Q (10 >= 4): +20 flat => 40
  eq('scoreWord(QUEST) at chain 0 = 40 (incl. sacrifice)', scoreWord(s, 'QUEST'), 40);
  s.chain = 2; // x2: 20*2 = 40, sacrifice stays flat +20 => 60
  eq('scoreWord(QUEST) at chain 2 = 60 (sacrifice not multiplied)', scoreWord(s, 'QUEST'), 60);
  eq('comboMultiplier caps at x3 (chain 9)', (() => { s.chain = 9; return comboMultiplier(s); })(), 3);
  s.chain = 0;
  // CAT: 3+1+1 = 5, bonus 0 => 5
  eq('scoreWord(CAT) = 5', scoreWord(s, 'CAT'), 5);
}

// --- Validation reasons -----------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 7);
  s.rack = ['Q', 'U', 'E', 'S', 'T', 'A', 'B', 'C', 'D'];
  eq('valid word passes', validateWord(dict, s, 'QUEST').reason, 'ok');
  eq('too short', validateWord(dict, s, 'QU').reason, 'too-short');
  eq('not in rack (ZZZ)', validateWord(dict, s, 'ZZZ').reason, 'not-in-rack');
  eq('not a word (QUEB fits rack, not a word)', validateWord(dict, s, 'QUEB').reason, 'not-a-word');
  const r = playWord(dict, s, 'QUEST');
  check('QUEST accepted', r.accepted === true);
  eq('QUEST bans Q', r.bannedLetter, 'Q');
  check('Q now in banned list', s.banned.includes('Q'));
  eq('banned letter rejected', validateWord(dict, s, 'QUEST').reason, 'banned-letter');
  // already-played: play a word, unban via mercy path is complex; use direct state tweak
  const s2 = createGame(dict, LEVELS[0], 7);
  s2.rack = ['C', 'A', 'T', 'S', 'E', 'R', 'O', 'N', 'D'];
  playWord(dict, s2, 'CAT'); // bans C
  s2.banned = s2.banned.filter((c) => c !== 'C');
  s2.rack = ['C', 'A', 'T', 'S', 'E', 'R', 'O', 'N', 'D'];
  eq('already played rejected', validateWord(dict, s2, 'CAT').reason, 'already-played');
}

// --- Strikes and losing -----------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 11);
  s.rack = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  playWord(dict, s, 'ZZZ'); // not in rack -> strike (length ok)
  playWord(dict, s, 'ZZZ');
  eq('two strikes recorded', s.strikes, 2);
  eq('still playing at 2 strikes', s.status, 'playing');
  playWord(dict, s, 'ZZZ');
  eq('third strike loses', s.status, 'lost');
  eq('lose reason strikes', s.loseReason, 'strikes');
  const s3 = createGame(dict, LEVELS[0], 11);
  const before = s3.strikes;
  playWord(dict, s3, 'AB'); // too short: no strike
  eq('too-short costs no strike', s3.strikes, before);
}

// --- Combo chain ------------------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 99);
  s.rack = ['T', 'R', 'A', 'I', 'N', 'S', 'E', 'D', 'O'];
  const r1 = playWord(dict, s, 'TRAIN'); // 5 letters, chain 0 -> x1; bans T
  eq('TRAIN points x1', r1.points, scoreWord({ chain: 0 }, 'TRAIN'));
  eq('chain becomes 1 after 5-letter word', s.chain, 1);
  s.rack = ['S', 'E', 'A', 'S', 'O', 'N', 'R', 'D', 'L'];
  const r2 = playWord(dict, s, 'SEASON'); // 6 letters at x1.5
  check('second long word uses x1.5', r2.multiplier === 1.5, String(r2.multiplier));
  eq('chain becomes 2', s.chain, 2);
  s.rack = ['D', 'O', 'G', 'S', 'E', 'A', 'R', 'L', 'N'];
  playWord(dict, s, 'DOG'); // short word resets chain
  eq('short word resets chain', s.chain, 0);
}

// --- Mercy ------------------------------------------------------------------
{
  // High target so the hint autopilot cannot win before the 5th word earns mercy.
  const marathon = { id: 98, name: 'Marathon', target: 100000, quota: 20, rackSize: 9, minLen: 3, startBanned: [] };
  const s = createGame(dict, marathon, 5);
  for (let i = 0; i < 5; i += 1) {
    const hint = findHint(dict, s);
    check('hint exists during mercy run ' + i, hint !== null);
    playWord(dict, s, hint.word);
  }
  eq('mercy token after 5 words', s.mercyTokens, 1);
  const bannedBefore = s.banned.length;
  const letter = s.banned[0];
  const r = spendMercy(s, letter);
  check('spendMercy ok', r.ok === true);
  eq('letter restored', s.banned.length, bannedBefore - 1);
  eq('token spent', s.mercyTokens, 0);
  eq('spendMercy without token refused', spendMercy(s, s.banned[0] || 'Q').reason, 'no-token');
}

// --- Hint -------------------------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 123);
  const hint = findHint(dict, s);
  check('hint found on fresh rack', hint !== null);
  eq('hint word is playable', validateWord(dict, s, hint.word).reason, 'ok');
  eq('hint points match scoreWord', hint.points, scoreWord(s, hint.word));
  const scoreBefore = s.score;
  const bought = buyHint(dict, s);
  check('buyHint returns a word', bought !== null && bought.word === hint.word);
  eq('hint costs points (floored at 0)', s.score, Math.max(0, scoreBefore - HINT_COST));
  s.score = 100;
  buyHint(dict, s);
  eq('hint deducts 15 from 100', s.score, 85);
}

// --- Undo -------------------------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 77);
  const rackBefore = [...s.rack];
  const hint = findHint(dict, s);
  playWord(dict, s, hint.word);
  check('word played before undo', s.played.length === 1 && s.score > 0);
  const r = undoLastWord(s);
  check('undo ok', r.ok === true);
  eq('undo restores score', s.score, 0);
  eq('undo restores played list', s.played.length, 0);
  eq('undo restores rack', JSON.stringify(s.rack), JSON.stringify(rackBefore));
  eq('undo restores bans', s.banned.length, LEVELS[0].startBanned.length);
  eq('undos decremented', s.undosLeft, 2);
}

// --- Win reachable (autopilot on level 1) -----------------------------------
{
  const s = createGame(dict, LEVELS[0], 20261203);
  let guard = 0;
  while (s.status === 'playing' && guard < 30) {
    const hint = findHint(dict, s);
    if (!hint) break;
    playWord(dict, s, hint.word);
    guard += 1;
  }
  eq('autopilot wins level 1 (shot seed)', s.status, 'won');
  check('final score includes unused-word bonus', s.finalScore >= s.score, s.finalScore + ' vs ' + s.score);
  console.log('      win detail: score ' + s.score + ', final ' + s.finalScore + ', words ' + s.played.length +
    ', banned ' + s.banned.join('') + ', played: ' + s.played.map((p) => p.word + '+' + p.points).join(' '));
}

// --- Lose by quota ----------------------------------------------------------
{
  const tiny = { id: 99, name: 'Tiny', target: 100000, quota: 2, rackSize: 9, minLen: 3, startBanned: [] };
  const s = createGame(dict, tiny, 3);
  playWord(dict, s, findHint(dict, s).word);
  playWord(dict, s, findHint(dict, s).word);
  eq('quota exhausted below target loses', s.status, 'lost');
  eq('lose reason quota', s.loseReason, 'quota');
}

// --- Daily seed determinism -------------------------------------------------
{
  const a = createGame(dict, DAILY_LEVEL, dailySeedFor('2026-12-03'));
  const b = createGame(dict, DAILY_LEVEL, dailySeedFor('2026-12-03'));
  eq('same daily seed -> same rack', JSON.stringify(a.rack), JSON.stringify(b.rack));
  const seqA = [];
  const seqB = [];
  for (let i = 0; i < 4; i += 1) {
    seqA.push(playWord(dict, a, findHint(dict, a).word).word);
    seqB.push(playWord(dict, b, findHint(dict, b).word).word);
  }
  eq('same daily seed -> same 4-word sequence', JSON.stringify(seqA), JSON.stringify(seqB));
  check('different day -> different seed', dailySeedFor('2026-12-03') !== dailySeedFor('2026-12-04'));
}

// --- Rack solvability invariant across seeds and levels ---------------------
{
  let dead = 0;
  let total = 0;
  for (const level of [...LEVELS, DAILY_LEVEL, BLITZ_LEVEL, ENDLESS_LEVEL]) {
    for (let seed = 1; seed <= 30; seed += 1) {
      const s = createGame(dict, level, seed * 7919);
      total += 1;
      const playable = countPlayableWords(dict, s.rack, new Set(s.banned), level.minLen, new Set(), 2);
      if (s.status !== 'playing' || playable < 1) dead += 1;
      // Play up to 6 hint words; the rack must stay playable while the game runs.
      for (let i = 0; i < 6 && s.status === 'playing'; i += 1) {
        const hint = findHint(dict, s);
        if (!hint) { dead += 1; break; }
        playWord(dict, s, hint.word);
      }
    }
  }
  eq('no dead racks across ' + total + ' seeded games', dead, 0);
  console.log('      solvability total: ' + total + ' games');
}

// --- Shuffle keeps the same letters -----------------------------------------
{
  const s = createGame(dict, LEVELS[0], 55);
  const before = [...s.rack].sort().join('');
  shuffleRack(s);
  eq('shuffle preserves letters', [...s.rack].sort().join(''), before);
}

// --- Level data sanity --------------------------------------------------------
{
  check('eight levels defined', LEVELS.length === 8);
  check('targets increase', LEVELS.every((l, i) => i === 0 || l.target > LEVELS[i - 1].target));
  check('level 4 bans E from the start', LEVELS[3].startBanned.includes('E'));
  check('level 6 min length 5', LEVELS[5].minLen === 5);
  check('level 7 bans E and I', LEVELS[6].startBanned.includes('E') && LEVELS[6].startBanned.includes('I'));
  check('level 8 bans E, A and I', ['E', 'A', 'I'].every((c) => LEVELS[7].startBanned.includes(c)));
  check('endless has no target', ENDLESS_LEVEL.target === Infinity);
  const rng = makeRng(1);
  const v = rng.next();
  check('rng in [0,1)', v >= 0 && v < 1);
  check('letter values cover A-Z', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').every((c) => LETTER_VALUES[c] >= 1));
}

// --- v2: Sacrifice Bonus ------------------------------------------------------
{
  eq('sacrificeBonus(QUEST) = 20 (bans Q=10)', sacrificeBonus('QUEST'), 20);
  eq('sacrificeBonus(JAZZ) = 20 (bans Z=10)', sacrificeBonus('JAZZ'), 20);
  eq('sacrificeBonus(FISH) = 8 (bans F=4, first of tie)', sacrificeBonus('FISH'), 8);
  eq('sacrificeBonus(CAT) = 0 (bans C=3 < 4)', sacrificeBonus('CAT'), 0);
  eq('sacrifice threshold is 4', SACRIFICE_MIN_VALUE, 4);
  const s = createGame(dict, LEVELS[0], 7);
  s.rack = ['Q', 'U', 'E', 'S', 'T', 'A', 'B', 'C', 'D'];
  const r = playWord(dict, s, 'QUEST');
  eq('playWord reports sacrifice bonus', r.sacrificeBonus, 20);
  eq('QUEST scores 40 with sacrifice', r.points, 40);
}

// --- v2: Full-Rack bonus ------------------------------------------------------
{
  const nine = dict.list.find((w) => w.length === 9);
  check('dictionary has a 9-letter word for full-rack test', typeof nine === 'string', String(nine));
  const s = createGame(dict, LEVELS[0], 7);
  s.rack = [...nine];
  let base = 0;
  for (const ch of nine) base += LETTER_VALUES[ch];
  const expected = Math.round((base + (9 - 3) * 3) * 1) + sacrificeBonus(nine) + FULL_RACK_BONUS;
  eq('scoreWord(full rack) includes +25', scoreWord(s, nine), expected);
  const r = playWord(dict, s, nine);
  check('full-rack word accepted', r.accepted === true);
  eq('playWord reports full-rack bonus', r.fullRackBonus, FULL_RACK_BONUS);
  eq('full-rack points match', r.points, expected);
  const s2 = createGame(dict, LEVELS[0], 7);
  s2.rack = ['Q', 'U', 'E', 'S', 'T', 'A', 'B', 'C', 'D'];
  eq('short word gets no full-rack bonus', playWord(dict, s2, 'QUEST').fullRackBonus, 0);
}

// --- v2: opening rack guarantee ----------------------------------------------
{
  let okCount = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const s = createGame(dict, LEVELS[0], seed * 31 + 7);
    const hasHigh = s.rack.some((ch) => LETTER_VALUES[ch] >= SACRIFICE_MIN_VALUE);
    if (s.status === 'playing' && longestPlayable(dict, s) >= 6 && hasHigh) okCount += 1;
  }
  eq('L1 opening rack: 6+ word + high tile in 60/60 seeds', okCount, 60);
  let l6Playable = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const s = createGame(dict, LEVELS[5], seed * 31 + 7);
    if (s.status === 'playing' && countPlayableWords(dict, s.rack, new Set(s.banned), 5, new Set(), 2) >= 1) l6Playable += 1;
  }
  eq('L6 opening rack playable in 30/30 seeds', l6Playable, 30);
  eq('longestPlayable is 0 after game over', (() => {
    const s = createGame(dict, LEVELS[0], 3);
    s.status = 'lost';
    return longestPlayable(dict, s);
  })(), 0);
}

// --- v2: Blitz mode -----------------------------------------------------------
{
  const s = createGame(dict, BLITZ_LEVEL, 42);
  s.chain = 1;
  eq('blitz combo x2 at chain 1', comboMultiplier(s), 2);
  s.chain = 3;
  eq('blitz combo caps at x4 (chain 3)', comboMultiplier(s), 4);
  s.chain = 9;
  eq('blitz combo still x4 at chain 9', comboMultiplier(s), 4);
  const marathon = { ...BLITZ_LEVEL, target: 100000, quota: 20 };
  const m = createGame(dict, marathon, 5);
  for (let i = 0; i < 4; i += 1) playWord(dict, m, findHint(dict, m).word);
  eq('blitz mercy after 4 words', m.mercyTokens, 1);
  const b = createGame(dict, BLITZ_LEVEL, 20261203);
  let guard = 0;
  while (b.status === 'playing' && guard < 20) { playWord(dict, b, findHint(dict, b).word); guard += 1; }
  check('blitz autopilot finishes within quota', b.status !== 'playing' && b.played.length <= BLITZ_LEVEL.quota,
    b.status + ' after ' + b.played.length + ' words, score ' + b.score);
  console.log('      blitz detail: ' + b.status + ', score ' + b.score + ', words ' + b.played.length);
}

// --- v2: Daily curses ---------------------------------------------------------
{
  const a = dailyLevelFor('2026-12-03');
  const b = dailyLevelFor('2026-12-03');
  eq('same date -> same curse', a.curse, b.curse);
  const curses = new Set();
  let playableDays = 0;
  for (let d = 1; d <= 28; d += 1) {
    const date = '2026-12-' + String(d).padStart(2, '0');
    const lvl = dailyLevelFor(date);
    curses.add(lvl.curse);
    const s = createGame(dict, lvl, dailySeedFor(date));
    if (s.status === 'playing' && countPlayableWords(dict, s.rack, new Set(s.banned), lvl.minLen, new Set(), 2) >= 1) playableDays += 1;
    if (lvl.curse === 'No E Day') check('No E Day bans E (' + date + ')', lvl.startBanned.includes('E'));
    if (lvl.curse === 'Long Words Day') check('Long Words Day minLen 5 (' + date + ')', lvl.minLen === 5);
  }
  check('at least 3 distinct curses across 28 days', curses.size >= 3, [...curses].join(', '));
  eq('every daily curse game starts playable (28/28)', playableDays, 28);
}

// --- v2: peak chain + undo ----------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 99);
  s.rack = ['T', 'R', 'A', 'I', 'N', 'S', 'E', 'D', 'O'];
  playWord(dict, s, 'TRAIN');
  s.rack = ['S', 'E', 'A', 'S', 'O', 'N', 'R', 'D', 'L'];
  playWord(dict, s, 'SEASON');
  eq('peakChain reaches 2', s.peakChain, 2);
  s.rack = ['D', 'O', 'G', 'S', 'E', 'A', 'R', 'L', 'N'];
  playWord(dict, s, 'DOG');
  eq('chain resets but peakChain stays 2', s.chain + '/' + s.peakChain, '0/2');
  undoLastWord(s);
  eq('undo restores peakChain 2 with chain 2', s.chain + '/' + s.peakChain, '2/2');
}

// --- v2: tutorial steps -------------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 20261203, { tutorial: true });
  eq('tutorial starts at first-word', tutorialStep(s).id, 'first-word');
  const r = playWord(dict, s, findHint(dict, s).word);
  eq('after first word -> see-ban', tutorialStep(s).id, 'see-ban');
  check('see-ban text names the banned letter', tutorialStep(s).text.includes(r.bannedLetter));
  const short = dict.list.find((w) => w.length < 5 && validateWord(dict, s, w).ok);
  check('a short playable word exists for tutorial walk', typeof short === 'string', String(short));
  playWord(dict, s, short);
  eq('after short word -> build-combo', tutorialStep(s).id, 'build-combo');
  let guard = 0;
  while (s.played.length < 5 && s.status === 'playing' && guard < 10) { playWord(dict, s, findHint(dict, s).word); guard += 1; }
  eq('at 5 words -> done', tutorialStep(s).id, 'done');
  const off = createGame(dict, LEVELS[0], 1);
  eq('tutorial off -> null step', tutorialStep(off), null);
}

// --- v2: summary + share text -------------------------------------------------
{
  const s = createGame(dict, LEVELS[0], 20261203);
  let guard = 0;
  while (s.status === 'playing' && guard < 30) { playWord(dict, s, findHint(dict, s).word); guard += 1; }
  const sum = summarizeGame(s);
  eq('summary wordsPlayed matches', sum.wordsPlayed, s.played.length);
  eq('summary bestWord is the max-points word', sum.bestWord.points, Math.max(...s.played.map((p) => p.points)));
  eq('summary longestWord is the longest', sum.longestWord.word.length, Math.max(...s.played.map((p) => p.word.length)));
  eq('ban trail covers every word', sum.banTrail.length, s.played.length);
  eq('ban trail order matches play order', sum.banTrail.map((t) => t.letter).join(''), s.played.map((p) => p.bannedLetter).join(''));
  eq('peak multiplier from peakChain', sum.peakMultiplier, Math.min(3, 1 + 0.5 * s.peakChain));
  check('share text carries final score', sum.shareText.includes(String(sum.finalScore)));
  check('share text carries best word', sum.shareText.includes(sum.bestWord.word));
  check('share text carries banned letters', sum.shareText.includes('Banned:'));
  check('share text carries the hook line', sum.shareText.includes('Every word bans its best letter'));
  console.log('      share text:\n' + sum.shareText.split('\n').map((l) => '      | ' + l).join('\n'));
}

// --- v2: full-game determinism replay -----------------------------------------
{
  const run = () => {
    const s = createGame(dict, LEVELS[2], 777);
    const seq = [];
    for (let i = 0; i < 6 && s.status === 'playing'; i += 1) seq.push(playWord(dict, s, findHint(dict, s).word).word);
    return { seq, score: s.score, rack: [...s.rack], banned: [...s.banned] };
  };
  const r1 = run();
  const r2 = run();
  eq('same seed -> same 6-word replay', JSON.stringify(r1), JSON.stringify(r2));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed === 0 ? 0 : 1;
