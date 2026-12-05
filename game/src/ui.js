// ui.js — the censor's office: your best letter, blacked out in front of you.

import { parseDictionary, playableWords } from './dictionary.js';
import { letterValue } from './scoring.js';
import { LEVELS, dailyLevel, todayText, starsForScore } from './levels.js';
import {
  createGame, playWord, previewWord, bestWord, spendMercy, undo,
  coachStep, coachText, hidingCount, finishGame, bannedLettersText,
  shareText, wordsLeft, targetReached,
} from './ban-engine.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
if (SHOT) document.body.classList.add('shot');

let dict = null;
let game = null;
let staged = []; // rack indexes, in tap order
let stagedFromHint = false;
let lastInputAt = Date.now();
let idlePulseWord = null;
let coachDone = false;
let soundOn = true;
let audioCtx = null;

const PROGRESS_KEY = 'banword-progress-v3';
let progress = loadProgress();

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function starsHtml(n) {
  return `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`;
}

function masthead() {
  return `<header class="masthead">
    <h1 class="logo"><span class="ban">BAN</span>WORD</h1>
    <div class="tagline">the dictionary <b>censors you</b> — every word's best letter is redacted forever</div>
    <div class="spacer"></div>
    <button class="ghost" id="sound-btn">${soundOn ? '🔊 sound on' : '🔇 muted'}</button>
    <button class="ghost" id="menu-btn">Levels</button>
  </header>`;
}

function miniTiles(word, doomedIndex = -1, redactedIndex = -1) {
  return `<span class="mini-tiles">${[...word].map((ch, i) => {
    const cls = i === redactedIndex ? 'mini-tile redacted' : i === doomedIndex ? 'mini-tile doomed' : 'mini-tile';
    return `<span class="${cls}">${ch.toUpperCase()}<sub>${letterValue(ch)}</sub></span>`;
  }).join('')}</span>`;
}

// The twist in three pictures: play HIRING, H is blacked out, H is gone.
function demoStrip() {
  return `<div class="demo-strip" aria-label="How BANWORD works">
    <div class="demo-step">${miniTiles('hiring', 0)}<div class="cap">1 · play HIRING — the red tile is its best letter</div></div>
    <div class="demo-arrow">→</div>
    <div class="demo-step">${miniTiles('hiring', -1, 0)}<div class="cap">2 · the dictionary blacks out H</div></div>
    <div class="demo-arrow">→</div>
    <div class="demo-step">${miniTiles('iring')}<div class="cap">3 · no H, ever again. Score before your alphabet runs out!</div></div>
  </div>`;
}

function levelCard(level) {
  const locked = level.id > progress.unlocked;
  const stars = progress.stars[level.id] ?? 0;
  const pre = level.preBan.length ? ` · ${level.preBan.map((c) => c.toUpperCase()).join(', ')} pre-banned` : '';
  const min = level.minLen > 3 ? ` · ${level.minLen}+ letters` : '';
  return `<button class="level-card ${locked ? 'locked' : ''}" data-level="${level.id}" ${locked ? 'disabled' : ''}>
    <div class="lv-name">${level.id}. ${esc(level.name)}</div>
    <div class="lv-meta">target ${level.target} · ${level.maxWords} words${min}${pre}</div>
    <div>${locked ? `🔒 finish level ${level.id - 1} first` : starsHtml(stars)}</div>
  </button>`;
}

