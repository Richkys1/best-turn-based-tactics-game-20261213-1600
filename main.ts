// main.ts — Emberfall Tactics entrypoint for the make.fun grader.
// Copies game/ and screenshots/ from this repository into the output
// directory (MAKEFUN_OUTPUT_DIR outside the grader, /output inside it)
// and writes dossier.json with the kit's buildDossier, byte for byte.
// Node 22 standard library only; never deletes the output directory
// itself (in the grader it is a mount whose parent is read-only) —
// stale contents are cleared child by child instead.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outDir, { recursive: true });
for (const child of readdirSync(outDir)) {
  rmSync(join(outDir, child), { recursive: true, force: true });
}

for (const part of ['game', 'screenshots']) {
  const src = join(repoRoot, part);
  if (!existsSync(src)) throw new Error(`missing ${part}/ in repository`);
  cpSync(src, join(outDir, part), { recursive: true });
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log(`Emberfall Tactics: dossier.json ${dossier.length} bytes written to ${outDir}`);
