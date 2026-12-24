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

// --- From a data commit to cloud.gov ---
//
// GitHub Pages is deployed by the data commit's push. The cloud.gov deploy has
// no push trigger, so the data workflow calls it with the commit it pushed.

const deploy = readFileSync(new URL('../.github/workflows/deploy-cloudgov.yml', import.meta.url), 'utf8');

// The text of one job: from its name to the next job.
const job = (text, name) => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => line === `  ${name}:`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => /^ {2}[\w-]+:\s*$/.test(line));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
};

test('the data job reports the commit it pushed', () => {
  const updateData = job(workflow, 'update-data');

  assert.match(updateData, /^ {4}outputs:\n {6}data_commit: \$\{\{ steps\.push\.outputs\.sha \}\}$/m);
  assert.match(updateData, /- name: Commit and push changes\n(?: {8}.*\n)*? {8}id: push\n/);

  const pushed = updateData.indexOf('git push');
  const reported = updateData.indexOf('echo "sha=$(git rev-parse HEAD)" >> $GITHUB_OUTPUT');
  assert.ok(pushed !== -1 && reported > pushed, 'the commit is reported only after the push succeeded');
});

test('a pushed data commit is handed to the cloud.gov deploy', () => {
  const handOff = job(workflow, 'deploy-cloudgov');

  assert.match(handOff, /^ {4}needs: update-data$/m);
  assert.match(handOff, /^ {4}uses: \.\/\.github\/workflows\/deploy-cloudgov\.yml$/m);
  assert.match(handOff, /^ {6}ref: \$\{\{ needs\.update-data\.outputs\.data_commit \}\}$/m);
});

test('the hand-off runs only when a commit was pushed, also when another source failed', () => {
  const condition = /^ {4}if: (.+)$/m.exec(job(workflow, 'deploy-cloudgov'));

  assert.ok(condition, 'the hand-off job has a condition');
  // The data job ends red when a source was not refreshed, after committing
  // the ones that were. A plain `needs` would then skip the deploy.
  assert.match(condition[1], /!cancelled\(\)/);
  assert.match(condition[1], /needs\.update-data\.outputs\.data_commit != ''/);
});

test('the hand-off passes the cloud.gov credentials by name and nothing else', () => {
  const handOff = job(workflow, 'deploy-cloudgov');
  const passed = /^ {4}secrets:\n((?: {6}.+\n?)+)/m.exec(handOff);

  assert.ok(passed, 'secrets are listed one by one, not inherited');
  assert.deepEqual(
    passed[1].trim().split('\n').map(line => line.trim()),
    ['CF_USERNAME: ${{ secrets.CF_USERNAME }}', 'CF_PASSWORD: ${{ secrets.CF_PASSWORD }}']
  );
});

test('the cloud.gov deploy can be called with a commit, and builds that commit', () => {
  assert.match(deploy, /^ {2}workflow_call:\n {4}inputs:\n {6}ref:\n/m);
  assert.match(deploy, /- name: Checkout\n {8}uses: actions\/checkout@.+\n {8}with:\n(?: {10}#.*\n)* {10}ref: \$\{\{ inputs\.ref \}\}\n/);
});

test('the cloud.gov deploy can still be started by hand, and a merge alone does not start it', () => {
  assert.match(deploy, /^ {2}workflow_dispatch:/m);
  assert.doesNotMatch(deploy, /^ {2}push:/m);
});
