// bot-test.mjs — headless verification of every BANWORD rule: bans,
// scoring math, Mercy, undo, free hints, zero-penalty rejects, coach,
// opening guarantees, no-dead-rack sweeps, ladder completion, replays.

import { readFileSync } from 'node:fs';
import { parseDictionary, playableWords, isInDictionary } from '../game/src/dictionary.js';
import { scoreWord, banLetterFor, comboMultiplier, letterValue } from '../game/src/scoring.js';
import { LEVELS, dailyLevel, starsForScore } from '../game/src/levels.js';
import {
  createGame, playWord, previewWord, bestWord, rankedWords, spendMercy,
  undo, coachStep, coachText, hidingCount, finishGame, MERCY_MAX,
} from '../game/src/ban-engine.js';
import { rackIsPlayable, makeRng } from '../game/src/rack.js';
import { playBotGame, balanceTable } from './balance-probe.mjs';

const dict = parseDictionary(readFileSync(new URL('../game/assets/words.txt', import.meta.url), 'utf8'));
let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond) {
  if (cond) { passed += 1; } else { failed += 1; failures.push(name); }
}
function eq(name, got, want) {
  check(`${name} (got ${got}, want ${want})`, got === want);
}

// --- dictionary surface -------------------------------------------------
eq('dictionary holds 8220 words', dict.words.length, 8220);
check('common word accepted', isInDictionary(dict, 'hiring'));
check('nonsense rejected by dictionary', !isInDictionary(dict, 'xqzj'));
check('dictionary words are 3-9 letters', dict.words.every((w) => w.length >= 3 && w.length <= 9));

// --- ban rule: most valuable letter, ties to first appearance -----------
eq('ban picks the 4-point H in hiring', banLetterFor('hiring'), 'h');
eq('ban picks Q in quilt', banLetterFor('quilt'), 'q');
eq('ban tie goes to first appearance (deed)', banLetterFor('deed'), 'd');
eq('ban tie goes to first appearance (noon)', banLetterFor('noon'), 'n');
eq('ban picks Z over A', banLetterFor('zebra'), 'z');

// --- scoring math, hand-computed ----------------------------------------
// hiring: h4+i1+r1+i1+n1+g2 = 10, length 6 bonus 9, chain 1 -> x1 => 19;
// ban h (4 pts) => sacrifice 8. Total 27.
const s1 = scoreWord('hiring', 0, 9);
eq('hiring letter sum', s1.letters, 10);
eq('hiring length bonus', s1.lengthBonus, 9);
eq('hiring base', s1.base, 19);
eq('hiring sacrifice', s1.sacrifice, 8);
eq('hiring total', s1.total, 27);
// cat: c3+a1+t1 = 5, no bonus, no chain, ban c (3 pts, no sacrifice) => 5.
eq('cat total', scoreWord('cat', 0, 9).total, 5);
// planet: p3+l1+a1+n1+e1+t1 = 8, bonus 9, chain 1 x1 => 17, ban p (3) => 17.
eq('planet total', scoreWord('planet', 0, 9).total, 17);
// planet as second 5+ word: chain 2 => x1.5 => round(17*1.5)=26.
eq('planet chained total', scoreWord('planet', 1, 9).total, 26);
// jazz: j8+a1+z10+z10 = 29, bonus 2 => 31, ban z => sacrifice 20 => 51.
eq('jazz total', scoreWord('jazz', 0, 9).total, 51);
// 9-letter full rack: strengths s1+t1+r1+e1+n1+g2+t1+h4+s1 = 13, bonus 27,
// chain 1 => 40, ban h => +8, full-rack +25 => 73.
const sFull = scoreWord('strengths', 0, 9);
eq('strengths full-rack bonus', sFull.fullRack, 25);
eq('strengths total', sFull.total, 73);
eq('combo x1 at chain 1', comboMultiplier(1), 1);
eq('combo x1.5 at chain 2', comboMultiplier(2), 1.5);
eq('combo caps at x3', comboMultiplier(9), 3);
eq('short word breaks chain', scoreWord('cat', 4, 9).chain, 0);
eq('short word scores x1 after chain', scoreWord('cat', 4, 9).mult, 1);

// --- a played word bans, scores, refills --------------------------------
{
  const g = createGame(dict, LEVELS[0], 42);
  const before = g.rack.join('');
  const best = bestWord(dict, g);
  const res = playWord(dict, g, best.word);
  check('best word plays', res.ok);
  eq('score matches preview', g.score, best.total);
  check('ban letter is banned', g.banned.has(best.ban));
  check('rack refilled to 9', g.rack.length === 9);
  check('rack changed after play', g.rack.join('') !== before || g.rebuilds > 0);
  check('banned letter absent from rack', !g.rack.includes(best.ban));
  eq('words played counted', g.wordsPlayed, 1);
}

