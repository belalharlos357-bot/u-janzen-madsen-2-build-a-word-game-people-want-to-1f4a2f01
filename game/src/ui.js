// BANWORD v3 — browser UI. All rules live in logic.js; this file renders state,
// turns taps/keys into moves, and stages the deterministic ?shot= scenes that the
// screenshots are taken from (an autopilot playing the real rules, no fakery).

import {
  LETTER_VALUES, LEVELS, dailyLevelFor, dailySeedFor, makeDictionary, createGame,
  previewBan, sacrificeBonus, comboMultiplier, scoreWord, validateWord, playWord,
  playableWords, findHint, useHint, spendMercy, undoLastWord, shuffleRack,
  coachStep, summarizeGame, FULL_RACK_BONUS,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

// Small embedded fallback so the game still plays if the dictionary fetch fails
// (e.g. opened via file://). The real 8,220-word list loads over HTTP.
const FALLBACK_WORDS = (
  'about above across action adventure after again animal answer apple around artist autumn ' +
  'banana battle beach beautiful before begin below between bird birthday blanket breeze bridge ' +
  'bright brother castle candle carrot castle cheese cherry chicken circle clever cloud coffee ' +
  'comet copper coral corner cosmic cottage cotton country courage cousin create crystal curious ' +
  'dance danger dawn desert diamond dinner dolphin dragon dream eagle early earth ember emerald ' +
  'engine evening falcon feather festival finger forest fossil fountain garden gentle glacier ' +
  'golden granite grape harbor harmony harvest hazel horizon island ivory jacket jungle kite ' +
  'lagoon lantern lemon lightning lilac magnet mango marble meadow melody melon meteor mint ' +
  'mirror misty monarch morning mosaic mountain music nectar ocean olive onyx opal orange orchard ' +
  'otter palace panda paper parade pearl pebble pepper piano picnic pioneer pirate planet plaza ' +
  'poem polar ponder prism puzzle quartz queen quest quiet quilt rabbit rainbow raven ribbon river ' +
  'rocket ruby saddle sailor salmon sapphire season secret shadow silver singer solar spark spice ' +
  'spirit spring stone storm story stream summer sunset temple thunder tiger timber topaz torch ' +
  'tower trail treasure tulip turtle umber valley velvet violet violin volcano walnut wander water ' +
  'wave whisper willow window winter wisdom wizard wonder word world yellow zephyr'
).split(/\s+/);

let dict = null;
let state = null;
let input = '';
let feedback = { kind: 'info', text: 'Loading dictionary…' };
let slamLetter = null;
let nudgeLetters = null;
let idleTimer = null;
let audioCtx = null;

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch (e) { /* private mode: progress simply does not persist */ }
  return null;
}

function loadProgress() {
  try {
    const raw = store('banword3-progress');
    if (raw) return JSON.parse(raw);
  } catch (e) { /* fall through to fresh progress */ }
  return { unlocked: 1, stars: {}, dailyDone: '' };
}

let progress = loadProgress();
let muted = store('banword3-muted') === '1';

function saveProgress() {
  store('banword3-progress', JSON.stringify(progress));
}

function todayString() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return now.getFullYear() + '-' + mm + '-' + dd;
}

// ---------- sound (WebAudio, no assets) ----------

function beep(freq, dur, type = 'sine', gain = 0.08, when = 0) {
  if (muted) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + when;
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(amp).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch (e) { /* audio unavailable: the game is fully playable silent */ }
}

function soundAccept(chain) {
  const base = 440 + Math.min(chain, 4) * 60;
  beep(base, 0.12, 'triangle');
  beep(base * 1.5, 0.16, 'triangle', 0.07, 0.07);
  beep(160, 0.18, 'square', 0.05, 0.02); // the ban thud
}

function soundReject() { beep(140, 0.16, 'sawtooth', 0.05); }
function soundWin() { [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.22, 'triangle', 0.08, i * 0.11)); }
function soundLose() { [392, 330, 262].forEach((f, i) => beep(f, 0.22, 'triangle', 0.07, i * 0.13)); }

// ---------- game flow ----------

