// BANWORD interface: renders the pure logic from logic.js, handles keyboard/mouse,
// plays WebAudio feedback, and stages the deterministic ?shot= scenes used for screenshots.
import {
  LEVELS, DAILY_LEVEL, ENDLESS_LEVEL, LETTER_VALUES, HINT_COST,
  makeDictionary, createGame, validateWord, playWord, previewBan, scoreWord,
  comboMultiplier, findHint, buyHint, spendMercy, undoLastWord, shuffleRack, dailySeedFor,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SHOT_SEED = 20261203;

// Used only if assets/words.txt cannot be fetched (e.g. opened as a bare file).
const FALLBACK_WORDS = ('time year people way day man thing woman life child world school state family student group country problem hand part place case week company system program question work government number night point home water room mother area money story fact month lot right study book eye job word business issue side kind head house service friend father power hour game line end member law car city name team minute idea body back parent face others level office door health person art war history party result change morning reason research girl boy moment air teacher force education love human nature light music paper space letter answer sound table water early river earth letter word play game score point letter banword quest quiz jazz zigzag vortex wizard jungle kingdom puzzle oxygen pyramid rhythm sphinx voyage zephyr quartz jigsaw kayak fjord glyph waltz boxer jump quick brown fox lazy dog pack my box with five dozen liquor jugs').split(' ');

let dict = null;
let state = null;
let input = '';
let feedback = { kind: 'info', text: '' };
let audioCtx = null;

function beep(freq, dur, type = 'sine', gain = 0.08, when = 0) {
  if (SHOT) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + when;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch (e) { /* sound is decoration; never break the game for it */ }
}
const sfx = {
  type: () => beep(660, 0.05, 'square', 0.03),
  accept: () => { beep(523, 0.12); beep(784, 0.16, 'sine', 0.08, 0.07); },
  ban: () => beep(140, 0.25, 'sawtooth', 0.07, 0.12),
  reject: () => beep(180, 0.2, 'square', 0.06),
  win: () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.22, 'sine', 0.09, i * 0.11)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => beep(f, 0.25, 'sine', 0.09, i * 0.12)),
  mercy: () => beep(880, 0.18, 'triangle', 0.09),
};

function todayString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function unlockedLevel() {
  try { return Math.max(1, parseInt(localStorage.getItem('banword-unlocked') || '1', 10) || 1); }
  catch (e) { return 1; }
}
function unlockLevel(n) {
  try { if (n > unlockedLevel()) localStorage.setItem('banword-unlocked', String(n)); } catch (e) { /* private mode */ }
}

function newGame(level, seed) {
  state = createGame(dict, level, seed);
  input = '';
  const targetText = level.target === Infinity ? 'score as much as you can' : 'reach ' + level.target + ' points';
  feedback = {
    kind: 'info',
    text: level.name + ': ' + targetText + (level.quota === Infinity ? '.' : ' in ' + level.quota + ' words.') +
      (level.startBanned.length ? ' Already banned: ' + level.startBanned.join(', ') + '.' : ''),
  };
  render();
}

function reasonText(verdict) {
  switch (verdict.reason) {
    case 'too-short': return 'Too short — words need at least ' + state.level.minLen + ' letters. (No strike.)';
    case 'banned-letter': return '✕ ' + verdict.letter + ' is BANNED! That word is illegal. Strike ' + state.strikes + '/3.';
    case 'not-in-rack': return '✕ Those letters are not in your rack. Strike ' + state.strikes + '/3.';
    case 'not-a-word': return '✕ “' + verdict.word + '” is not in the dictionary. Strike ' + state.strikes + '/3.';
    case 'already-played': return '✕ You already played ' + verdict.word + '. Strike ' + state.strikes + '/3.';
    default: return '✕ Rejected.';
  }
}

function submitWord() {
  if (!state || state.status !== 'playing' || input.length === 0) return;
  const result = playWord(dict, state, input);
  if (result.accepted) {
    input = '';
    feedback = {
      kind: 'good',
      text: '✓ ' + result.word + ' +' + result.points + ' pts' +
        (result.multiplier > 1 ? ' (combo x' + result.multiplier + ')' : '') +
        ' — ' + result.bannedLetter + ' is now BANNED!',
    };
    sfx.accept(); sfx.ban();
    if (state.status === 'won') { sfx.win(); if (typeof state.level.id === 'number') unlockLevel(state.level.id + 1); }
    if (state.status === 'lost') sfx.lose();
  } else {
    feedback = { kind: 'bad', text: reasonText(result) };
    sfx.reject();
    if (state.status === 'lost') sfx.lose();
  }
  render();
}

