// MONSOON GP — the entry program (Node 22, standard library only).
// Copies game/ and screenshots/ from this repository to the output
// directory and writes /output/dossier.json with buildDossier from the
// kit's vendor copy. Outside the grader, MAKEFUN_OUTPUT_DIR stands in
// for /output. Run twice: the result is byte-identical both times.
// SPDX-License-Identifier: MIT
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const root = new URL('.', import.meta.url).pathname;

// The output directory itself may be a bind-mount, so never remove it:
// create it, then delete its entries one by one.
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) {
  rmSync(join(outDir, entry), { recursive: true, force: true });
}

for (const name of ['game', 'screenshots']) {
  const src = join(root, name);
  if (!existsSync(src)) throw new Error(`missing ${name}/ in the repository`);
  cpSync(src, join(outDir, name), { recursive: true });
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

// Sanity: the dossier only matches when the copy is complete, and
// buildDossier throws on a short copy — so reaching this line means the
// game, the screenshots and the dossier all agree.
const gameEntries = readdirSync(join(outDir, 'game'), { recursive: true }).length;
const shotEntries = readdirSync(join(outDir, 'screenshots')).length;
console.log(`MONSOON GP entry written to ${outDir}: ${gameEntries} game entries, ${shotEntries} screenshots, dossier.json ${dossier.length} bytes`);
