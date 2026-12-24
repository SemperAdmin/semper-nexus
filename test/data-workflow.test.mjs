import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Update Static Data job runs the fetch scripts one at a time, so that
// one source failing does not stop the rest. `npm run fetch-static` runs the
// same scripts as one chain from a workstation. These tests keep the two
// lists the same.

const workflow = readFileSync(new URL('../.github/workflows/update-fa-checklists.yml', import.meta.url), 'utf8');
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;

const chain = scripts['fetch-static'].split('&&').map(part => part.trim().replace(/^npm run /, ''));

test('the data job runs the same scripts, in the same order, as npm run fetch-static', () => {
  const loop = /for task in ([^;]+); do/.exec(workflow);

  assert.ok(loop, 'the fetch step loops over the scripts');
  assert.deepEqual(loop[1].trim().split(/\s+/), chain);
});

test('every script in that list is defined in package.json', () => {
  assert.deepEqual(chain.filter(name => !scripts[name]), []);
});