function render() {
  if (!state) return;
  const level = state.level;
  // Modes
  const modes = $('modes');
  modes.innerHTML = '';
  const addMode = (label, lvl, seedFn, locked) => {
    const b = document.createElement('button');
    b.className = 'modeBtn' + (state.level.id === lvl.id ? ' on' : '') + (locked ? ' locked' : '');
    b.textContent = label;
    b.title = locked ? 'Finish the previous level to unlock' : lvl.name;
    b.onclick = () => { if (!locked) newGame(lvl, seedFn()); };
    modes.appendChild(b);
  };
  LEVELS.forEach((lvl) => addMode('L' + lvl.id, lvl, () => (Date.now() % 2147483647), lvl.id > unlockedLevel() && !SHOT));
  addMode('Daily', DAILY_LEVEL, () => dailySeedFor(todayString()), false);
  addMode('Endless', ENDLESS_LEVEL, () => (Date.now() % 2147483647), false);

  // Score
  const targetText = level.target === Infinity ? '∞' : level.target;
  $('scoreLine').innerHTML = state.score + ' <small>/ ' + targetText + ' · ' + level.name + '</small>';
  $('progressFill').style.width = (level.target === Infinity ? 100 : Math.min(100, (state.score / level.target) * 100)) + '%';
  $('levelInfo').textContent = 'Level: ' + level.name + ' · target ' + targetText +
    ' · ' + (level.quota === Infinity ? 'unlimited words' : level.quota + ' words') +
    ' · min ' + level.minLen + ' letters · rack of ' + level.rackSize + '.';

  // Current word + previews
  const cw = $('currentWord');
  cw.innerHTML = '';
  const ban = input.length ? previewBan(input) : null;
  let banMarked = false;
  const slots = Math.max(input.length, level.minLen);
  for (let i = 0; i < slots; i += 1) {
    const d = document.createElement('div');
    if (i < input.length) {
      const ch = input[i];
      const isBan = ch === ban && !banMarked;
      if (isBan) banMarked = true;
      d.className = 'wTile' + (isBan ? ' willBan' : '');
      d.innerHTML = ch + '<small>' + LETTER_VALUES[ch] + '</small>';
    } else {
      d.className = 'wTile empty';
    }
    cw.appendChild(d);
  }
  if (input.length) {
    const verdict = validateWord(dict, state, input);
    if (verdict.ok) {
      $('banPreview').textContent = '→ bans ' + ban + '!';
      $('pointsPreview').textContent = '+' + scoreWord(state, input) + ' pts';
    } else if (verdict.reason === 'banned-letter') {
      $('banPreview').textContent = verdict.letter + ' is banned!';
      $('pointsPreview').textContent = '';
    } else if (verdict.reason === 'not-in-rack') {
      $('banPreview').textContent = 'not in rack';
      $('pointsPreview').textContent = '';
    } else if (verdict.reason === 'not-a-word') {
      $('banPreview').textContent = 'not a word';
      $('pointsPreview').textContent = '';
    } else if (verdict.reason === 'already-played') {
      $('banPreview').textContent = 'already played';
      $('pointsPreview').textContent = '';
    } else {
      $('banPreview').textContent = '→ would ban ' + ban;
      $('pointsPreview').textContent = '';
    }
  } else {
    $('banPreview').textContent = '';
    $('pointsPreview').textContent = '';
  }

  // Feedback
  const fb = $('feedback');
  fb.className = feedback.kind;
  fb.textContent = feedback.text;
  $('status').textContent = feedback.text;

  // Rack
  const rackEl = $('rack');
  rackEl.innerHTML = '';
  const used = {};
  for (const ch of input) used[ch] = (used[ch] || 0) + 1;
  const seen = {};
  state.rack.forEach((ch) => {
    seen[ch] = (seen[ch] || 0) + 1;
    const b = document.createElement('button');
    b.className = 'tile' + (seen[ch] <= (used[ch] || 0) ? ' used' : '');
    b.innerHTML = ch + '<small>' + LETTER_VALUES[ch] + '</small>';
    b.onclick = () => {
      const have = state.rack.filter((c) => c === ch).length;
      const inInput = [...input].filter((c) => c === ch).length;
      if (inInput < have && state.status === 'playing') { input += ch; sfx.type(); render(); }
    };
    rackEl.appendChild(b);
  });

  // Played chips
  const playedEl = $('played');
  playedEl.innerHTML = state.played.length ? '' : '<span class="chip">no words yet — your first word bans its best letter</span>';
  state.played.forEach((p) => {
    const s = document.createElement('span');
    s.className = 'chip';
    s.innerHTML = p.word + ' +' + p.points + ' · <b>' + p.bannedLetter + '✕</b>';
    playedEl.appendChild(s);
  });

  // Alphabet
  const alpha = $('alpha');
  alpha.innerHTML = '';
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((ch) => {
    const b = document.createElement('button');
    const isBanned = state.banned.includes(ch);
    const restorable = isBanned && state.mercyTokens > 0 && state.status === 'playing';
    b.className = 'aTile' + (isBanned ? ' banned' : '') + (restorable ? ' restorable' : '');
    b.textContent = ch;
    b.title = isBanned ? (restorable ? 'Click to restore ' + ch + ' (Mercy)' : ch + ' is banned') : ch + ' = ' + LETTER_VALUES[ch] + ' pts';
    b.onclick = () => {
      if (!restorable) return;
      const r = spendMercy(state, ch);
      if (r.ok) { feedback = { kind: 'good', text: 'Mercy! ' + ch + ' is restored to the alphabet.' }; sfx.mercy(); }
      render();
    };
    alpha.appendChild(b);
  });

  $('comboMeter').textContent = 'Combo x' + comboMultiplier(state) + (state.chain ? ' (chain ' + state.chain + ')' : '');
  $('strikesLine').textContent = 'Strikes: ' + [0, 1, 2].map((i) => (i < state.strikes ? '✕' : '○')).join(' ');
  $('mercyLine').textContent = 'Mercy tokens: ' + state.mercyTokens + (state.mercyTokens > 0 ? ' — click a red letter!' : '');
  $('wordsLeftLine').textContent = level.quota === Infinity ? 'Words: ' + state.played.length : 'Words left: ' + Math.max(0, level.quota - state.played.length);
  $('log').innerHTML = state.log.slice(-6).map((l) => '· ' + l).join('<br>');

  $('undoBtn').textContent = 'Undo (' + state.undosLeft + ')';
  $('undoBtn').disabled = state.undosLeft <= 0 || state.snapshots.length === 0;
  $('hintBtn').textContent = 'Hint (-' + HINT_COST + ')';
  $('playBtn').disabled = state.status !== 'playing';

  // Overlay
  const overlay = $('overlay');
  if (state.status === 'won' || state.status === 'lost') {
    overlay.className = 'show';
    const won = state.status === 'won';
    $('overlayTitle').textContent = won ? 'YOU WIN!' : 'THE DICTIONARY WINS';
    $('overlayText').textContent = won
      ? 'You reached ' + level.target + ' before the alphabet ran out.'
      : state.loseReason === 'strikes' ? 'Three strikes — too many illegal words.'
        : state.loseReason === 'quota' ? 'Out of words below the target.'
          : 'No playable word remained. The alphabet is exhausted.';
    $('overlayScore').textContent = 'Final score: ' + state.finalScore;
    $('overlayDetail').textContent = state.played.length + ' words · ' + state.banned.length + ' letters banned (' +
      state.banned.join(' ') + ') · ' + state.hintsUsed + ' hints used.';
    $('overlayPrimary').textContent = 'Play again';
    const next = typeof level.id === 'number' ? LEVELS.find((l) => l.id === level.id + 1) : null;
    $('overlaySecondary').textContent = won && next ? 'Next: ' + next.name : 'Daily Ban';
    $('overlaySecondary').onclick = () => {
      if (won && next) newGame(next, SHOT ? SHOT_SEED : (Date.now() % 2147483647));
      else newGame(DAILY_LEVEL, dailySeedFor(todayString()));
    };
    $('overlayPrimary').onclick = () => newGame(level, SHOT ? SHOT_SEED : (Date.now() % 2147483647));
  } else {
    overlay.className = '';
  }
}