function renderStart() {
  game = null;
  const daily = dailyLevel(todayText());
  const dailyDone = progress.dailyDone === todayText();
  app.innerHTML = `${masthead()}
    ${demoStrip()}
    <h2 style="margin:6px 0">Pick a level</h2>
    <div class="ladder">${LEVELS.map(levelCard).join('')}</div>
    <div class="ladder">
      <button class="level-card daily-card" id="daily-btn">
        <div class="lv-name">🗞 Daily Ban — ${esc(daily.curse)}</div>
        <div class="lv-meta">today's curse: ${esc(daily.curse)} · target ${daily.target} · ${daily.maxWords} words${dailyDone ? ' · done today ✓' : ''}</div>
        <div>${dailyDone ? starsHtml(progress.stars.daily ?? 0) : 'one shared puzzle, same for everyone today'}</div>
      </button>
    </div>
    <ul class="rules">
      <li><b>Build words</b> from your letter rack. The glowing red tile is the letter your word will sacrifice — you always see the cost before you commit.</li>
      <li><b>Every word bans its best letter forever.</b> Banning a 4+ point letter pays a Sacrifice Bonus; using the whole rack pays +25; 5+ letter streaks build a combo up to x3.</li>
      <li><b>Reach the target before your words run out.</b> Wrong guesses cost nothing. “Show a word” is free. Every 5 words earns Mercy to restore a banned letter; you get 3 undos.</li>
    </ul>
    <p class="controls-line">Controls: click tiles or type letters · Enter plays · Backspace removes · Esc clears · click a blacked-out letter to spend Mercy.</p>`;
  bindChrome();
  app.querySelectorAll('[data-level]').forEach((el) => {
    el.addEventListener('click', () => startLevel(LEVELS[Number(el.dataset.level) - 1], (Date.now() % 100000) + Number(el.dataset.level) * 131));
  });
  document.getElementById('daily-btn').addEventListener('click', () => startLevel(daily, daily.seed));
}

function bindChrome() {
  const sound = document.getElementById('sound-btn');
  if (sound) sound.addEventListener('click', () => { soundOn = !soundOn; render(); });
  const menu = document.getElementById('menu-btn');
  if (menu) menu.addEventListener('click', renderStart);
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fresh start */ }
  return { unlocked: 1, stars: {}, dailyDone: '', coachDone: false };
}

function saveProgress() {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch { /* private mode */ }
}

function beep(freq, dur = 0.09, type = 'sine', gain = 0.05) {
  if (!soundOn) return;
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.value = gain;
    osc.connect(g).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch { /* sound is optional */ }
}

function startLevel(level, seed) {
  game = createGame(dict, level, seed);
  staged = [];
  stagedFromHint = false;
  idlePulseWord = null;
  lastInputAt = Date.now();
  coachDone = progress.coachDone;
  render();
}

function stagedWord() {
  return staged.map((i) => game.rack[i]).join('');
}

function coachGlowIndexes() {
  if (!game || coachStep(game, coachDone) !== 1) return new Set();
  const words = playableWords(dict, game.rack, game.banned, game.level.minLen)
    .filter((w) => w.length >= 6)
    .sort((a, b) => b.length - a.length);
  if (!words.length) return new Set();
  const need = [...words[0]];
  const idx = new Set();
  game.rack.forEach((ch, i) => {
    const k = need.indexOf(ch);
    if (k >= 0) { idx.add(i); need.splice(k, 1); }
  });
  return idx;
}

function idlePulseIndexes() {
  if (!idlePulseWord || staged.length) return new Set();
  const need = [...idlePulseWord];
  const idx = new Set();
  game.rack.forEach((ch, i) => {
    const k = need.indexOf(ch);
    if (k >= 0) { idx.add(i); need.splice(k, 1); }
  });
  return idx;
}

function previewHtml() {
  const w = stagedWord();
  if (!w) return `<span class="bad">Tap tiles to build a word — the red tile is the letter it will ban.</span>`;
  const p = previewWord(dict, game, w);
  if (!p.ok) return `<span class="bad">${esc(p.reason)}</span>`;
  const parts = [`<span>+${p.total} pts</span>`, `<span class="ban-note">→ bans ${p.ban.toUpperCase()}!</span>`];
  if (p.mult > 1) parts.push(`<span class="bonus">combo x${p.mult}</span>`);
  if (p.sacrifice) parts.push(`<span class="bonus">Sacrifice +${p.sacrifice}</span>`);
  if (p.fullRack) parts.push(`<span class="bonus">Full-Rack +${p.fullRack}</span>`);
  return parts.join(' · ');
}

function alphabetHtml() {
  const cells = [];
  for (let i = 0; i < 26; i += 1) {
    const ch = String.fromCharCode(97 + i);
    const banned = game.banned.has(ch);
    const restorable = banned && game.mercy > 0 && !game.over;
    cells.push(`<div class="alpha-cell ${banned ? 'banned' : ''} ${restorable ? 'restorable' : ''}" data-alpha="${ch}" title="${banned ? (restorable ? 'Click to restore with Mercy' : 'Banned') : ''}">${ch.toUpperCase()}<small>${letterValue(ch)} pt</small></div>`);
  }
  return `<div class="panel"><h3>The alphabet — under review</h3>
    <div class="alphabet">${cells.join('')}</div>
    <div class="dict-line">${esc(bannedLettersText(game)).replace(/banned:/, '<b>banned:</b>')}</div>
    ${game.mercy > 0 ? `<div class="dict-line">You hold ${game.mercy} Mercy — click a blacked-out letter to restore it.</div>` : ''}
  </div>`;
}