// --- rejections cost nothing --------------------------------------------
{
  const g = createGame(dict, LEVELS[0], 7);
  const snap = JSON.stringify({ s: g.score, c: g.chain, b: [...g.banned], r: g.rack, w: g.wordsPlayed });
  for (let i = 0; i < 10; i += 1) {
    const res = playWord(dict, g, 'xqzj');
    check(`rejection ${i + 1} refused`, !res.ok);
  }
  const after = JSON.stringify({ s: g.score, c: g.chain, b: [...g.banned], r: g.rack, w: g.wordsPlayed });
  eq('ten rejections change nothing', after, snap);
  check('ten rejections cannot end the game', !g.over);
  check('rejection explains itself', /not in the dictionary/.test(g.lastRejection));
  const short = playWord(dict, g, 'ab');
  check('too-short word refused kindly', !short.ok && /at least 3/.test(short.reason));
}

// --- banned-letter and rack refusals ------------------------------------
{
  const g = createGame(dict, LEVELS[3], 11); // No E!
  const res = playWord(dict, g, 'the');
  check('word with pre-banned E refused', !res.ok && /banned E/.test(res.reason));
  const preview = previewWord(dict, g, 'zzzz');
  check('preview refuses unmakeable word', !preview.ok);
}

// --- free hint is optimal ------------------------------------------------
{
  const g = createGame(dict, LEVELS[0], 99);
  const hint = bestWord(dict, g);
  const ranked = rankedWords(dict, g);
  eq('hint equals top-ranked word', hint.word, ranked[0].word);
  eq('hint total equals top total', hint.total, ranked[0].total);
  const scoreBefore = g.score;
  bestWord(dict, g);
  eq('asking for a hint costs nothing', g.score, scoreBefore);
  check('hiding count matches playable list', hidingCount(dict, g) === ranked.length);
}

// --- Mercy: earn every 5 words, spend restores, refusals ---------------
{
  const g = createGame(dict, LEVELS[0], 5);
  for (let i = 0; i < 5; i += 1) playWord(dict, g, bestWord(dict, g).word);
  eq('mercy earned after 5 words', g.mercy, 1);
  const bannedLetter = [...g.banned][0];
  const spent = spendMercy(dict, g, bannedLetter);
  check('mercy spend succeeds', spent.ok);
  check('letter restored', !g.banned.has(bannedLetter));
  eq('mercy token consumed', g.mercy, 0);
  const broke = spendMercy(dict, g, [...g.banned][0] ?? 'q');
  check('mercy spend refused when empty', !broke.ok);
  const g2 = createGame(dict, LEVELS[0], 6);
  g2.mercy = MERCY_MAX;
  for (let i = 0; i < 5; i += 1) playWord(dict, g2, bestWord(dict, g2).word);
  eq('mercy caps at max', g2.mercy, MERCY_MAX);
}

// --- undo restores everything, three times only --------------------------
{
  const g = createGame(dict, LEVELS[0], 21);
  const rack0 = g.rack.join('');
  const w = bestWord(dict, g).word;
  playWord(dict, g, w);
  const undone = undo(g);
  check('undo succeeds', undone.ok);
  eq('undo restores score', g.score, 0);
  eq('undo restores rack', g.rack.join(''), rack0);
  eq('undo restores words played', g.wordsPlayed, 0);
  check('undo restores bans', g.banned.size === 0);
  playWord(dict, g, bestWord(dict, g).word);
  undo(g);
  playWord(dict, g, bestWord(dict, g).word);
  undo(g);
  playWord(dict, g, bestWord(dict, g).word);
  const fourth = undo(g);
  check('fourth undo refused', !fourth.ok);
}

// --- stars ----------------------------------------------------------------
eq('no star below target', starsForScore(124, 125), 0);
eq('one star at target', starsForScore(125, 125), 1);
eq('two stars at x1.12', starsForScore(140, 125), 2);
eq('three stars at x1.30', starsForScore(163, 125), 3);

// --- coach steps ------------------------------------------------------------
{
  const g = createGame(dict, LEVELS[0], 3);
  eq('coach step 1 at start', coachStep(g, false), 1);
  check('coach step 1 text mentions glowing tiles', /glowing/.test(coachText(1, g)));
  playWord(dict, g, bestWord(dict, g).word);
  eq('coach step 2 after first word', coachStep(g, false), 2);
  check('coach step 2 names the banned letter', /blacked out/.test(coachText(2, g)));
  playWord(dict, g, bestWord(dict, g).word);
  eq('coach step 3 after second word', coachStep(g, false), 3);
  playWord(dict, g, bestWord(dict, g).word);
  eq('coach done after third word', coachStep(g, false), 0);
  eq('coach silent when already done', coachStep(createGame(dict, LEVELS[0], 3), true), 0);
  eq('coach only on level 1', coachStep(createGame(dict, LEVELS[1], 3), false), 0);
}

// --- opening guarantee: 6+ word and a 4+ tile, 60/60 on L1 --------------
{
  let okCount = 0;
  for (let s = 0; s < 60; s += 1) {
    const g = createGame(dict, LEVELS[0], 5000 + s);
    const words = playableWords(dict, g.rack, g.banned, LEVELS[0].minLen);
    const hasLong = words.some((w) => w.length >= 6);
    const hasBig = g.rack.some((ch) => letterValue(ch) >= 4);
    if (hasLong && hasBig) okCount += 1;
  }
  eq('opening guarantee 60/60', okCount, 60);
}