function startLevel(level, seed) {
  const coach = level.id === 1 && store('banword3-coach-done') !== '1';
  state = createGame(dict, level, seed, { coach: coach || SHOT === 'start' });
  input = '';
  slamLetter = null;
  nudgeLetters = null;
  feedback = {
    kind: 'info',
    text: level.id === 'daily'
      ? 'Daily Ban — ' + (level.curse || '') + '. Same puzzle for everyone today!'
      : 'Level ' + level.id + ': ' + level.name + '. Reach ' + level.target + ' pts in ' + level.quota + ' words!',
  };
  $('overlay').classList.remove('show');
  render();
  armIdleNudge();
}

function startLevelById(id) {
  if (id === 'daily') {
    const today = todayString();
    startLevel(dailyLevelFor(today), dailySeedFor(today));
  } else {
    const level = LEVELS.find((l) => l.id === id) || LEVELS[0];
    startLevel(level, (Date.now() % 2147483647) >>> 0);
  }
}

function finishGame() {
  const summary = summarizeGame(state);
  if (state.coach) store('banword3-coach-done', '1');
  if (summary.won) {
    soundWin();
    confettiBurst();
    if (state.level.id === 'daily') {
      progress.dailyDone = todayString();
    } else {
      const id = state.level.id;
      progress.stars[id] = Math.max(progress.stars[id] || 0, summary.stars);
      progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, id + 1));
    }
    saveProgress();
  } else {
    soundLose();
  }
  showOverlay(summary);
  renderLevels();
}

function showOverlay(summary) {
  const won = summary.won;
  $('overlayTitle').textContent = won ? 'YOU WIN!' : 'OUT OF WORDS';
  $('overlayStars').innerHTML = won
    ? '★'.repeat(summary.stars) + '<span class="off">' + '★'.repeat(3 - summary.stars) + '</span>'
    : '';
  $('overlayScore').textContent = summary.finalScore + ' pts';
  const loseText = state.loseReason === 'alphabet-exhausted'
    ? 'The alphabet ran out of playable words. The dictionary wins this round.'
    : 'You needed ' + state.level.target + ' pts. Sacrifice high-value letters earlier — their bonuses add up!';
  $('overlayDetail').textContent = won
    ? summary.wordsPlayed + ' words · best ' + (summary.bestWord ? summary.bestWord.word + ' +' + summary.bestWord.points : '—') +
      ' · peak combo x' + summary.peakMultiplier + ' · ' + summary.hintsUsed + ' hints'
    : loseText;
  $('overlayTrail').innerHTML = summary.banTrail
    .map((t) => '<span class="trailChip">' + t.word + ' ⛔<b>' + t.letter + '</b></span>')
    .join('');
  $('shareText').value = summary.shareText;
  const primary = $('overlayPrimary');
  const secondary = $('overlaySecondary');
  if (won && state.level.id !== 'daily' && state.level.id < LEVELS.length) {
    primary.textContent = 'Next level →';
    primary.onclick = () => startLevelById(state.level.id + 1);
    secondary.textContent = 'Play again';
    secondary.onclick = () => startLevelById(state.level.id);
  } else if (won && state.level.id === 'daily') {
    primary.textContent = 'Back to levels';
    primary.onclick = () => startLevelById(1);
    secondary.textContent = 'Play again';
    secondary.onclick = () => startLevelById('daily');
  } else {
    primary.textContent = 'Try again';
    primary.onclick = () => startLevelById(state.level.id);
    secondary.textContent = 'Level 1';
    secondary.onclick = () => startLevelById(1);
  }
  $('overlay').classList.add('show');
}

function confettiBurst() {
  const colors = ['#e8b13a', '#205c40', '#c0392b', '#fdf6df', '#7fb069'];
  for (let i = 0; i < 42; i += 1) {
    const piece = document.createElement('div');
    piece.className = 'confetti';
    piece.style.left = (Math.random() * 100) + 'vw';
    piece.style.background = colors[i % colors.length];
    piece.style.animationDuration = (1.6 + Math.random() * 1.4) + 's';
    piece.style.animationDelay = (Math.random() * 0.35) + 's';
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 3600);
  }
}

// ---------- moves ----------

