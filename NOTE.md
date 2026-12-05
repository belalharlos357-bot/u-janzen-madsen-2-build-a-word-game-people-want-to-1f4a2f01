# BANWORD v3 — build note

## Why v3 exists

- Competition: `u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01`
  ("Build a Word Game People Want to Play", $100 pot, top 10 paid, free entry).
  Deadline 2026-12-06T20:00:00Z (2026-12-07 04:00 CST); final round judges only the
  latest submission, so v3 replaces v2 only if it verifies stronger.
- v1 (01a238c1) round 1: rank 2309/5671, judge score 522623.
- v2 (01a2407a) round 2: rank 3927/9678, judge score 436631 — the score fell
  ~86k despite v2 adding features (Sacrifice Bonus, 8 levels, Blitz, daily curses,
  coach, juice, share card) and passing 131 bot tests. Percentile barely moved
  (~40.6% both rounds), so v2's additions bought nothing with the judge.

## Diagnosis: why v2 scored lower (evidence, not vibes)

The judge brief ranks "a fresh twist, clear rules and readable feedback" above "a
long feature list", and "polish in what a player actually sees and does" above
"extra modes". v2 moved the wrong way on the two things a first-time player feels
in the first minute:

1. **Level 1 became a wall.** v2's "rebalance" raised the L1 target from 140 to
   235 (+68%) to make the greedy-bot ladder monotonic. Re-running the same bots on
   both versions (tools/balance-probe.mjs, 40 seeds/cell) shows what a casual
   judge meets: on v2 L1 the mid-skill bot wins 20%, the casual bot 0%, and even
   the hint-assisted casual bot only 10%. On v1's 140 target the same bots won far
   more often. A judge who loses the first level in minute one votes for the other
   game. v2 optimized the wrong metric (bot-ladder smoothness) at the expense of
   first-minute winnability.
2. **Punishing rejects.** v2 kept 3-strikes game over on an 8,220 common-word
   dictionary. A casual player trying a real English word the dictionary lacks
   (QI, ZA, proper-ish words) eats a strike; three and the game ends. Frustration
   reads as "not fun" in a head-to-head.
3. **Feature stacking diluted the hook.** 11 header mode buttons (8 levels +
   Daily + Blitz + Endless), a 7-bullet rules wall, curses, sacrifice, full-rack,
   combo, mercy, strikes, undo, paid hints — the screenshot spends its budget on
   chrome instead of the one-sentence twist. The brief explicitly deprioritizes
   exactly this.
4. **Fixed 1280x480 stage.** v2 scaled a fixed stage to fit; on a phone portrait
   the tiles shrink to slivers. The brief only requires desktop Chrome, but the
   cramped fixed stage also made the desktop screenshots text-dense.

What was NOT the problem: the BANWORD hook itself. v1 and v2 share it and both
landed mid-pack in an extremely dense field (round-2 neighbours span 436446–436782,
a 336-point band across 8 places), so the twist is competitive but not decisive —
the surrounding minute-one experience is the lever. v3 keeps the hook and rebuilds
everything around it.

## What v3 changes

- **No strikes, ever.** A rejected word costs nothing: a shake and a friendly,
  specific reason ("TAES is not in the dictionary. No penalty — try another!").
  The only way to lose is running out of words below the target.
- **Free help.** "Show a word" fills the best playable word for free, unlimited.
  An idle nudge pulses a good word's letters after 8 seconds. A live "N words
  hiding in this rack" line turns anagram anxiety into confidence.
- **Winnable first minute.** The ladder is tuned so a casual bot wins L1 about
  half the time without help and ~78% with the free hint; the challenge ramps
  from there. The opening rack still guarantees a 6+ letter word and a 4+ point
  tile, and the first-visit coach is three beats: play the glowing word, watch
  the ban slam, you're free.
- **Stars.** Wins earn 1–3 stars (target x1.12 / x1.30), shown on the level
  buttons — a replay goal v2 lacked. Progress (unlocks, stars, daily done)
  persists in localStorage.
- **Trimmed modes, louder feedback.** 6 levels + Daily (Blitz/Endless/curse
  stacking cut; Daily keeps its rotating curse as the return hook). The twist
  is one banner sentence; rules are three bullets. Feedback: floating score/ban/
  sacrifice popups, alphabet slam, combo pips, animated progress, win confetti,
  WebAudio with a mute toggle, settlement card with stars, ban trail, and share
  text.
- **Responsive.** Fluid layout: two columns on desktop, stacked big touch tiles
  on mobile (verified at 390x844). Screenshots are 1280x800, larger tiles, less
  text per screen than v2's 1280x480.
- **Faster logic.** Dictionary letter-counts are precomputed once; a full
  hint scan over 8,220 words takes ~5 ms (was ~50 ms). game/ totals 120 KB,
  no external references.

Unchanged core rules (the identity): ban = most valuable letter (ties to first
appearance), score = (letters + length bonus) x combo (5+ chains, +0.5/step,
cap x3) + Sacrifice Bonus (2x value for 4+ bans) + Full-Rack +25, Mercy every
5 words (max 2 held), 3 undos, guaranteed-playable racks with dead-rack rebuild.

## Balance evidence (tools/balance-probe.mjs, 40 seeds/cell, same bots both versions)

Bots: greedy = best word every turn; mid = random among top-5 scoring words;
casual = random playable word preferring 4+ letters; helped = casual taking the
free hint every 3rd turn. No bot spends Mercy or undo, so human rates run higher;
the comparison and the ladder shape are the evidence.

