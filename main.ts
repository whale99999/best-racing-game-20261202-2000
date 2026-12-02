// main.ts — hands in Ember Coast Grand Prix (Node 22, standard library only).
//
// The game is plain static files under game/ (index.html plus ES modules,
// no library, no network request). This program copies game/ and
// screenshots/ from beside itself to /output (or $MAKEFUN_OUTPUT_DIR) and
// writes /output/dossier.json with buildDossier from vendor/makefun-game.ts,
// the summary the judge reads.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The program runs twice in the grader and both runs must write the same
// bytes; it only copies files and writes the dossier, so it does.

import { cpSync, existsSync, mkdirSync, writeFileSync, readdirSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition: text is capped at 160 KiB, at
// most 4 screenshots of 256 KiB each, game/ at most 993 entries / 48 MiB,
// paths at most 1000 bytes. buildDossier enforces them; the report below
// lists every breach at once instead of stopping at the first.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntry() {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
  if (existsSync(join(repoRoot, 'screenshots'))) {
    mkdirSync(join(outDir, 'screenshots'), { recursive: true });
    cpSync(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
  }
}

copyEntry();

try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
  console.log('main.ts: dossier.json written.');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(outDir, caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: every breach buildDossier would find, at once ----

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function isDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function listDir(path: string, label: string, found: string[]) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    found.push(`dossier: ${label} cannot be read`);
    return [];
  }
}

// Walk game/ the way buildDossier does and note each cap or rule breach.
function checkGame(dir: string, found: string[]) {
  const gameDir = join(dir, 'game');
  if (!isDir(gameDir)) {
    found.push('dossier: game/ is missing or not a directory (static files, index.html at its root)');
    return;
  }
  const files: { path: string; bytes: number }[] = [];
  let entries = 0;
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    const here = rel === '' ? gameDir : join(gameDir, rel);
    for (const e of listDir(here, `game/${rel}`, found)) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
        found.push(`dossier cap: game/${path} is a path of ${fmt(Buffer.byteLength(path))} bytes (max ${fmt(caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)})`);
      }
      entries++;
      const st = lstatSync(join(gameDir, path));
      if (st.isDirectory()) stack.push(path);
      else if (st.isFile()) files.push({ path, bytes: st.size });
      else found.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
    }
  }
  if (entries > (caps.game_max_files ?? Infinity)) {
    found.push(`dossier cap: game/ has ${fmt(entries)} files and directories (max ${fmt(caps.game_max_files!)})`);
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > (caps.game_max_bytes ?? Infinity)) {
    found.push(`dossier cap: game/'s files come to ${fmt(total)} bytes (max ${fmt(caps.game_max_bytes!)})`);
  }
  const index = files.find((f) => f.path === 'index.html');
  if (!index) found.push('dossier: game/index.html is missing (the page a browser opens, at game/\'s root)');
  else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    found.push(`dossier cap: game/index.html is ${fmt(index.bytes)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`);
  }
}

// Check screenshots/: count, names, size, PNG/JPEG magic bytes.
function checkScreenshots(dir: string, found: string[]) {
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory (it holds the game screenshots, the first by name the cover)');
    return;
  }
  const shots = listDir(shotsDir, 'screenshots/', found)
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  if (shots.length > maxShots) {
    found.push(`dossier cap: screenshots/ has ${fmt(shots.length)} files (max ${fmt(maxShots)}): ${shots.join(', ')}`);
  }
  for (const name of shots) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    }
    const path = join(shotsDir, name);
    if (lstatSync(path).size > maxShotBytes) {
      found.push(`dossier cap: screenshots/${name} is ${fmt(lstatSync(path).size)} bytes (max ${fmt(maxShotBytes)})`);
    }
    const head = readFileSync(path).subarray(0, 8);
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) {
      found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
    }
  }
}

function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    checkGame(dir, found);
    checkScreenshots(dir, found);
  } catch {
    // A file that went away mid-walk: buildDossier's own words still follow.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
