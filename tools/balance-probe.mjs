// balance-probe.mjs — measures the difficulty ladder with four bots
// (greedy / mid / casual / helped) over seeded games per level.

import { readFileSync } from 'node:fs';
import { parseDictionary } from '../game/src/dictionary.js';
import { LEVELS } from '../game/src/levels.js';
import { createGame, playWord, rankedWords, bestWord } from '../game/src/ban-engine.js';
import { makeRng } from '../game/src/rack.js';

const dict = parseDictionary(readFileSync(new URL('../game/assets/words.txt', import.meta.url), 'utf8'));

export function playBotGame(level, seed, bot) {
  const state = createGame(dict, level, seed);
  const rng = makeRng(seed * 7919 + 13);
  let turn = 0;
  while (!state.over) {
    turn += 1;
    const ranked = rankedWords(dict, state);
    if (ranked.length === 0) break;
    let pick;
    if (bot === 'greedy') {
      pick = ranked[0].word;
    } else if (bot === 'mid') {
      pick = ranked[Math.floor(rng() * Math.min(5, ranked.length))].word;
    } else if (bot === 'helped' && turn % 3 === 0) {
      pick = bestWord(dict, state).word;
    } else {
      const long = ranked.filter((r) => r.word.length >= 4);
      const pool = long.length ? long : ranked;
      pick = pool[Math.floor(rng() * pool.length)].word;
    }
    const res = playWord(dict, state, pick);
    if (!res.ok) break;
  }
  return state;
}

export function balanceTable(seedsPerCell = 40) {
  const bots = ['greedy', 'mid', 'casual', 'helped'];
  const table = {};
  for (const level of LEVELS) {
    table[level.id] = {};
    for (const bot of bots) {
      let wins = 0;
      for (let s = 0; s < seedsPerCell; s += 1) {
        const end = playBotGame(level, 1000 + level.id * 100 + s, bot);
        if (end.won) wins += 1;
      }
      table[level.id][bot] = Math.round((wins / seedsPerCell) * 100);
    }
  }
  return table;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = Number(process.argv[2] ?? 40);
  const table = balanceTable(seeds);
  console.log(`level | greedy | mid | casual | helped  (${seeds} seeds/cell)`);
  for (const level of LEVELS) {
    const r = table[level.id];
    console.log(`L${level.id} ${level.name} (${level.target}/${level.maxWords}) | ${r.greedy}% | ${r.mid}% | ${r.casual}% | ${r.helped}%`);
  }
}