function wireControls() {
  $('playBtn').onclick = submitWord;
  $('clearBtn').onclick = () => { input = ''; render(); };
  $('hintBtn').onclick = () => {
    const hint = buyHint(dict, state);
    if (hint) {
      input = hint.word;
      feedback = { kind: 'info', text: 'Hint (-' + HINT_COST + '): ' + hint.word + ' scores +' + hint.points + ' and bans ' + hint.bannedLetter + '. Press Enter to play it.' };
      sfx.mercy();
    } else {
      feedback = { kind: 'bad', text: 'No playable word exists in this rack.' };
    }
    render();
  };
  $('undoBtn').onclick = () => {
    const r = undoLastWord(state);
    feedback = r.ok ? { kind: 'info', text: 'Undone. ' + r.undosLeft + ' undo(s) left.' } : { kind: 'bad', text: 'Nothing to undo.' };
    if (r.ok) input = '';
    render();
  };
  $('shuffleBtn').onclick = () => { shuffleRack(state); render(); };
  $('newBtn').onclick = () => newGame(state.level, SHOT ? SHOT_SEED : (Date.now() % 2147483647));

  document.addEventListener('keydown', (e) => {
    if (!state || state.status !== 'playing') return;
    if (e.key === 'Enter') { e.preventDefault(); submitWord(); }
    else if (e.key === 'Backspace') { e.preventDefault(); input = input.slice(0, -1); render(); }
    else if (e.key === 'Escape') { input = ''; render(); }
    else if (/^[a-zA-Z]$/.test(e.key) && input.length < 12) { input += e.key.toUpperCase(); sfx.type(); render(); }
  });

  const fit = () => {
    const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 480);
    $('stage').style.transform = 'scale(' + scale + ')';
  };
  window.addEventListener('resize', fit);
  fit();
}