function graveyardHtml() {
  if (!game.banTrail.length) return '';
  const tombs = game.banTrail.map((t) => `<div class="tomb ${t.word ? '' : 'pre'}">
    <div class="t-letter">${t.letter.toUpperCase()}</div>
    <div class="t-word">${t.word ? esc(t.word) : 'pre-banned'}</div></div>`).join('');
  return `<div class="panel"><h3>Letter graveyard</h3><div class="graveyard">${tombs}</div></div>`;
}

function trailHtml() {
  if (!game.history.length) return '';
  const items = game.history.map((h) => `<span class="played">${esc(h.word.toUpperCase())} <span class="pts">+${h.total}</span> <b>✕${h.ban.toUpperCase()}</b></span>`).join(' ');
  return `<div class="panel"><h3>Words played — and what they cost</h3><div class="trail">${items}</div></div>`;
}

function comboHtml() {
  const pips = [1, 1.5, 2, 2.5, 3].map((m, i) => `<span class="${game.chain > i ? 'on' : ''}"></span>`).join('');
  const mult = game.chain > 0 ? `x${Math.min(3, 1 + 0.5 * (game.chain - 1))}` : 'x1';
  return `<div class="combo-row">
    <span>Combo <span class="combo-pips">${pips}</span> <b>${mult}</b> (5+ letter streaks)</span>
    <span class="mercy-tokens">Mercy: ${'✚'.repeat(game.mercy)}${'·'.repeat(2 - game.mercy)} (earn 1 every 5 words)</span>
    <span>Undos left: ${game.undosLeft}</span>
  </div>`;
}

