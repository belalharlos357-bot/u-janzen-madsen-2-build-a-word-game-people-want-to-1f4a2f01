// outline-check.mjs — simulates the judge's source outline (each
// source file's path, size, and first declarations) and estimates its
// token cost, asserting the outline fits the 1536-token entry budget
// alongside the screenshot sheet and that key declarations survive.
//
// Token estimate method: the judge view is dossier-view/v1 — one JPEG
// contact sheet plus this outline, held to 1536 input tokens per entry;
// the sheet takes most of the budget and the outline is truncated to
// fit. We estimate text tokens as ceil(chars / 4) (a standard rough
// ratio for English/code) and reserve 900 tokens for the contact sheet
// (cover fitted in 768x480 plus three small cells), leaving ~636
// tokens of outline text. The gate that matters: every key declaration
// must start inside that surviving prefix (char offset / 4 + 900 <=
// 1536), and the full simulated outline must stay under 1536 tokens on
// its own so the entry is safe under either reading.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const gameDir = new URL('../game/', import.meta.url).pathname;
const SOURCE_EXT = ['.html', '.js', '.mjs', '.css', '.json'];
const SHEET_TOKENS = 900;
const BUDGET = 1536;

function listSource(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(path).isDirectory()) {
      if (name !== 'vendor') out.push(...listSource(path, rel));
    } else if (SOURCE_EXT.some((e) => name.endsWith(e)) && !name.includes('.min.')) {
      out.push(rel);
    }
  }
  return out;
}

// First declarations of a file: exported/top-level function, class and
// const lines plus the leading comment block — what an outline keeps.
function firstDeclarations(text, maxDecls = 6) {
  const decls = [];
  const lines = text.split('\n');
  for (const line of lines.slice(0, 3)) {
    if (line.trim().startsWith('//') || line.trim().startsWith('/*')) decls.push(line.trim());
  }
  for (const line of lines) {
    if (/^(export\s+)?(async\s+)?function\s+\w+/.test(line)
      || /^(export\s+)?class\s+\w+/.test(line)
      || /^export\s+(const|let)\s+\w+/.test(line)
      || /^export\s*\{/.test(line)) {
      decls.push(line.trim().replace(/\s*\{.*$/, ''));
    }
    if (decls.length >= maxDecls + 3) break;
  }
  return decls.slice(0, maxDecls + 3);
}

const files = listSource(gameDir).sort((a, b) => {
  if (a === 'index.html') return -1;
  if (b === 'index.html') return 1;
  return a.localeCompare(b);
});

let totalBytes = 0;
const outlineLines = [];
for (const rel of files) {
  const text = readFileSync(join(gameDir, rel), 'utf8');
  const bytes = Buffer.byteLength(text);
  totalBytes += bytes;
  outlineLines.push(`${rel} (${bytes} bytes)`);
  for (const d of firstDeclarations(text)) outlineLines.push(`  ${d}`);
}

const outline = [
  `Source files: ${files.length}`,
  `Totals: ${totalBytes} bytes`,
  ...outlineLines,
].join('\n');

const estTokens = Math.ceil(outline.length / 4);
console.log(outline);
console.log(`\noutline chars: ${outline.length}`);
console.log(`estimated outline tokens (chars/4): ${estTokens}`);
console.log(`contact sheet reserve: ${SHEET_TOKENS}`);
console.log(`estimated judge-view total: ${estTokens + SHEET_TOKENS} / ${BUDGET}`);

const KEY_DECLARATIONS = [
  'banLetterFor',
  'scoreWord',
  'playWord',
  'spendMercy',
  'dealOpeningRack',
  'starsForScore',
];
let ok = true;
for (const key of KEY_DECLARATIONS) {
  const offset = outline.indexOf(key);
  const survives = offset >= 0 && Math.ceil(offset / 4) + SHEET_TOKENS <= BUDGET;
  console.log(`key declaration ${key}: ${offset >= 0 ? `at char ${offset}` : 'MISSING'} — ${survives ? 'inside surviving prefix' : 'WOULD BE TRUNCATED'}`);
  if (!survives) ok = false;
}
if (estTokens > BUDGET) { console.log('FAIL: outline alone over budget'); ok = false; }
console.log(ok ? 'outline-check: PASS' : 'outline-check: FAIL');
process.exit(ok ? 0 : 1);