/** Play the hint word repeatedly: the honest autopilot behind the screenshot scenes. */
function autopilotPlays(count, stopWhen) {
  let last = null;
  for (let i = 0; i < count; i += 1) {
    if (state.status !== 'playing') break;
    const hint = findHint(dict, state);
    if (!hint) break;
    last = playWord(dict, state, hint.word);
    if (stopWhen && stopWhen(last)) break;
  }
  return last;
}

function stageShot(name) {
  newGame(LEVELS[0], SHOT_SEED);
  if (name === 'title') {
    feedback = { kind: 'info', text: 'Reach 140 points in 10 words. Every word bans its most valuable letter — choose your sacrifices!' };
    render();
    return;
  }
  if (name === 'play') {
    autopilotPlays(3);
    const hint = findHint(dict, state);
    input = hint ? hint.word : '';
    const lastPlayed = state.played[state.played.length - 1];
    feedback = {
      kind: 'good',
      text: '✓ ' + lastPlayed.word + ' +' + lastPlayed.points + ' pts — ' + lastPlayed.bannedLetter + ' is now BANNED! Next word typed: watch the red tile.',
    };
    render();
    return;
  }
  if (name === 'combo') {
    // Level 3's higher target lets the autopilot reach 5 words (mercy) with a live combo
    // before winning, so the shot shows combo + mercy + several bans at once.
    newGame(LEVELS[2], SHOT_SEED);
    const last = autopilotPlays(9, () => state.chain >= 2 && state.played.length >= 5);
    const lastPlayed = state.played[state.played.length - 1];
    feedback = {
      kind: 'good',
      text: '✓ ' + lastPlayed.word + ' +' + lastPlayed.points + ' pts (combo x' + (last ? last.multiplier : 1) + ') — ' + lastPlayed.bannedLetter + ' banned! Mercy token ready: click a red letter to restore it.',
    };
    render();
    return;
  }
  // end: play to a win
  autopilotPlays(12);
  render();
}

async function boot() {
  let words = FALLBACK_WORDS;
  try {
    const res = await fetch('assets/words.txt');
    if (res.ok) {
      const text = await res.text();
      const fetched = text.split(/\s+/).filter(Boolean);
      if (fetched.length > 1000) words = fetched;
    }
  } catch (e) { /* fallback dictionary keeps the game playable */ }
  dict = makeDictionary(words);
  wireControls();
  if (SHOT) stageShot(SHOT);
  else newGame(LEVELS[0], Date.now() % 2147483647);
}

boot();