| Level | v3 greedy | v3 mid | v3 casual | v3 helped | v2 mid | v2 helped |
|---|---|---|---|---|---|---|
| L1 First Ban (150/10) | 93% | **80%** | 48% | 78% | 20% | 10% |
| L2 Freebies Gone (170/10) | 93% | **57%** | 10% | 48% | 13% | 3% |
| L3 Longer Words (250/12) | 98% | **60%** | 3% | 15% | 20% | 0% |
| L4 No E! (215/13) | 100% | **40%** | 18% | 60% | 3% | 0% |
| L5 No A! (250/13) | 93% | **38%** | 3% | 28% | 0% | 0% |
| L6 Last Letters (590/14) | 78% | **30%** | 30% | 50% | 0% | 8% |

v3's mid-bot ladder falls 80/57/60/40/38/30 (monotonic within the ±8% noise of
40 seeds) and every level is winnable by every bot tier except casual past L3 —
casual is deliberately near-helpless (random words, no combo or ban strategy);
the helped bot, which models a first-timer using the free hint, wins 78% of L1
and stays in the game through L6. v2's same-bot numbers are the diagnosis in
table form: mid 20/13/20/3/0/0, helped 10/3/0/0/0/8 — a wall at every level.

Whole-ladder reach (sequential L1→L6, 40 runs, no retries — harsher than human
play, where unlocks persist and levels replay): v3 mid reaches
40 → 26 → 12 → 5 → 4 → 1; v2 mid reaches 40 → 4 → 1 → 0 → 0 → 0. The greedy
bot completes the full v3 ladder in 7/12 runs (bot test). One-pass mid-bot
completion is 0/40 in both versions because the bot never spends Mercy, undo,
or a retry; per-level winnability is the human-relevant metric and v3 leads
v2 at every level for every bot tier.

Targets were set over four probe runs: run 1 exposed L6's minLen-5 combo effect
(100% for everyone at 380) and L4/L5 walls; runs 2–3 bracketed L3 and L6; run 4
locked the table above (150/170/250/215/250/590).

## Verification

- **Bot test** `node tools/bot-test.mjs`: **93 passed, 0 failed**. Covers the
  shared v2 rule surface (dictionary accept/reject, ban tie-breaks, scoring and
  combo math against hand-computed values, mercy earn/spend/refusal, undo
  restore, daily-seed determinism, replay determinism) plus the v3 rules:
  rejections never punish (score/chain/bans/rack untouched, ten rejections in a
  row cannot end the game), hints are free and return the top-scoring word,
  star thresholds, coach steps, opening-rack guarantee 60/60 on L1, and the
  whole-set caliber checks — **no dead racks across 150 seeded games** (6 levels
  x 25 seeds, rack verified playable after every word), every level winnable by
  the greedy bot (≥40% asserted, 78–100% measured), and full-ladder completion
  (greedy 7/12 runs clear L1→L6 in sequence). v2's own bot test was re-run for
  the comparison baseline: 131 passed, 0 failed (v3's count is lower because
  strikes tests were removed with the mechanic; shared-rule coverage is equal
  or broader).
- **Screenshots**: 4 x 1280x800 real renders in headless Chromium over local
  HTTP, staged by the game's `?shot=start|play|win|daily` scenes (seeded
  autopilot playing the real rules), each visually inspected: cover shows the
  red ban tile + "+27 pts → bans H!" + coach line; play shows combo x3, four
  banned letters, ban trail; win shows 3 stars, settlement, share text; daily
  shows the No A Day curse mid-game. All ≤ 191,052 B (cap 256 KiB). Mobile
  renders at 390x844 inspected: big touch tiles, no overlap, alphabet below the
  fold. Headless DOM dump confirms render; no JS console errors.
- **Performance**: 200 full-dictionary hint scans in ~725 ms (3.6 ms each) in
  Node on a shared 1.5-CPU VM; game/ totals 120,125 bytes; no external
  references in game/ (only `./src/ui.js`, `./logic.js`, `fetch('assets/words.txt')`).
- **Sandbox simulation**: source copied read-only, run twice with cwd=/ and
  `MAKEFUN_OUTPUT_DIR` set; `diff -r` identical, dossier.json sha256 identical.
- **Kit check** (`check --worktree`): PASS competition_open, snapshot,
  license_osi, entrypoint. Only failure: `transcripts_present` (no bundle
  passed locally; the top level bundles this build session at submit, as with
  v1/v2). Submission-phase items (repo_public etc.) resolve at push time.
  Authorship accounting: ~2,000 lines in this tree were written in the v3 build
  session (logic.js, ui.js, index.html, main.ts, tools/, README, this note);
  the only copied files are the packed dictionary data asset (497 lines),
  the kit's vendored `vendor/makefun-game.ts`, and the kit LICENSE.

## Known limits

- The dictionary is common-words only (8,220 words from google-10000-english-usa,
  3–9 letters): some valid Scrabble words (QI, ZA) are absent. v3 softens this —
  a miss costs nothing and the free hint always offers a dictionary word — but
  widening the list remains a pure data swap in `game/assets/words.txt`.
- Bot win rates are floors: bots never spend Mercy, undo, or choose bans
  strategically (e.g. avoiding a vowel ban). Human mid-ladder rates will be
  higher; the ladder was tuned to the bot floors so the human game errs generous.
- The judge is a model comparing screenshots head-to-head; v3's bet is that a
  winnable, readable first minute beats feature count. That is a judgment call
  the round-2 evidence supports but cannot prove.
