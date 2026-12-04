// BANWORD balance probe: three bot policies play every level across fixed seeds.
// Usage: node tools/balance-probe.mjs [logicPath] [seeds]
//   greedy = always plays the hint word (max immediate points) — the skill ceiling.
//   mid    = picks uniformly among the top-5 scoring playable words — a decent player.
//   casual = picks a uniformly random playable word — a first-time judge poking around.
// Prints win rate, average words used in wins, and average final score per level/bot.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const logicPath = process.argv[2] ? resolve(process.argv[2]) : join(here, '..', 'game', 'src', 'logic.js');
const SEEDS = parseInt(process.argv[3] || '30', 10);
const L = await import(pathToFileURL(logicPath).href);

const wordsText = readFileSync(join(here, '..', 'game', 'assets', 'words.txt'), 'utf8');
const dict = L.makeDictionary(wordsText.split(/\s+/).filter(Boolean));

function playableWords(state) {
  const out = [];
  for (const w of dict.list) {
    if (w.length < state.level.minLen || w.length > state.rack.length) continue;
    if (L.validateWord(dict, state, w).ok) out.push(w);
  }
  return out;
}

function playGame(level, seed, policy) {
  const state = L.createGame(dict, level, seed);
  const botRng = L.makeRng(seed ^ 0x9e3779b9);
  let guard = 0;
  while (state.status === 'playing' && guard < 60) {
    guard += 1;
    let word = null;
    if (policy === 'greedy') {
      const hint = L.findHint(dict, state);
      word = hint ? hint.word : null;
    } else {
      const options = playableWords(state);
      if (options.length === 0) break;
      if (policy === 'casual') {
        word = options[botRng.int(options.length)];
      } else { // mid: top-5 by points
        const scored = options.map((w) => ({ w, p: L.scoreWord(state, w) })).sort((a, b) => b.p - a.p).slice(0, 5);
        word = scored[botRng.int(scored.length)].w;
      }
    }
    if (!word) break;
    L.playWord(dict, state, word);
  }
  return state;
}

const levels = [...L.LEVELS];
if (L.BLITZ_LEVEL) levels.push(L.BLITZ_LEVEL);
console.log('logic: ' + logicPath + ' · seeds per cell: ' + SEEDS);
console.log('level | target quota | greedy win% avgWords avgFinal | mid win% | casual win%');
for (const level of levels) {
  const row = { name: level.name, target: level.target, quota: level.quota };
  for (const policy of ['greedy', 'mid', 'casual']) {
    let wins = 0; let winWords = 0; let finalSum = 0;
    for (let s = 1; s <= SEEDS; s += 1) {
      const st = playGame(level, s * 104729 + 17, policy);
      if (st.status === 'won') { wins += 1; winWords += st.played.length; }
      finalSum += st.finalScore ?? st.score;
    }
    row[policy] = {
      winPct: Math.round((wins / SEEDS) * 100),
      avgWinWords: wins ? (winWords / wins).toFixed(1) : '-',
      avgFinal: Math.round(finalSum / SEEDS),
    };
  }
  console.log(
    row.name.padEnd(16) + ' | ' + String(row.target).padStart(4) + ' ' + String(row.quota).padStart(2) +
    ' | ' + String(row.greedy.winPct).padStart(3) + '% ' + String(row.greedy.avgWinWords).padStart(4) + ' ' + String(row.greedy.avgFinal).padStart(4) +
    ' | ' + String(row.mid.winPct).padStart(3) + '% | ' + String(row.casual.winPct).padStart(3) + '%'
  );
}
