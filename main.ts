// BANWORD hand-in program (Node standard library only).
// Copies game/ and screenshots/ from beside this file into the output directory and writes
// dossier.json with the vendored make.fun library. Runs identically in the grader sandbox
// (repo read-only at /bot, cwd=/, output at /output) and locally via MAKEFUN_OUTPUT_DIR.
// Output is deterministic: fixed file copies, fixed permissions, no timestamps.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = import.meta.dirname;
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Normalise permissions so two runs write identical trees: directories 0755, files 0644.
function normalisePermissions(dir: string): void {
  chmodSync(dir, 0o755);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) normalisePermissions(path);
    else if (statSync(path).isFile()) chmodSync(path, 0o644);
  }
}
normalisePermissions(join(out, 'game'));
normalisePermissions(join(out, 'screenshots'));

// The scorer's caps: only text_max_bytes shapes the dossier bytes; the others refuse an
// entry the scorer would refuse anyway.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  chmodSync(join(out, 'dossier.json'), 0o644);
  console.log('BANWORD: game/, screenshots/ and dossier.json written to ' + out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('BANWORD: buildDossier refused this entry: ' + err.message);
  console.error('Check: screenshots/ holds 3-4 PNG/JPEG files of at most 256 KiB each,');
  console.error('game/index.html exists, and game/ stays within 993 entries / 48 MiB.');
  process.exitCode = 1;
}
