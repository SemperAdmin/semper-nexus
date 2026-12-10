// The POA&M 05 build guard: scripts/check-genai-strings.mjs must fail on a
// planted forbidden string and pass on a clean directory. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check-genai-strings.mjs', import.meta.url));
const { FORBIDDEN } = await import('../scripts/check-genai-strings.mjs');

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genai-guard-'));
  fs.mkdirSync(path.join(dir, 'lib', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>clean</title>');
  fs.writeFileSync(path.join(dir, 'lib', 'app.js'), 'console.log("https://usmc-directives-proxy.onrender.com");');
  return dir;
}

const run = (dir) => spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });

test('passes on a clean directory', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
});

for (const s of FORBIDDEN) {
  test(`fails when a nested file contains ${s}`, (t) => {
    const dir = tempDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const planted = path.join(dir, 'lib', 'deep', 'planted.js');
    fs.writeFileSync(planted, `const u = "http://x${s}/y";`);
    const r = run(dir);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('planted.js'), r.stderr);
    assert.ok(r.stderr.includes(s), r.stderr);
  });
}

test('fails on a string inside a binary file', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bytes = Buffer.concat([Buffer.from([0, 255, 254, 1]), Buffer.from('api.genai.mil', 'latin1'), Buffer.from([0, 128])]);
  fs.writeFileSync(path.join(dir, 'blob.bin'), bytes);
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('blob.bin'));
});