function renderGame() {
  const level = game.level;
  const pct = Math.min(100, Math.round((game.score / level.target) * 100));
  const w = stagedWord();
  const preview = w ? previewWord(dict, game, w) : null;
  const banIdx = preview?.ok ? staged[w.indexOf(preview.ban)] : -1;
  const glow = coachGlowIndexes();
  const pulse = idlePulseIndexes();
  const step = coachStep(game, coachDone);
  const hiding = hidingCount(dict, game);

  const trayTiles = staged.length
    ? staged.map((rackIdx, pos) => {
        const ch = game.rack[rackIdx];
        const cls = rackIdx === banIdx ? 'tile staged-ban' : 'tile';
        return `<button class="${cls}" data-unstage="${pos}"><span class="letter">${ch.toUpperCase()}</span><span class="pts">${letterValue(ch)} pt${rackIdx === banIdx ? ' · BANNED' : ''}</span></button>`;
      }).join('')
    : `<span class="empty-hint">your word appears here — the red tile is the letter it sacrifices</span>`;

  const rackTiles = game.rack.map((ch, i) => {
    const used = staged.includes(i);
    const cls = ['tile', used ? 'used' : '', glow.has(i) ? 'glow' : '', pulse.has(i) ? 'pulse' : ''].join(' ');
    return `<button class="${cls}" data-tile="${i}" ${used ? 'disabled' : ''}><span class="letter">${ch.toUpperCase()}</span><span class="pts">${letterValue(ch)} pt</span></button>`;
  }).join('');

  app.innerHTML = `${masthead()}
    ${level.curse ? `<div class="curse-banner">🗞 <b>Daily Ban — ${esc(level.curse)}</b> · today's curse is in force for every player</div>` : ''}
    <div class="game-grid">
      <section>
        <div class="scorebar">
          <span class="level-title">${level.id === 'daily' ? esc(level.name) : `Level ${level.id} · ${esc(level.name)}`}</span>
          <span class="score-num">${game.score}<small> / ${level.target} pts</small></span>
          <div class="progress"><div style="width:${pct}%"></div></div>
          <span class="words-left">${wordsLeft(game)} words left</span>
        </div>
        ${step ? `<div class="coach">${esc(coachText(step, game))}</div>` : ''}
        <div class="tray" id="tray">${trayTiles}</div>
        <div class="preview-line" id="preview">${previewHtml()}</div>
        <div class="rack" id="rack">${rackTiles}</div>
        ${comboHtml()}
        <div class="actions">
          <button class="act primary" id="play-btn" ${preview?.ok ? '' : 'disabled'}>Play word${preview?.ok ? ` (+${preview.total})` : ''}</button>
          <button class="act" id="hint-btn">Show a word (free)</button>
          <button class="act" id="clear-btn">Clear</button>
          <button class="act" id="undo-btn" ${game.undosLeft > 0 && game.history.length ? '' : 'disabled'}>Undo (${game.undosLeft})</button>
          ${targetReached(game) && !game.over ? '<button class="act" id="finish-btn">Bank it — finish level</button>' : ''}
        </div>
        <div class="hiding-line">${hiding} word${hiding === 1 ? '' : 's'} hiding in this rack · wrong guesses cost nothing</div>
      </section>
      <aside>
        ${alphabetHtml()}
        ${graveyardHtml()}
        ${trailHtml()}
      </aside>
    </div>
    <div class="panel rules-panel">
      <h3>How BANWORD works</h3>
      <ol>
        <li><b>Build a word</b> from the rack. The red tile is its best letter — the one it will sacrifice. Points = (letters + length bonus) × combo.</li>
        <li><b>Play it, and that letter is banned forever.</b> Banning a 4+ point letter pays a Sacrifice Bonus (2× its value); using all 9 tiles pays +25; 5+ letter streaks raise the combo to x3.</li>
        <li><b>Reach ${level.target} pts in ${level.maxWords} words.</b> Wrong guesses cost nothing, “Show a word” is free, every 5 words earns Mercy to restore a letter, and you hold 3 undos.</li>
      </ol>
    </div>
    ${game.over ? settlementHtml() : ''}`;
  bindChrome();
  bindGame();
}

function settlementHtml() {
  const stars = game.stars ?? starsForScore(game.score, game.level.target);
  const best = game.history.reduce((a, h) => (h.total > (a?.total ?? -1) ? h : a), null);
  const next = LEVELS.find((l) => l.id === game.level.id + 1);
  return `<div class="overlay"><div class="settlement">
    <div class="stamp">${game.won ? 'APPROVED' : 'REJECTED'}</div>
    <h2>${game.won ? 'The dictionary yields!' : 'Out of words'}</h2>
    <div class="big-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
    <div class="final-score">${game.score} / ${game.level.target} pts</div>
    <p>${game.won ? `You reached the target with ${game.banned.size} letters redacted.` : `The target survived — ${game.level.target - game.score} pts short. The dictionary keeps its letters… this time.`}</p>
    ${best ? `<p>Best word: <b>${esc(best.word.toUpperCase())}</b> (+${best.total}, banned ${best.ban.toUpperCase()}) · peak combo x${Math.min(3, 1 + 0.5 * Math.max(0, game.peakChain - 1))}</p>` : ''}
    ${trailHtml()}
    <div class="share-box" id="share-text">${esc(shareText(game))}</div>
    <div class="row">
      <button class="act" id="copy-btn">Copy share text</button>
      <button class="act" id="replay-btn">Play again</button>
      ${game.won && next ? `<button class="act primary" id="next-btn">Next: ${esc(next.name)}</button>` : ''}
      <button class="act" id="levels-btn">Levels</button>
    </div>
  </div></div>`;
}

function render() {
  if (game) renderGame();
  else renderStart();
}

function touch() {
  lastInputAt = Date.now();
  if (idlePulseWord) { idlePulseWord = null; }
}

function stageTile(i) {
  if (!game || game.over || staged.includes(i)) return;
  staged.push(i);
  stagedFromHint = false;
  touch();
  beep(520 + staged.length * 30, 0.05);
  render();
}

function unstage(pos) {
  staged.splice(pos, 1);
  touch();
  render();
}

function stageWord(word) {
  // Stage in word order: for each letter, take the first unused rack
  // tile holding it, so the tray spells the word itself.
  const idx = [];
  for (const ch of word) {
    const i = game.rack.findIndex((c, k) => c === ch && !idx.includes(k));
    if (i >= 0) idx.push(i);
  }
  staged = idx;
}

function popText(text) {
  const tray = document.getElementById('tray');
  if (!tray) return;
  const el = document.createElement('div');
  el.className = 'float-pop';
  el.textContent = text;
  const r = tray.getBoundingClientRect();
  el.style.left = `${r.left + 40}px`;
  el.style.top = `${r.top - 6}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

function onGameOver() {
  const level = game.level;
  if (level.id === 'daily') {
    progress.dailyDone = todayText();
    progress.stars.daily = Math.max(progress.stars.daily ?? 0, game.stars ?? 0);
  } else if (game.won) {
    progress.stars[level.id] = Math.max(progress.stars[level.id] ?? 0, game.stars ?? 0);
    progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, level.id + 1));
  }
  if (level.id === 1 && game.wordsPlayed >= 3) progress.coachDone = true;
  saveProgress();
  beep(game.won ? 880 : 220, 0.25, 'triangle', 0.08);
}

