#!/usr/bin/env node
/*
 * apply-patch.mjs — apply one or more unified diffs (-p1 style) using only Node.js.
 * Strict: every hunk's context and removed lines must match exactly. If any hunk fails,
 * NOTHING is written (all-or-nothing across all patch files).
 *
 * Usage (from project root):
 *   node apply-patch.mjs pcb-scanner-fixes.patch pcb-scanner-fixes-pack2.patch
 *   node apply-patch.mjs --dry-run pcb-scanner-fixes.patch
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const patchFiles = args.filter((a) => a !== '--dry-run');
if (patchFiles.length === 0) {
  console.error('usage: node apply-patch.mjs [--dry-run] <patch> [<patch> ...]');
  process.exit(2);
}

// ---- parse ---------------------------------------------------------------
function stripP1(p) {
  const t = p.split('\t')[0].trim();
  if (t === '/dev/null') return null;
  return t.replace(/^[ab]\//, '');
}

function parsePatch(text, label) {
  const lines = text.split('\n');
  const files = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('--- ')) { i++; continue; }
    const oldPath = stripP1(lines[i].slice(4));
    i++;
    if (!lines[i] || !lines[i].startsWith('+++ ')) throw new Error(`${label}: malformed header near line ${i}`);
    const newPath = stripP1(lines[i].slice(4));
    i++;
    const file = { oldPath, newPath, hunks: [] };
    while (i < lines.length && lines[i].startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]);
      if (!m) throw new Error(`${label}: bad hunk header "${lines[i]}"`);
      const hunk = { oldStart: Number(m[1]), oldCount: m[2] === undefined ? 1 : Number(m[2]), body: [], newNoEol: false };
      i++;
      while (i < lines.length && !lines[i].startsWith('@@') && !lines[i].startsWith('--- ') && !lines[i].startsWith('diff ') && !lines[i].startsWith('Only in ')) {
        const l = lines[i];
        if (l.startsWith('\\')) {
          if (hunk.body.length && hunk.body[hunk.body.length - 1].t !== '-') hunk.newNoEol = true;
          i++; continue;
        }
        if (l === '' && i === lines.length - 1) break;
        const t = l[0];
        if (t === ' ' || t === '-' || t === '+') hunk.body.push({ t, s: l.slice(1) });
        else if (l === '') hunk.body.push({ t: ' ', s: '' }); // tolerate stripped trailing space
        else throw new Error(`${label}: unexpected line in hunk: "${l}"`);
        i++;
      }
      file.hunks.push(hunk);
    }
    files.push(file);
  }
  return files;
}

// ---- apply (in memory) -----------------------------------------------------
function applyHunks(original, hunks, label) {
  // original: array of lines (no trailing empty element)
  let out = original.slice();
  let offset = 0;
  for (const h of hunks) {
    const oldLines = h.body.filter((b) => b.t !== '+').map((b) => b.s);
    const newLines = h.body.filter((b) => b.t !== '-').map((b) => b.s);
    let pos;
    if (oldLines.length === 0) {
      pos = h.oldStart === 0 ? 0 : h.oldStart; // pure insertion
    } else {
      const expected = h.oldStart - 1 + offset;
      pos = findMatch(out, oldLines, expected);
      if (pos < 0) {
        throw new Error(`${label}: hunk at -${h.oldStart} does not match the current file content`);
      }
    }
    out.splice(pos, oldLines.length, ...newLines);
    offset += newLines.length - oldLines.length;
  }
  return out;
}

function findMatch(lines, needle, expected) {
  const fits = (p) => p >= 0 && p + needle.length <= lines.length &&
    needle.every((n, k) => lines[p + k] === n);
  if (fits(expected)) return expected;
  for (let d = 1; d < 2000; d++) {
    if (fits(expected - d)) return expected - d;
    if (fits(expected + d)) return expected + d;
  }
  return -1;
}

// ---- main ------------------------------------------------------------------
const root = process.cwd();
const pending = new Map(); // path -> { content: string | null }  (null = delete)
const readCurrent = (rel) => {
  if (pending.has(rel)) return pending.get(rel).content;
  const abs = path.join(root, rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
};

let totalHunks = 0;
for (const pf of patchFiles) {
  const label = path.basename(pf);
  const text = fs.readFileSync(pf, 'utf8');
  const files = parsePatch(text, label);
  for (const f of files) {
    const rel = f.newPath ?? f.oldPath;
    if (!rel) throw new Error(`${label}: file header with no path`);
    const cur = readCurrent(rel);
    const creating = f.oldPath === null || cur === null;
    if (f.newPath === null) { // deletion
      if (cur === null) throw new Error(`${label}: cannot delete missing file ${rel}`);
      pending.set(rel, { content: null });
      totalHunks += f.hunks.length;
      continue;
    }
    if (creating && f.hunks.some((h) => h.oldCount !== 0 && h.body.some((b) => b.t !== '+'))) {
      throw new Error(`${label}: ${rel} does not exist but the patch expects existing content`);
    }
    const hadTrailing = cur === null ? true : cur.endsWith('\n');
    const base = cur === null || cur === '' ? [] : cur.replace(/\n$/, '').split('\n');
    const result = applyHunks(base, f.hunks, `${label}:${rel}`);
    const lastHunk = f.hunks[f.hunks.length - 1];
    const endsNl = lastHunk && lastHunk.newNoEol ? false : (cur === null ? true : hadTrailing);
    pending.set(rel, { content: result.join('\n') + (result.length && endsNl ? '\n' : '') });
    totalHunks += f.hunks.length;
  }
  console.log(`parsed ${label}: ${files.length} file section(s)`);
}

if (dryRun) {
  console.log(`dry run OK: ${pending.size} file(s), ${totalHunks} hunk(s) would apply. Nothing written.`);
  process.exit(0);
}

for (const [rel, { content }] of pending) {
  const abs = path.join(root, rel);
  if (content === null) { fs.unlinkSync(abs); console.log(`deleted  ${rel}`); continue; }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  console.log(`written  ${rel}`);
}
console.log(`OK: ${pending.size} file(s) updated, ${totalHunks} hunk(s) applied.`);
