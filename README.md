# BANWORD — the dictionary censors you

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

Make.fun bounty: [u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?ref=wh5aaqez)

**BANWORD — the dictionary censors you: every word's best letter is redacted
forever.** Build a word from your letter rack, and the dictionary blacks out
its most valuable letter for the rest of the level. Your alphabet shrinks as
you score, so every word is a choice: which letter do you sacrifice?

- The red tile previews the letter your word will ban, with its points,
  before you commit. Banning a 4+ point letter pays a Sacrifice Bonus
  (2× its value); using all 9 tiles pays a Full-Rack +25.
- Score = (letter points + length bonus) × combo. Streaks of 5+ letter
  words raise the combo x1 → x3. Every 5 words earns a Mercy token that
  restores one banned letter; you hold 3 undos.
- Reach the target before your words run out. Wrong guesses cost nothing —
  a shake and a specific reason, never a strike. "Show a word" is free and
  unlimited, and a live line counts the words hiding in your rack.
- 6 levels with a bot-tuned ladder (First Ban → No E! → No A! → Last
  Letters), a Daily Ban with rotating curses, 1–3 star wins, a letter
  graveyard, and shareable results. Progress persists in localStorage.
- Every rack is guaranteed playable (dead racks rebuild themselves), and
  the opening rack always hides a 6+ letter word and a 4+ point tile.
- Dictionary: 8,220 common English words (3–9 letters). Desktop and
  mobile layouts; keyboard and mouse/touch.

## How to run

```sh
node serve.ts                       # open http://localhost:8080
node tools/bot-test.mjs             # headless rule + balance verification
node tools/balance-probe.mjs        # difficulty ladder measurement
node tools/outline-check.mjs        # judge source-outline simulation
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in dry run
```

See `NOTE-v3big.md` for the v3 diagnosis, the major-leap changes, and the
full test evidence.
