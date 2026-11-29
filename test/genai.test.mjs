// Tests for lib/genai.js: the GenAI.mil client, key store, PII screen, prompts.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

await import('../lib/genai.js');
const G = globalThis.NexusGenAI;

const HELPER = 'http://127.0.0.1:8767';
const PUBLIC = 'https://nexus.app.cloud.gov';

function setOrigin(origin) {
  globalThis.location = { origin };
}

// Replace fetch with a recorder. `respond` returns a Response or throws.
function mockFetch(respond) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return calls;
}

function reply(status, body, headers = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}

test.beforeEach(() => {
  setOrigin(HELPER);
  G.clearKey();
});

test('screen asks, never blocks, on SSN and EDIPI patterns (SemperScribe baseline)', () => {
  for (const [text, finding] of [
    ['my ssn is 123-45-6789', 'Possible SSN detected'],
    ['ssn 123 45 6789', 'Possible SSN detected'],
    ['ssn 123456789', 'Possible SSN (nine digits, unseparated)'],
    ['EDIPI 1234567890 asked', 'Possible EDIPI detected']
  ]) {
    const r = G.scanForSensitiveData(text);
    assert.equal(r.blocked, false, text);
    assert.equal(r.warn, true, text);
    assert.ok(r.findings.includes(finding), text);
    assert.match(r.message, /press Ask again to send anyway/);
  }
  assert.match(G.DATA_RULE, /CUI and PII/);
  assert.match(G.DATA_RULE, /not authorized for PHI/);
});

test('screen does not check health keywords and passes a clean question', () => {
  for (const text of ['What does the MARADMIN say about medical separation?', 'Branch Health Clinic hours', 'Which of these covers reserve leave?']) {
    const r = G.scanForSensitiveData(text);
    assert.deepEqual([r.blocked, r.warn, r.message], [false, false, ''], text);
  }
});

test('unlock link is trusted only on https://genai.mil/stark/ with no fragment', () => {
  assert.equal(G.trustedUnlockUrl('https://genai.mil/stark/unlock?id=1'), 'https://genai.mil/stark/unlock?id=1');
  for (const bad of [
    'https://genai.mil/stark/unlock#frag',
    'http://genai.mil/stark/unlock',
    'https://genai.mil.evil.example/stark/unlock',
    'https://evil.example/stark/',
    'https://genai.mil:8443/stark/unlock',
    'https://user@genai.mil/stark/unlock',
    'https://genai.mil/other',
    'javascript:alert(1)',
    '',
    null,
    42,
  ]) {
    assert.equal(G.trustedUnlockUrl(bad), '', String(bad));
  }
});

test('401 shows the unlock link only when trusted, else the STARK page', () => {
  const good = G.describeHttpError(
    401,
    JSON.stringify({ error: { message: 'key locked', unlock_url: 'https://genai.mil/stark/unlock' } }),
    null,
    'sk-test-key-123'
  );
  assert.match(good, /https:\/\/genai\.mil\/stark\/unlock/);
  const bad = G.describeHttpError(
    401,
    JSON.stringify({ error: { message: 'key locked', unlock_url: 'https://evil.example/stark/' } }),
    null,
    'sk-test-key-123'
  );
  assert.ok(!bad.includes('evil.example'));
  assert.ok(bad.includes('https://genai.mil/stark/user-ui'));
});

test('host error text is shown verbatim and the request id is appended', () => {
  const msg = G.describeHttpError(502, JSON.stringify({ error: 'Cause and fix, as the host wrote it.' }), 'req-9', 'k');
  assert.equal(msg, 'Cause and fix, as the host wrote it. Quote request ID req-9 on a STARK support ticket.');
});

test('the key is redacted from error text', () => {
  const msg = G.describeHttpError(500, JSON.stringify({ error: 'bad key sk-secret-1 here' }), null, 'sk-secret-1');
  assert.ok(!msg.includes('sk-secret-1'));
});

