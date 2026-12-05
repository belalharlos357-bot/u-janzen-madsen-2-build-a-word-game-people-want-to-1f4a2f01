# BANWORD — every word bans its best letter

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/belalharlos357-bot/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

Make.fun bounty: [u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?ref=wh5aaqez)

**BANWORD — the dictionary fights back.** Every word you play permanently bans its
most valuable letter. Your alphabet shrinks as you score, so each word is a choice:
which letter do you sacrifice?

- Build dictionary words from a letter rack; the red tile previews the letter your
  word will ban, with its points, before you commit.
- Banning a 4+ point letter pays a Sacrifice Bonus; using every tile pays +25.
- 5+ letter words in a row build a combo multiplier (up to x3). Every 5 words earns
  a Mercy token that restores one banned letter.
- Reach the target score before your words run out. Wrong guesses cost nothing.
- 6 levels with a bot-tuned difficulty ladder, a Daily Ban with rotating curses,
  1–3 star wins, and shareable results. Works on desktop and mobile.
- Dictionary: 8,220 common English words (3–9 letters). Every rack is guaranteed
  to contain playable words, and the opening rack always hides a dramatic first move.

## How to run

```sh
cd game && python3 -m http.server 8080    # open http://localhost:8080
node tools/bot-test.mjs                    # headless verification
node tools/balance-probe.mjs               # difficulty ladder measurement
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in dry run
```

See `NOTE.md` for the v3 diagnosis, changes, and test evidence.
