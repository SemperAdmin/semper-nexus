// Holds the local helper, its starter, the served copies and the page's
// constants to each other. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

await import('../lib/genai.js');
const G = globalThis.NexusGenAI;

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url));
const exists = (p) => fs.existsSync(new URL('../' + p, import.meta.url));

test('the port in lib/genai.js equals DEFAULT_PORT in the Python host', () => {
  const py = read('host-python/semper_nexus_host.py').toString('utf8');
  const m = /^DEFAULT_PORT = (\d+)$/m.exec(py);
  assert.ok(m, 'DEFAULT_PORT not found');
  assert.equal(G.HOST_DEFAULT_PORT, Number(m[1]));
  assert.equal(G.HOST_DEFAULT_ORIGIN, `http://127.0.0.1:${m[1]}`);
});

test('the script and starter names in lib/genai.js are the files in host-python/', () => {
  assert.ok(exists('host-python/' + G.HOST_SCRIPT_NAME));
  assert.ok(exists('host-python/' + G.HOST_LAUNCHER_NAME));
  assert.ok(G.HOST_LAUNCH_COMMAND.includes(G.HOST_SCRIPT_NAME));
});

test('SITE_URL in the host and the cloud.gov URL in the page agree', () => {
  const py = read('host-python/semper_nexus_host.py').toString('utf8');
  assert.ok(py.includes(`\nSITE_URL = "${G.CLOUDGOV_URL}"\n`));
  assert.equal(G.HOST_SCRIPT_PUBLIC_URL, `${G.CLOUDGOV_URL}/downloads/${G.HOST_SCRIPT_NAME}`);
});

test('the starter is CRLF, ASCII only, and names the port and the script', () => {
  const bat = read('host-python/' + G.HOST_LAUNCHER_NAME);
  assert.ok(bat.every((b) => b < 128), 'non-ASCII byte in .bat');
  const text = bat.toString('ascii');
  assert.ok(!/(^|[^\r])\n/.test(text), 'bare LF in .bat');
  assert.ok(text.includes('\r\n'));
  assert.ok(text.includes('8767'));
  assert.ok(text.includes(G.HOST_SCRIPT_NAME));
  assert.ok(text.includes('where $PATH:python.exe $PATH:py.exe'), 'PATH-only python lookup');
});

test('the Python host is LF and ASCII', () => {
  const py = read('host-python/semper_nexus_host.py');
  assert.ok(!py.includes(13), 'CR in .py');
  assert.ok(py.every((b) => b < 128));
});

test('the build copies the helper and starter from host-python/ to downloads/', () => {
  const cfg = read('vite.config.js').toString('utf8');
  for (const name of [G.HOST_SCRIPT_NAME, G.HOST_LAUNCHER_NAME]) {
    assert.ok(cfg.includes(`src: 'host-python/${name}', dest: 'downloads'`), name);
  }
});

// Needs a build: `npx vite build --base=/`. CI builds first. Skipped locally
// when dist/ has no downloads/ yet.
for (const name of ['semper_nexus_host.py', 'start_semper_nexus_host.bat']) {
  test(`dist/downloads/${name} is byte-identical to host-python/${name}`, { skip: !exists('dist/downloads/' + name) }, () => {
    assert.ok(read('dist/downloads/' + name).equals(read('host-python/' + name)));
  });
}

const metaCsp = () => {
  const html = read('index.html').toString('utf8');
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html);
  assert.ok(csp, 'meta CSP not found');
  return csp[1];
};

test('the page CSP allows connections to self, so same-origin /api works', () => {
  const connect = /connect-src([^;]*);/.exec(metaCsp());
  assert.ok(connect && /'self'/.test(connect[1]));
});

test('the helper CSP names every https feed host the page CSP names', () => {
  const meta = /connect-src([^;]*);/.exec(metaCsp())[1];
  const py = read('host-python/semper_nexus_host.py').toString('utf8');
  const hosts = meta.split(/\s+/).filter((t) => t.startsWith('https://'));
  assert.ok(hosts.length >= 8);
  for (const h of hosts) {
    assert.ok(py.includes(h), `${h} missing from the helper CSP`);
  }
});

test('the service worker leaves /api/ to the network', () => {
  const sw = read('service-worker.js').toString('utf8');
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\)\s*\{\s*return;/);
});

test('.gitattributes pins .bat to CRLF and .py to LF', () => {
  const ga = read('.gitattributes').toString('utf8');
  assert.match(ga, /^\*\.bat text eol=crlf\r?$/m);
  assert.match(ga, /^\*\.py text eol=lf\r?$/m);
});