test('loopback detection', () => {
  for (const h of ['127.0.0.1', '127.9.9.9', 'localhost', '[::1]', '::1']) {
    assert.equal(G.isLoopback(h), true, h);
  }
  for (const h of ['nexus.app.cloud.gov', '128.0.0.1', '127.0.0.256', '10.0.0.1', '127.0.0.1.evil.example']) {
    assert.equal(G.isLoopback(h), false, h);
  }
  assert.equal(G.loopbackApiBase(), HELPER + '/api');
  setOrigin(PUBLIC);
  assert.equal(G.loopbackApiBase(), null);
  setOrigin('file://');
  assert.equal(G.loopbackApiBase(), null);
});

test('off loopback, chat and listModels refuse and make no request', async () => {
  const calls = mockFetch(() => reply(200, {}));
  setOrigin(PUBLIC);
  const c = await G.chat({ apiKey: 'sk-test-key-123', model: G.DEFAULT_MODEL, messages: [{ role: 'user', content: 'x' }] });
  const m = await G.listModels('sk-test-key-123');
  assert.equal(c.ok, false);
  assert.equal(m.ok, false);
  assert.match(c.error, /^Blocked\./);
  assert.equal(calls.length, 0);
});

test('chat posts once to the helper origin, non-streaming, with the key', async () => {
  const calls = mockFetch(() =>
    reply(200, { choices: [{ message: { content: 'An answer.' } }] }, { 'x-request-id': 'r1' })
  );
  const r = await G.chat({ apiKey: 'k1', model: G.DEFAULT_MODEL, messages: [{ role: 'user', content: 'q' }] });
  assert.deepEqual(r, { ok: true, text: 'An answer.', requestId: 'r1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, HELPER + '/api/v1/chat/completions');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, 'Bearer k1');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.stream, false);
  assert.equal(body.model, G.DEFAULT_MODEL);
});

test('a failed chat is never retried: one fetch on an HTTP error and on a network error', async () => {
  let calls = mockFetch(() => reply(503, { error: 'Connect to the government network.' }, { 'x-request-id': 'r2' }));
  let r = await G.chat({ apiKey: 'sk-test-key-123', model: G.DEFAULT_MODEL, messages: [] });
  assert.equal(calls.length, 1);
  assert.equal(r.ok, false);
  assert.match(r.error, /^Connect to the government network\./);
  assert.match(r.error, /r2/);

  calls = mockFetch(() => {
    throw new TypeError('Failed to fetch');
  });
  r = await G.chat({ apiKey: 'sk-test-key-123', model: G.DEFAULT_MODEL, messages: [] });
  assert.equal(calls.length, 1);
  assert.match(r.error, /^Could not reach the local helper/);
});

test('assist-lane models are refused when a system message is present, with no request', async () => {
  const calls = mockFetch(() => reply(200, {}));
  const r = await G.chat({
    apiKey: 'sk-test-key-123',
    model: 'gemini-3.8-flash',
    messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }],
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /assist-lane/);
  assert.equal(calls.length, 0);
});

test('listModels hides assist-lane models and is a single GET', async () => {
  const calls = mockFetch(() =>
    reply(200, { data: [{ id: 'gemini-3.8-flash' }, { id: 'gemini-3.8-flash-withtools' }, { id: 'gemini-4-neon' }] })
  );
  const r = await G.listModels('sk-test-key-123');
  assert.deepEqual(r, { ok: true, models: ['gemini-3.8-flash-withtools'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, HELPER + '/api/v1/models');
  assert.equal(calls[0].init.method, 'GET');
});

test('the key lives in memory only', () => {
  G.setKey('  abc  ');
  assert.equal(G.getKey(), 'abc');
  assert.equal(G.hasKey(), true);
  G.clearKey();
  assert.equal(G.getKey(), null);
  G.setKey('   ');
  assert.equal(G.hasKey(), false);
  const src = fs.readFileSync(new URL('../lib/genai.js', import.meta.url), 'utf8');
  assert.ok(!/(localStorage|sessionStorage|indexedDB|document\.cookie)\s*[.[]/.test(src.replace(/\/\/.*$/gm, '')));
});

test('Explain prompt carries the card text, trimmed, and the plain-language rules', () => {
  const item = {
    id: 'MARADMIN 001/26',
    type: 'maradmin',
    subject: 'Leave policy update',
    summary: 'Leave policy update.',
    description: '<p>' + 'x'.repeat(20000) + '</p>',
    pubDateObj: new Date('2026-01-05T00:00:00Z'),
    link: 'https://www.marines.mil/x',
  };
  const [sys, user] = G.buildExplainMessages(item);
  assert.equal(sys.role, 'system');
  assert.match(sys.content, /plain language for a Marine/);
  assert.match(sys.content, /Open and read that URL/);
  assert.match(sys.content, /If you cannot open it, say so/);
  assert.match(sys.content, /not enough/);
  assert.match(sys.content, /check the source document/);
  assert.match(user.content, /Number: MARADMIN 001\/26/);
  assert.match(user.content, /Date: 2026-01-05/);
  assert.ok(!user.content.includes('<p>'));
  assert.ok(user.content.length < G.EXPLAIN_MAX_CHARS + 200);
  assert.match(user.content, /\[text cut\]/);
});

test('Ask prompt numbers the top 8 items as excerpts and demands citations', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `ID ${i + 1}`, type: 'almar', subject: `Subject ${i + 1}` }));
  const [sys, user] = G.buildAskMessages('What changed?', items);
  assert.equal(user.content, 'What changed?');
  assert.match(sys.content, /Answer only from the numbered excerpts/);
  assert.match(sys.content, /\[2\]/);
  assert.match(sys.content, /Not in the current results/);
  assert.match(sys.content, /\[8\]\nNumber: ID 8/);
  assert.ok(!sys.content.includes('[9]'));
  assert.ok(!sys.content.includes('ID 9'));
  assert.equal(G.pickAskItems(items).length, 8);
});

