# BANWORD — the dictionary fights back

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

Make.fun bounty: [u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?ref=wh5aaqez)

A word game with a twist: **every word you play permanently bans its most valuable
letter.** Your alphabet shrinks as you score, so each word is a choice — which letter
do you sacrifice? Banning a big letter pays a Sacrifice Bonus, so the best-scoring
words also hurt the most. That tension is the game.

## How to play

- Build words from the letter rack. Words must be in the dictionary.
- The pulsing red tile in your current word is the letter that will be banned when you
  play it. The preview shows the points and the ban before you commit.
- **Sacrifice Bonus:** banning a letter worth 4+ points pays twice its value, flat.
  Using every tile in the rack pays a **Full-Rack bonus** of +25.
- Reach the target score before your words run out.
- 3 rejected words = 3 strikes = game over. (Too-short words cost no strike.)
- Words of 5+ letters build a combo multiplier, up to x3 (x4 in Blitz).
- Every 5 accepted words earns a Mercy token: click a banned letter to restore it.
- Hints cost 15 points and reveal the best playable word. You get 3 undos per game.
- First time on Level 1, an in-game coach walks you through your first ban, combo and
  Mercy — no manual reading needed. The opening rack always hides a 6+ letter word.
- At the end of every game you get a settlement card: your ban trail (which word
  banned which letter), best word, peak combo, and a share text you can copy.

## Modes

- **8 levels**, from *First Ban* (235 points in 10 words) to *Last Letters*
  (630 points, minimum 5 letters, E, A and I banned from the start). Difficulty was
  tuned with three bot policies (greedy / mid / casual) so the win-rate ladder falls
  smoothly instead of cliff-diving.
- **Daily Ban**: one seeded puzzle per calendar day — same rack sequence for everyone,
  plus a rotating daily curse (*No E Day*, *Long Words Day*, *No A Day*, *Clear Skies*).
- **Blitz Ban**: 8 words only, but the combo climbs +1.0 per long word (cap x4) and
  Mercy comes every 4 words. Short, loud, replayable.
- **Endless**: no target, no quota. Play until the alphabet runs out.

## Controls

- Type letters, or click rack tiles, to build a word.
- **Enter** plays the word · **Backspace** erases · **Esc** clears.
- Buttons: Play Word, Clear, Hint (-15), Undo, Shuffle, New game.
- Click a red (banned) alphabet tile while holding a Mercy token to restore it.

## Run it

Serve the `game/` folder with any static HTTP server and open `index.html`:

```sh
cd game && python3 -m http.server 8080   # then open http://localhost:8080
```

No network, no build step, no dependencies. Sound is synthesized with WebAudio.

## Layout

- `game/index.html` — page and styles (1280x480 stage, scales to the window).
- `game/src/logic.js` — pure game rules (dictionary, scoring, bans, sacrifice/full-rack
  bonuses, combos, mercy, hints, undo, 8 levels, Blitz, daily curses, tutorial steps,
  end-of-game summary). No DOM, so it can be tested headlessly.
- `game/src/ui.js` — rendering, input, synthesized sound, score popups, ban-slam
  animation, coach banner, settlement/share card, and the `?shot=` screenshot scenes.
- `game/assets/words.txt` — the dictionary (8,220 common English words, 3-9 letters).
- `tools/bot-test.mjs` — headless bot test: `node tools/bot-test.mjs`.
- `tools/balance-probe.mjs` — balance probe: three bot policies x every level.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the output
  directory and writes `dossier.json`.
