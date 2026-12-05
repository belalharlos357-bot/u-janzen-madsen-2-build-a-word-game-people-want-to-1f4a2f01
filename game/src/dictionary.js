// dictionary.js — every word a rack can still make under the current bans.

export function parseDictionary(text) {
  const words = text.split(/\s+/).filter((w) => w.length >= 3 && w.length <= 9);
  const set = new Set(words);
  const counts = words.map((w) => letterCounts(w));
  return { words, set, counts };
}

export function letterCounts(word) {
  const c = new Array(26).fill(0);
  for (const ch of word) c[ch.charCodeAt(0) - 97] += 1;
  return c;
}

export function rackCounts(rack) {
  const c = new Array(26).fill(0);
  for (const ch of rack) c[ch.charCodeAt(0) - 97] += 1;
  return c;
}

export function isInDictionary(dict, word) {
  return dict.set.has(word.toLowerCase());
}

// A word is playable when the rack holds its letters and none of its
// letters has been banned by the dictionary yet.
export function wordFitsRack(counts, rackC, banned) {
  for (let i = 0; i < 26; i += 1) {
    if (counts[i] > rackC[i]) return false;
    if (counts[i] > 0 && banned.has(String.fromCharCode(97 + i))) return false;
  }
  return true;
}

export function playableWords(dict, rack, banned, minLen) {
  const rackC = rackCounts(rack);
  const out = [];
  for (let i = 0; i < dict.words.length; i += 1) {
    const w = dict.words[i];
    if (w.length < minLen || w.length > rack.length) continue;
    if (wordFitsRack(dict.counts[i], rackC, banned)) out.push(w);
  }
  return out;
}

export function countPlayable(dict, rack, banned, minLen) {
  return playableWords(dict, rack, banned, minLen).length;
}

// Any dictionary word of at least minLen letters that avoids every banned
// letter — the constructive fallback that keeps racks alive late-game.
export function findUnbannedWord(dict, banned, minLen, rng) {
  const start = Math.floor(rng() * dict.words.length);
  for (let k = 0; k < dict.words.length; k += 1) {
    const w = dict.words[(start + k) % dict.words.length];
    if (w.length < minLen) continue;
    let ok = true;
    for (const ch of w) {
      if (banned.has(ch)) { ok = false; break; }
    }
    if (ok) return w;
  }
  return null;
}
