#!/usr/bin/env node
// CI guard for POA&M 05: GunnyBot (GenAI.mil) must be absent from production
// builds. Scans every file under a build output directory (text, and binary
// read as latin1) and exits 1 if any forbidden string is present, printing
// each file and string. Plain Node, no dependencies.
//
// Usage: node scripts/check-genai-strings.mjs [dir]   (default: dist)
//
// No allow-list: every hit fails the check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORBIDDEN = [
  'api.genai.mil',
  '127.0.0.1',
  'localhost:87',
  ':8443',
  ':8765',
  ':8766',
  ':8767',
  ':8768'
];

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

// Returns [{ file, string }] for every forbidden string found under dir.
export function scan(dir) {
  const hits = [];
  for (const file of walk(dir)) {
    const text = fs.readFileSync(file).toString('latin1');
    for (const s of FORBIDDEN) {
      if (text.includes(s)) {
        hits.push({ file, string: s });
      }
    }
  }
  return hits;
}

function main() {
  const dir = path.resolve(process.argv[2] || 'dist');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`check-genai-strings: ${dir} is not a directory. Build first.`);
    process.exit(2);
  }
  const hits = scan(dir);
  if (hits.length > 0) {
    for (const h of hits) {
      console.error(`${path.relative(process.cwd(), h.file)}: ${h.string}`);
    }
    console.error(`check-genai-strings: FAIL, ${hits.length} forbidden string(s) in ${dir}`);
    process.exit(1);
  }
  console.log(`check-genai-strings: OK, no forbidden strings in ${dir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