const REJECT_TEXT = {
  'too-short': (w) => w + ' is too short — words need at least ' + state.level.minLen + ' letters.',
  'banned-letter': (w, r) => r.letter + ' is banned! Words with ' + r.letter + ' are gone. Try another.',
  'not-in-rack': (w) => 'Those letters are not all in your rack.',
  'not-a-word': (w) => w + ' is not in the dictionary. No penalty — try another!',
  'already-played': (w) => 'You already played ' + w + '. Each word counts once.',
  'game-over': () => 'This game is over — start a new one!',
};

function tryPlay() {
  if (!state || state.status !== 'playing') return;
  const word = input.toUpperCase();
  if (!word) {
    feedback = { kind: 'info', text: 'Build a word first — tap tiles, type, or press “Show a word”.' };
    render();
    return;
  }
  const result = playWord(dict, state, word);
  if (!result.accepted) {
    soundReject();
    feedback = { kind: 'bad', text: (REJECT_TEXT[result.reason] || (() => 'Not playable.'))(result.word, result) };
    render();
    $('feedback').classList.add('shake');
    setTimeout(() => $('feedback').classList.remove('shake'), 350);
    return;
  }
  soundAccept(result.chain);
  slamLetter = result.bannedLetter;
  input = '';
  nudgeLetters = null;
  let text = result.word + ' +' + result.points + ' — ' + result.bannedLetter + ' is BANNED!';
  if (result.sacrificeBonus) text += ' Sacrifice Bonus +' + result.sacrificeBonus + ' included.';
  if (result.fullRackBonus) text += ' FULL RACK!';
  if (result.chain >= 2) text += ' Combo chain x' + comboMultiplier(state) + ' next!';
  feedback = { kind: 'good', text };
  render();
  spawnPopups(result);
  if (state.status !== 'playing') finishGame();
  else armIdleNudge();
}

function spawnPopups(result) {
  const rackEl = $('rack');
  const mk = (text, cls, dx, dy) => {
    const el = document.createElement('div');
    el.className = 'scorePop ' + cls;
    el.textContent = text;
    el.style.left = (rackEl.offsetLeft + 30 + dx) + 'px';
    el.style.top = (rackEl.offsetTop + dy) + 'px';
    rackEl.parentElement.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  };
  mk('+' + result.points, 'good', 0, -6);
  mk('⛔ ' + result.bannedLetter + ' BANNED', 'ban', 90, 16);
  if (result.sacrificeBonus) mk('Sacrifice +' + result.sacrificeBonus, 'bonus', 210, -2);
}

function rackCounts() {
  const counts = {};
  for (const ch of state.rack) counts[ch] = (counts[ch] || 0) + 1;
  return counts;
}

function inputCounts() {
  const counts = {};
  for (const ch of input) counts[ch] = (counts[ch] || 0) + 1;
  return counts;
}

function appendLetter(ch) {
  if (!state || state.status !== 'playing') return;
  const have = rackCounts()[ch] || 0;
  const used = inputCounts()[ch] || 0;
  if (used >= have) {
    feedback = { kind: 'info', text: 'No ' + ch + ' left in the rack.' };
    render();
    return;
  }
  input += ch;
  nudgeLetters = null;
  render();
  armIdleNudge();
}

function armIdleNudge() {
  if (SHOT) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!state || state.status !== 'playing' || input) return;
    const hint = findHint(dict, state);
    if (!hint) return;
    nudgeLetters = hint.word;
    render();
    setTimeout(() => { nudgeLetters = null; render(); }, 2600);
  }, 8000);
}

// ---------- rendering ----------

function renderLevels() {
  const nav = $('levels');
  nav.innerHTML = '';
  for (const level of LEVELS) {
    const btn = document.createElement('button');
    const locked = level.id > progress.unlocked;
    const stars = progress.stars[level.id] || 0;
    btn.className = 'lvlBtn' + (state && state.level.id === level.id ? ' on' : '') + (locked ? ' locked' : '');
    btn.innerHTML = level.id + (stars ? '<span class="st">' + '★'.repeat(stars) + '</span>' : '');
    btn.title = 'Level ' + level.id + ': ' + level.name + (locked ? ' (win the previous level to unlock)' : '');
    btn.disabled = locked;
    btn.onclick = () => startLevelById(level.id);
    nav.appendChild(btn);
  }
  const daily = document.createElement('button');
  daily.className = 'lvlBtn' + (state && state.level.id === 'daily' ? ' on' : '');
  daily.textContent = progress.dailyDone === todayString() ? '📅✓' : '📅 Daily';
  daily.title = 'Daily Ban — one shared puzzle per day';
  daily.onclick = () => startLevelById('daily');
  nav.appendChild(daily);
}