// --- daily determinism -------------------------------------------------------
{
  const d1 = dailyLevel('2026-12-06');
  const d2 = dailyLevel('2026-12-06');
  eq('daily seed deterministic', d1.seed, d2.seed);
  eq('daily curse deterministic', d1.curse, d2.curse);
  const g1 = createGame(dict, d1, d1.seed);
  const g2 = createGame(dict, d2, d2.seed);
  eq('daily rack deterministic', g1.rack.join(''), g2.rack.join(''));
  check('daily has a curse label', typeof d1.curse === 'string' && d1.curse.length > 0);
}

// --- replay determinism ------------------------------------------------------
{
  const run = () => {
    const g = createGame(dict, LEVELS[2], 777);
    const log = [];
    while (!g.over) {
      const w = bestWord(dict, g);
      if (!w) break;
      playWord(dict, g, w.word);
      log.push(`${w.word}:${g.score}:${g.rack.join('')}`);
    }
    return log.join('|');
  };
  eq('same seed replays identically', run(), run());
}

// --- finish / win / lose -----------------------------------------------------
{
  const g = createGame(dict, LEVELS[0], 31);
  g.score = LEVELS[0].target;
  finishGame(g);
  check('reaching target wins', g.won && g.over);
  const g2 = createGame(dict, LEVELS[0], 32);
  finishGame(g2);
  check('scoreless finish loses', !g2.won && g2.stars === 0);
  const late = playWord(dict, g2, 'cat');
  check('no play after game over', !late.ok);
}

// --- whole-set: no dead racks across 150 seeded games -----------------------
{
  let games = 0;
  let dead = 0;
  for (const level of LEVELS) {
    for (let s = 0; s < 25; s += 1) {
      const g = createGame(dict, level, 2000 + level.id * 100 + s);
      games += 1;
      if (!rackIsPlayable(dict, g.rack, g.banned, level.minLen)) dead += 1;
      while (!g.over) {
        const w = bestWord(dict, g);
        if (!w) { dead += 1; break; }
        playWord(dict, g, w.word);
        if (!g.over && !rackIsPlayable(dict, g.rack, g.banned, level.minLen)) dead += 1;
      }
    }
  }
  eq('150 seeded games swept', games, 150);
  eq('zero dead racks in 150 games', dead, 0);
}

// --- whole-set: greedy winnability and ladder completion ---------------------
{
  for (const level of LEVELS) {
    let wins = 0;
    for (let s = 0; s < 40; s += 1) {
      if (playBotGame(level, 1000 + level.id * 100 + s, 'greedy').won) wins += 1;
    }
    check(`greedy wins L${level.id} at >=40% (measured ${wins}/40)`, wins >= 16);
  }
  let ladderClears = 0;
  const ladderRuns = 12;
  for (let r = 0; r < ladderRuns; r += 1) {
    let alive = true;
    for (const level of LEVELS) {
      const end = playBotGame(level, 3000 + r * 50 + level.id, 'greedy');
      if (!end.won) { alive = false; break; }
    }
    if (alive) ladderClears += 1;
  }
  check(`greedy clears full L1->L6 ladder in sequence (${ladderClears}/${ladderRuns})`, ladderClears >= 1);
  console.log(`ladder: greedy full clears ${ladderClears}/${ladderRuns}`);
}

// --- balance gates vs v2 baseline --------------------------------------------
{
  const table = balanceTable(40);
  const v2mid = [20, 13, 20, 3, 0, 0];
  const v2helped = [10, 3, 0, 0, 0, 8];
  check(`mid L1 >= 70% (measured ${table[1].mid}%)`, table[1].mid >= 70);
  check(`helped L1 >= 75% (measured ${table[1].helped}%)`, table[1].helped >= 75);
  LEVELS.forEach((level, i) => {
    check(`mid L${level.id} not weaker than v2 (${table[level.id].mid}% >= ${v2mid[i]}%)`, table[level.id].mid >= v2mid[i]);
    check(`helped L${level.id} not weaker than v2 (${table[level.id].helped}% >= ${v2helped[i]}%)`, table[level.id].helped >= v2helped[i]);
    check(`greedy L${level.id} >= 40% (measured ${table[level.id].greedy}%)`, table[level.id].greedy >= 40);
  });
  console.log('balance:', JSON.stringify(table));
}

// --- hint scan performance -----------------------------------------------------
{
  const g = createGame(dict, LEVELS[0], 1234);
  const t0 = performance.now();
  const N = 200;
  for (let i = 0; i < N; i += 1) bestWord(dict, g);
  const per = (performance.now() - t0) / N;
  console.log(`hint scan: ${per.toFixed(2)} ms per full-dictionary scan`);
  check(`hint scan under 50 ms (measured ${per.toFixed(2)})`, per < 50);
}

console.log(`\nbot-test: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('failures:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
