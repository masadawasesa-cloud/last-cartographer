// LAST CARTOGRAPHER — the hand-in program (Node 22, standard library only).
//
// What it does, in order: copy this repository's game/ and screenshots/
// into the output folder, then ask the vendored make.fun library to write
// /output/dossier.json — the summary the judge reads — from exactly what
// was copied. The grader runs it in its own container with /output as the
// target; anywhere else, MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Play it first with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps the scorer enforces. The text cap shapes the dossier's bytes;
// the rest refuse an entry the scorer would refuse — more than 4
// screenshots, or one over 256 KiB; game/ over 993 files or 48 MiB, or a
// path over 1,000 bytes. game/ counts beside /output's own 1,000-entry cap,
// which its screenshots/ and dossier.json share, so the game is kept small
// enough to leave them room.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(source: string, target: string): void {
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
}

function countFiles(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    total += entry.isDirectory() ? countFiles(path) : 1;
  }
  return total;
}

function handIn(): void {
  copyTree(join(repoRoot, 'game'), join(outDir, 'game'));
  const shots = join(repoRoot, 'screenshots');
  if (existsSync(shots)) copyTree(shots, join(outDir, 'screenshots'));
  else mkdirSync(join(outDir, 'screenshots'), { recursive: true });
}

function writeDossier(): number {
  try {
    const text = buildDossier(outDir, caps);
    const path = join(outDir, 'dossier.json');
    writeFileSync(path, text);
    return statSync(path).size;
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // buildDossier stops at its first refusal. The grader keeps a run's
    // output from you, so a local run (above) is where you read this.
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
    return -1;
  }
}

handIn();
const dossierBytes = writeDossier();
if (dossierBytes >= 0) {
  const shots = readdirSync(join(outDir, 'screenshots')).filter((n) => !n.startsWith('.'));
  console.log(
    `LAST CARTOGRAPHER handed in: ${countFiles(join(outDir, 'game'))} game files, ` +
    `${shots.length} screenshot(s) (${shots.join(', ')}), dossier.json ${dossierBytes} bytes.`,
  );
}