function render() {
  if (!state) return;
  renderLevels();
  $('muteBtn').textContent = muted ? '🔇' : '🔊';

  const target = state.level.target;
  $('scoreBig').innerHTML = state.score + ' <small>/ ' + target + ' pts</small>';
  $('levelName').textContent = state.level.id === 'daily'
    ? 'Daily Ban' + (state.level.curse ? ' · ' + state.level.curse : '')
    : 'Level ' + state.level.id + ': ' + state.level.name;
  const wordsLeft = Math.max(0, state.level.quota - state.played.length);
  $('wordsLeft').textContent = wordsLeft + ' word' + (wordsLeft === 1 ? '' : 's') + ' left';
  $('progressFill').style.width = Math.min(100, (state.score / target) * 100) + '%';

  // Coach (first visit only).
  const step = coachStep(state);
  const coachEl = $('coach');
  if (step && step.id === 'first-word' && input) {
    coachEl.innerHTML = '👉 The red tile is the letter you are about to <b>BAN</b>. Press PLAY and watch it slam into the alphabet!';
    coachEl.classList.add('show');
  } else if (step && step.id !== 'done') {
    coachEl.innerHTML = '👉 ' + step.text;
    coachEl.classList.add('show');
  } else if (step && step.id === 'done' && state.played.length === 2) {
    coachEl.innerHTML = '👉 ' + step.text;
    coachEl.classList.add('show');
  } else {
    coachEl.classList.remove('show');
  }

  // Current word + live ban preview.
  const wordEl = $('currentWord');
  wordEl.innerHTML = '';
  const bannedPreview = input ? previewBan(input) : null;
  const banIndex = bannedPreview ? input.indexOf(bannedPreview) : -1;
  const slots = Math.max(input.length, state.level.minLen);
  for (let i = 0; i < slots; i += 1) {
    const tile = document.createElement('button');
    const ch = input[i];
    if (ch) {
      tile.className = 'wTile' + (i === banIndex ? ' willBan' : '');
      tile.innerHTML = ch + '<small>' + LETTER_VALUES[ch] + '</small>';
      tile.title = 'Remove ' + ch;
      tile.onclick = () => {
        input = input.slice(0, i) + input.slice(i + 1);
        render();
      };
    } else {
      tile.className = 'wTile empty';
      tile.disabled = true;
    }
    wordEl.appendChild(tile);
  }

  const previewEl = $('preview');
  if (input.length >= state.level.minLen) {
    const verdict = validateWord(dict, state, input);
    if (verdict.ok) {
      const pts = scoreWord(state, input);
      const sac = sacrificeBonus(input);
      const full = input.length === state.rack.length;
      previewEl.innerHTML =
        '<span class="pts">+' + pts + ' pts</span> → <span class="bans">bans ' + bannedPreview + '!</span>' +
        (sac ? '<br><span class="bonus">incl. Sacrifice Bonus +' + sac + '</span>' : '') +
        (full ? '<br><span class="bonus">FULL RACK +' + FULL_RACK_BONUS + '!</span>' : '');
    } else {
      previewEl.innerHTML = '<span class="bans">→ would ban ' + bannedPreview + '</span>';
    }
  } else if (input.length > 0) {
    previewEl.innerHTML = '<span class="bans">→ would ban ' + bannedPreview + '</span>';
  } else {
    previewEl.innerHTML = '';
  }

  const fb = $('feedback');
  fb.className = feedback.kind;
  fb.textContent = feedback.text;
  $('status').textContent = feedback.text;

  // Rack tiles. During the coach's first step, glow the suggested opening word.
  const rackEl = $('rack');
  rackEl.innerHTML = '';
  const used = inputCounts();
  const seen = {};
  let glowCounts = {};
  if (step && step.id === 'first-word') {
    const hint = findHint(dict, state);
    if (hint) for (const ch of hint.word) glowCounts[ch] = (glowCounts[ch] || 0) + 1;
  }
  const nudgeCounts = {};
  if (nudgeLetters) for (const ch of nudgeLetters) nudgeCounts[ch] = (nudgeCounts[ch] || 0) + 1;
  const glowSeen = {};
  const nudgeSeen = {};
  for (const ch of state.rack) {
    seen[ch] = (seen[ch] || 0) + 1;
    glowSeen[ch] = (glowSeen[ch] || 0) + 1;
    nudgeSeen[ch] = (nudgeSeen[ch] || 0) + 1;
    const tile = document.createElement('button');
    tile.className = 'tile' +
      (seen[ch] <= (used[ch] || 0) ? ' used' : '') +
      (glowSeen[ch] <= (glowCounts[ch] || 0) ? ' glow' : '') +
      (nudgeSeen[ch] <= (nudgeCounts[ch] || 0) ? ' nudge' : '');
    tile.innerHTML = ch + '<small>' + LETTER_VALUES[ch] + '</small>';
    tile.onclick = () => appendLetter(ch);
    rackEl.appendChild(tile);
  }

  $('playBtn').disabled = state.status !== 'playing';
  $('undoBtn').disabled = state.undosLeft <= 0 || state.snapshots.length === 0;
  $('undoBtn').textContent = 'Undo (' + state.undosLeft + ')';

  $('played').innerHTML = state.played.length
    ? state.played.map((p) => '<span class="chip">' + p.word + ' +' + p.points + ' ⛔<b>' + p.bannedLetter + '</b></span>').join('')
    : '<span style="color:#5a5344">No words yet — your first ban is waiting.</span>';

  // Alphabet strip.
  const alphaEl = $('alpha');
  alphaEl.innerHTML = '';
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const tile = document.createElement('button');
    const isBanned = state.banned.includes(ch);
    tile.className = 'aTile' + (isBanned ? ' banned' : '') +
      (isBanned && state.mercyTokens > 0 ? ' restorable' : '') +
      (ch === slamLetter ? ' slam' : '');
    tile.textContent = ch;
    tile.title = isBanned
      ? (state.mercyTokens > 0 ? ch + ' is banned — click to restore with Mercy' : ch + ' is banned')
      : ch + ' (' + LETTER_VALUES[ch] + ' pts)';
    if (isBanned && state.mercyTokens > 0) {
      tile.onclick = () => {
        const result = spendMercy(state, ch);
        if (result.ok) {
          feedback = { kind: 'good', text: 'Mercy! ' + ch + ' is back in the alphabet.' };
          beep(660, 0.15, 'triangle');
        }
        render();
      };
    }
    alphaEl.appendChild(tile);
  }
  slamLetter = null;

  const mult = comboMultiplier(state);
  $('comboMeter').textContent = 'Combo x' + mult + (state.chain ? ' (chain ' + state.chain + ')' : '');
  const pips = Math.min(4, state.chain);
  $('comboPips').innerHTML = [0, 1, 2, 3].map((i) => '<span class="pip' + (i < pips ? ' on' : '') + '"></span>').join('');
  const mercyIn = 5 - (state.played.length % 5);
  $('mercyLine').textContent = 'Mercy: ' + state.mercyTokens + ' (next in ' +
    mercyIn + ' word' + (mercyIn === 1 ? '' : 's') + ')';

  if (state.status === 'playing') {
    // One scan serves both lines: how many words hide here, and the longest.
    const options = playableWords(dict, state);
    const hiding = options.length;
    const longest = options.reduce((m, o) => Math.max(m, o.word.length), 0);
    $('hidingLine').textContent = hiding + ' word' + (hiding === 1 ? '' : 's') + ' hiding in this rack' +
      (longest >= 7 ? ' — a ' + longest + '-letter word is in there!' : '');
  } else {
    $('hidingLine').textContent = '';
  }

  $('log').innerHTML = state.log.slice(-5).map((line) => '<div>' + line + '</div>').join('');
}

