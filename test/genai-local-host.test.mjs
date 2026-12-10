// Holds the local helper, its starter and the page's constants to each other,
// and checks that no helper file is shipped while downloads are disabled. Run: npm test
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

test('the build ships no helper files while downloads are disabled', () => {
  assert.equal(G.HELPER_DOWNLOAD_ENABLED, false);
  const cfg = read('vite.config.js').toString('utf8');
  const code = cfg.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(!/host-python/.test(code), 'vite.config.js copies from host-python/');
  assert.ok(!/downloads/.test(code), 'vite.config.js copies into downloads/');
  assert.ok(!code.includes(G.HOST_SCRIPT_NAME));
  assert.ok(!code.includes(G.HOST_LAUNCHER_NAME));
  assert.ok(!exists('public'), 'public/ would be copied into dist/');
});

test('with downloads disabled no download URL is produced', () => {
  assert.equal(G.hostDownloadHref(G.HOST_SCRIPT_NAME), '');
  assert.equal(G.hostDownloadHref(G.HOST_LAUNCHER_NAME), '');
});

test('the setup panel returns the notice before it renders any helper link', () => {
  // The full GunnyBot UI moved from app.js to lib/gunnybot-ui.js, which only
  // GENAI_ENABLED=true builds include.
  const app = read('lib/gunnybot-ui.js').toString('utf8');
  const start = app.indexOf('function buildGenAiSetup()');
  const end = app.indexOf('function buildGenAiForm()');
  const fn = app.slice(start, end);
  const gate = fn.indexOf('if (!G.HELPER_DOWNLOAD_ENABLED)');
  assert.ok(gate > 0, 'flag gate missing');
  const notice = fn.slice(gate, fn.indexOf('return wrap;', gate)).replace('HELPER_DOWNLOAD_ENABLED', '');
  assert.ok(notice.includes('not available for download until this app is approved'));
  assert.ok(!/\.(py|bat)\b|HOST_SCRIPT|HOST_LAUNCH|hostDownloadHref|download|127\.0\.0\.1:\d|PowerShell/i.test(notice.replace(/not available for download/, '')),
    'notice branch mentions a helper file, link or run step');
  // Every link and command is built after the gate.
  for (const needle of ['hostDownloadHref', 'HOST_SCRIPT_PUBLIC_URL', 'HOST_LAUNCH_COMMAND']) {
    assert.ok(fn.indexOf(needle) > gate, `${needle} is built before the flag gate`);
  }
});

// If a build exists, it must hold no helper files.
for (const name of ['semper_nexus_host.py', 'start_semper_nexus_host.bat']) {
  test(`dist/ has no ${name}`, () => {
    assert.ok(!exists('dist/downloads/' + name));
    assert.ok(!exists('dist/' + name));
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

// POA&M 05: GunnyBot is absent from default builds.
const NOTICE = [
  'GunnyBot helper not yet available',
  'GunnyBot explains your work using GenAI.mil through a small helper that runs on your own computer. ' +
    'The helper is not available for download until this app is approved for official use.',
  'How it would work: the helper runs only on your computer, talks only to GenAI.mil, and keeps your key in memory only.'
];
const joined = (src) => src.replace(/'\s*\+\s*'/g, '');

for (const file of ['app.js', 'lib/gunnybot-ui.js']) {
  test(`${file} carries the approved notice text verbatim`, () => {
    const src = joined(read(file).toString('utf8'));
    for (const line of NOTICE) {
      assert.ok(src.includes(line), `${file} is missing: ${line}`);
    }
  });
}

test('the default notice in app.js has no input, button, link or GenAI call', () => {
  const app = read('app.js').toString('utf8');
  const fn = app.slice(app.indexOf('function buildGunnyBotNotice()'), app.indexOf('function closeGunnyBotNotice()'));
  assert.ok(fn.length > 0);
  assert.ok(!/createElement\('(a|button|input|textarea|select|form)'\)/.test(fn));
  assert.ok(!/NexusGenAI|fetch\(|href/.test(fn));
});

test('app.js holds no GenAI client code and no local address', () => {
  const app = read('app.js').toString('utf8');
  for (const s of ['api.genai.mil', '127.0.0.1', 'localhost', ':8767', 'G.chat', 'setKey', 'listModels']) {
    assert.ok(!app.includes(s), `app.js contains ${s}`);
  }
});

test('index.html loads no GenAI script and its CSP names no local or GenAI host', () => {
  const html = read('index.html').toString('utf8');
  assert.ok(!/lib\/genai\.js|lib\/gunnybot-ui\.js/.test(html), 'GenAI script tag in index.html');
  const connect = /connect-src([^;]*);/.exec(metaCsp())[1];
  assert.ok(!/localhost|127\.0\.0\.1|genai\.mil|\[::1\]/i.test(connect), connect);
});

test('vite.config.js gates the GenAI files on GENAI_ENABLED === "true"', () => {
  const cfg = read('vite.config.js').toString('utf8');
  assert.match(cfg, /const GENAI_ENABLED = process\.env\.GENAI_ENABLED === 'true';/);
  assert.match(cfg, /new Set\(\['genai\.js', 'gunnybot-ui\.js'\]\)/);
});