function doPlay() {
  if (!game || game.over) return;
  const w = stagedWord();
  const res = playWord(dict, game, w);
  if (!res.ok) {
    render();
    const tray = document.getElementById('tray');
    if (tray) tray.classList.add('shake');
    beep(160, 0.12, 'sawtooth', 0.04);
    return;
  }
  staged = [];
  stagedFromHint = false;
  touch();
  render();
  popText(`+${res.total} → ${res.ban.toUpperCase()} BANNED`);
  beep(660, 0.09);
  setTimeout(() => beep(330, 0.14, 'square', 0.05), 90);
  if (game.over) onGameOver();
  render();
}

function bindGame() {
  app.querySelectorAll('[data-tile]').forEach((el) => el.addEventListener('click', () => stageTile(Number(el.dataset.tile))));
  app.querySelectorAll('[data-unstage]').forEach((el) => el.addEventListener('click', () => unstage(Number(el.dataset.unstage))));
  app.querySelectorAll('[data-alpha]').forEach((el) => el.addEventListener('click', () => {
    const res = spendMercy(dict, game, el.dataset.alpha);
    if (res.ok) { beep(990, 0.12, 'triangle'); touch(); render(); }
  }));
  const play = document.getElementById('play-btn');
  if (play) play.addEventListener('click', doPlay);
  const clear = document.getElementById('clear-btn');
  if (clear) clear.addEventListener('click', () => { staged = []; touch(); render(); });
  const hint = document.getElementById('hint-btn');
  if (hint) hint.addEventListener('click', () => {
    const best = bestWord(dict, game);
    if (best) { stageWord(best.word); stagedFromHint = true; touch(); render(); }
  });
  const undoBtn = document.getElementById('undo-btn');
  if (undoBtn) undoBtn.addEventListener('click', () => {
    const res = undo(game);
    if (res.ok) { staged = []; touch(); render(); }
  });
  const finish = document.getElementById('finish-btn');
  if (finish) finish.addEventListener('click', () => { finishGame(game); onGameOver(); render(); });
  const copy = document.getElementById('copy-btn');
  if (copy) copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(shareText(game)); copy.textContent = 'Copied!'; } catch { copy.textContent = 'Select the text above'; }
  });
  const replay = document.getElementById('replay-btn');
  if (replay) replay.addEventListener('click', () => startLevel(game.level, (Date.now() % 100000) + 7));
  const next = document.getElementById('next-btn');
  if (next) next.addEventListener('click', () => {
    const n = LEVELS.find((l) => l.id === game.level.id + 1);
    if (n) startLevel(n, (Date.now() % 100000) + n.id * 131);
  });
  const levels = document.getElementById('levels-btn');
  if (levels) levels.addEventListener('click', renderStart);
}

document.addEventListener('keydown', (e) => {
  if (!game || game.over) return;
  if (e.key === 'Enter') { doPlay(); return; }
  if (e.key === 'Escape') { staged = []; render(); return; }
  if (e.key === 'Backspace') { staged.pop(); render(); return; }
  const ch = e.key.toLowerCase();
  if (/^[a-z]$/.test(ch)) {
    const i = game.rack.findIndex((c, idx) => c === ch && !staged.includes(idx));
    if (i >= 0) stageTile(i);
  }
});