// ---------- wiring ----------

function wire() {
  $('playBtn').onclick = tryPlay;
  $('clearBtn').onclick = () => { input = ''; render(); };
  $('hintBtn').onclick = () => {
    if (!state || state.status !== 'playing') return;
    const hint = useHint(dict, state);
    if (hint) {
      input = hint.word;
      feedback = { kind: 'info', text: 'Try ' + hint.word + ' — +' + hint.points + ' pts, bans ' + hint.bannedLetter + '. Press PLAY, or edit it first!' };
    } else {
      feedback = { kind: 'info', text: 'No word fits this rack — shuffling fresh letters…' };
      shuffleRack(state);
    }
    render();
  };
  $('shuffleBtn').onclick = () => { if (state) { shuffleRack(state); render(); } };
  $('undoBtn').onclick = () => {
    if (!state) return;
    const result = undoLastWord(state);
    feedback = result.ok
      ? { kind: 'info', text: 'Undone. ' + result.undosLeft + ' undo(s) left.' }
      : { kind: 'info', text: 'Nothing to undo.' };
    input = '';
    $('overlay').classList.remove('show');
    render();
  };
  $('newBtn').onclick = () => startLevelById(state ? state.level.id : 1);
  $('muteBtn').onclick = () => {
    muted = !muted;
    store('banword3-muted', muted ? '1' : '0');
    render();
  };
  $('copyShareBtn').onclick = async () => {
    const text = $('shareText').value;
    try {
      await navigator.clipboard.writeText(text);
      $('copyShareBtn').textContent = 'Copied!';
    } catch (e) {
      $('shareText').select();
      document.execCommand('copy');
      $('copyShareBtn').textContent = 'Copied!';
    }
    setTimeout(() => { $('copyShareBtn').textContent = 'Copy share text'; }, 1600);
  };

  document.addEventListener('keydown', (event) => {
    if (!state || $('overlay').classList.contains('show')) return;
    if (event.key === 'Enter') { tryPlay(); return; }
    if (event.key === 'Backspace') { input = input.slice(0, -1); render(); return; }
    if (event.key === 'Escape') { input = ''; render(); return; }
    if (/^[a-zA-Z]$/.test(event.key)) appendLetter(event.key.toUpperCase());
  });
}

