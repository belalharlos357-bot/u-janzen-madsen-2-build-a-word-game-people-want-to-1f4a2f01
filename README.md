# BANWORD — the dictionary fights back

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

Make.fun bounty: [u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?ref=wh5aaqez)

A word game with a twist: **every word you play permanently bans its most valuable
letter.** Your alphabet shrinks as you score, so each word is a choice — which letter
do you sacrifice?

## How to play

- Build words from the letter rack. Words must be in the dictionary.
- The red tile in your current word is the letter that will be banned when you play it.
  The preview shows the points and the ban before you commit.
- Reach the target score before your words run out.
- 3 rejected words = 3 strikes = game over. (Too-short words cost no strike.)
- Words of 5+ letters build a combo multiplier, up to x3.
- Every 5 accepted words earns a Mercy token: click a banned letter to restore it.
- Hints cost 15 points and reveal the best playable word. You get 3 undos per game.

## Modes

- **6 levels**, from *First Ban* (140 points in 10 words) to *Final Alphabet*
  (500 points, minimum 5 letters, E and A banned from the start).
- **Daily Ban**: one seeded puzzle per calendar day — same rack sequence for everyone.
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
- `game/src/logic.js` — pure game rules (dictionary, scoring, bans, combos, mercy,
  hints, undo, levels, daily seed). No DOM, so it can be tested headlessly.
- `game/src/ui.js` — rendering, input, sound, and the `?shot=` screenshot scenes.
- `game/assets/words.txt` — the dictionary (8,220 common English words, 3-9 letters).
- `tools/bot-test.mjs` — headless bot test: `node tools/bot-test.mjs`.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the output
  directory and writes `dossier.json`.