// Idle nudge: after 8 quiet seconds, pulse a good word's tiles.
setInterval(() => {
  if (!game || game.over || staged.length) return;
  if (Date.now() - lastInputAt < 8000) return;
  const best = bestWord(dict, game);
  if (best && best.word !== idlePulseWord) {
    idlePulseWord = best.word;
    render();
  }
}, 1000);

// --- screenshot scenes: seeded autopilot playing the real rules ---------

function isVowel(ch) { return 'aeiou'.includes(ch); }

function stageDramaticWord() {
  const words = playableWords(dict, game.rack, game.banned, game.level.minLen);
  let best = null;
  for (const w of words) {
    const p = previewWord(dict, game, w);
    if (!p.ok) continue;
    const dramatic = isVowel(p.ban) || letterValue(p.ban) >= 4;
    if (dramatic && (!best || p.total > best.total)) best = p;
  }
  if (!best) best = bestWord(dict, game);
  if (best) stageWord(best.word);
  return best;
}

function shotCover() {
  // Mid-game crisis: score chasing, 3+ letters redacted, combo live,
  // and a staged word about to ban a vowel or a 4+ point letter.
  for (let seed = 1; seed < 800; seed += 1) {
    game = createGame(dict, LEVELS[0], seed);
    let guard = 0;
    while (game.banned.size < 4 && !game.over && guard < 9) {
      const w = bestWord(dict, game);
      if (!w) break;
      playWord(dict, game, w.word);
      guard += 1;
    }
    if (game.over || game.banned.size < 3) continue;
    // Build a live combo with one more 5+ word if possible.
    if (game.chain < 2) {
      const long = playableWords(dict, game.rack, game.banned, game.level.minLen)
        .map((w) => previewWord(dict, game, w))
        .filter((p) => p.ok && p.word.length >= 5)
        .sort((a, b) => b.total - a.total)[0];
      if (long) playWord(dict, game, long.word);
    }
    if (game.over || game.chain < 2 || game.banned.size < 3) continue;
    if (game.score >= game.level.target) continue; // still chasing
    const stagedBest = stageDramaticWord();
    if (!stagedBest) continue;
    if (!(isVowel(stagedBest.ban) || letterValue(stagedBest.ban) >= 4)) continue;
    coachDone = true;
    render();
    return;
  }
  game = createGame(dict, LEVELS[0], 1);
  stageDramaticWord();
  render();
}

function shotWin() {
  // Stage the strongest settlement we can find: 3 stars and a live-feeling
  // combo story (peak chain 5 = x3), falling back to the best 3-star win.
  let best = null;
  for (let seed = 1; seed < 800; seed += 1) {
    game = createGame(dict, LEVELS[1], seed);
    while (!game.over) {
      const w = bestWord(dict, game);
      if (!w) break;
      playWord(dict, game, w.word);
    }
    if (game.won && game.stars === 3) {
      if (!best || game.peakChain > best.peakChain
        || (game.peakChain === best.peakChain && game.score > best.score)) best = game;
      if (game.peakChain >= 5) break;
    }
  }
  if (best) game = best;
  coachDone = true;
  render();
}

function shotDaily() {
  const daily = dailyLevel('2026-12-06');
  for (let seed = daily.seed; seed < daily.seed + 400; seed += 1) {
    game = createGame(dict, daily, seed);
    for (let i = 0; i < 3 && !game.over; i += 1) {
      const w = bestWord(dict, game);
      if (!w) break;
      playWord(dict, game, w.word);
    }
    if (game.over || game.banned.size < 2) continue;
    const stagedBest = stageDramaticWord();
    if (!stagedBest) continue;
    coachDone = true;
    render();
    return;
  }
  render();
}

function shotLadder() {
  progress = { unlocked: 5, stars: { 1: 3, 2: 2, 3: 2, 4: 1, daily: 3 }, dailyDone: todayText(), coachDone: true };
  renderStart();
}

async function boot() {
  const text = await (await fetch('assets/words.txt')).text();
  dict = parseDictionary(text);
  if (SHOT === 'cover') shotCover();
  else if (SHOT === 'win') shotWin();
  else if (SHOT === 'daily') shotDaily();
  else if (SHOT === 'ladder') shotLadder();
  else renderStart();
  document.title = 'BANWORD ready';
}

boot();