// ---------- screenshot scenes (honest autopilot through the real rules) ----------

function autopilot(maxWords, stopBeforeWin = false) {
  let last = null;
  for (let i = 0; i < maxWords && state.status === 'playing'; i += 1) {
    const hint = findHint(dict, state);
    if (!hint) break;
    if (stopBeforeWin && state.score + hint.points >= state.level.target) break;
    last = playWord(dict, state, hint.word);
    if (!last.accepted) break;
  }
  return last;
}

function stageShot() {
  if (SHOT === 'start') {
    startLevel(LEVELS[0], 20261205);
    const hint = findHint(dict, state);
    input = hint ? hint.word : '';
    feedback = { kind: 'info', text: 'Level 1: First Ban. Reach 150 pts in 10 words!' };
    render();
  } else if (SHOT === 'play') {
    startLevel(LEVELS[2], 777001);
    autopilot(4, true);
    const hint = findHint(dict, state);
    input = hint ? hint.word : '';
    feedback = { kind: 'good', text: 'Combo building — one more long word and the multiplier climbs!' };
    render();
  } else if (SHOT === 'win') {
    startLevel(LEVELS[0], 424242);
    autopilot(12);
    if (state.status === 'playing') autopilot(12);
    render();
    finishGame();
  } else if (SHOT === 'daily') {
    const fixedDay = '2026-12-05';
    startLevel(dailyLevelFor(fixedDay), dailySeedFor(fixedDay));
    autopilot(2, true);
    const hint = findHint(dict, state);
    input = hint ? hint.word : '';
    render();
  }
}

// ---------- boot ----------

async function boot() {
  wire();
  try {
    const response = await fetch('assets/words.txt');
    if (!response.ok) throw new Error('dictionary fetch failed');
    const text = await response.text();
    dict = makeDictionary(text.split(/\s+/).filter(Boolean));
  } catch (e) {
    dict = makeDictionary(FALLBACK_WORDS);
  }
  if (SHOT) {
    stageShot();
  } else {
    startLevelById(1);
  }
}

boot();