test('answers are shown as plain text: Markdown markers are stripped, citations kept', () => {
  assert.equal(G.toPlainText('### **MCO 1610.7B Verification Flags**\n1. **Sentence Fragment (Grammar/Clarity):**\n   * *Draft:* *"In mission accomplishment, MRO results achieved."*\n   * *Issue:* Lacks an active verb.\n\n---\n\n* The phrase *"during the reporting period"* appears twice. See [the order](https://example.mil/x) and cite [2].\nUse `snake_case_name` as is.'), 'MCO 1610.7B Verification Flags\n1. Sentence Fragment (Grammar/Clarity):\n   - Draft: "In mission accomplishment, MRO results achieved."\n   - Issue: Lacks an active verb.\n\n- The phrase "during the reporting period" appears twice. See the order (https://example.mil/x) and cite [2].\nUse snake_case_name as is.');
});

test('follow-up keeps the card, its explanation and earlier turns, then asks the new question', () => {
  const item = { id: 'MARADMIN 574/26', subject: 'CY27 boards', type: 'maradmin' };
  const turns = [
    { role: 'assistant', content: 'It announces the CY27 boards.' },
    { role: 'user', content: 'Who is eligible?' },
    { role: 'assistant', content: 'The text does not say.' },
    { role: 'system', content: 'ignored' }
  ];
  const msgs = G.buildFollowupMessages(item, turns, 'When are applications due?');
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[1].content, /MARADMIN 574\/26/);
  assert.deepEqual(msgs.slice(2).map((m) => m.role), ['assistant', 'user', 'assistant', 'user']);
  assert.match(msgs[msgs.length - 1].content, /Follow-up question about this same item: When are applications due\?/);
  const many = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: 't' + i }));
  assert.equal(G.buildFollowupMessages(item, many, 'q').length, 2 + 12 + 1);
});

test('Explain passes the official https link early, and drops non-https links', () => {
  const long = 'x'.repeat(20000);
  const [, user] = G.buildExplainMessages({ id: 'MARADMIN 574/26', type: 'maradmin', subject: long, link: 'https://www.marines.mil/News/Messages/Messages-Display/Article/1/' });
  assert.match(user.content, /Full message URL: https:\/\/www\.marines\.mil\/News\/Messages\/Messages-Display\/Article\/1\//);
  const [, user2] = G.buildExplainMessages({ id: 'X', link: 'javascript:alert(1)' });
  assert.ok(!/Full message URL/.test(user2.content));
});
