// LAST CARTOGRAPHER — hand-in program (Node 22, standard library only).
//
// The grader runs this file in its own container and reads the folder it
// fills: a copy of game/, a copy of screenshots/, and dossier.json — the
// judge-facing summary the vendored make.fun library builds from those
// copies. The target folder is /output in the grader; anywhere else,
// MAKEFUN_OUTPUT_DIR names it instead:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// To play the game itself: `node serve.ts`, then http://localhost:8080.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

// The repository root is this file's own directory, so the program works
// from any working directory the grader chooses to start it in.
const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The limits the scorer enforces, handed to buildDossier verbatim. The
// text cap shapes the dossier's bytes; the rest refuse an entry the
// scorer would refuse anyway — more than 4 screenshots or one over
// 256 KiB, a game/ tree over 993 files or 48 MiB, a path over 1,000
// bytes. game/ also counts beside the output folder's own 1,000-entry
// cap, which screenshots/ and dossier.json share, so the game is kept
// small enough to leave them room.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Copy one tree of the repository into the output folder, creating the
// destination (and any parents) first.
function stageTree(name: string): void {
  const target = join(outDir, name);
  mkdirSync(target, { recursive: true });
  cpSync(join(repoRoot, name), target, { recursive: true });
}

// Stage everything the dossier is built from. Screenshots are optional
// in the repository; the output folder still gets the directory, empty,
// so the dossier builder sees the same shape either way. The game tree
// is not optional: without it there is nothing to hand in, so fail here
// with a readable message instead of a raw copy error from deeper down.
function stageHandIn(): boolean {
  if (!existsSync(join(repoRoot, 'game'))) {
    console.error('main.ts: no game/ directory beside main.ts — nothing to hand in.');
    process.exitCode = 1;
    return false;
  }
  stageTree('game');
  if (existsSync(join(repoRoot, 'screenshots'))) {
    stageTree('screenshots');
  } else {
    mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  }
  return true;
}

// Count regular files under a directory, recursively — used only for the
// summary line, never for any decision.
function countFiles(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    total += entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1;
  }
  return total;
}

// Names of the staged screenshots, dotfiles excluded, in directory order.
function stagedShots(): string[] {
  return readdirSync(join(outDir, 'screenshots')).filter((name) => !name.startsWith('.'));
}

// Build the dossier from the staged copies and write it beside them.
// Returns the dossier's size in bytes, or -1 when the builder refuses:
// a DossierError means the entry itself is out of bounds, so the refusal
// is reported and turned into a failing exit code rather than a crash.
// Anything else is a real defect and propagates.
function produceDossier(): number {
  let text: string;
  try {
    text = buildDossier(outDir, caps);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
    return -1;
  }
  const path = join(outDir, 'dossier.json');
  writeFileSync(path, text);
  return statSync(path).size;
}

if (stageHandIn()) {
  const dossierBytes = produceDossier();
  if (dossierBytes >= 0) {
    const shots = stagedShots();
    console.log(
      `LAST CARTOGRAPHER handed in: ${countFiles(join(outDir, 'game'))} game files, ` +
      `${shots.length} screenshot(s) (${shots.join(', ')}), dossier.json ${dossierBytes} bytes.`,
    );
  }
}
