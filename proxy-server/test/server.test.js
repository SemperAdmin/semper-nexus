const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { app, upstream, MAX_UPSTREAM_BYTES } = require('../server.js');

let server;
let base;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections(); server.close(); });

const remaining = async (headers) => {
  const res = await fetch(`${base}/api/health`, { headers });
  assert.strictEqual(res.status, 200);
  return Number(res.headers.get('ratelimit-remaining'));
};

test('a forged X-Forwarded-For prefix does not reset the limit', async () => {
  // Render appends the real peer address to whatever the client sent.
  const a = await remaining({ 'X-Forwarded-For': '203.0.113.7, 198.51.100.1' });
  const b = await remaining({ 'X-Forwarded-For': '203.0.113.8, 198.51.100.1' });
  assert.strictEqual(b, a - 1);
});

test('a forged prefix does not reset the limit behind Cloudflare', async () => {
  const edge = { 'CF-Connecting-IP': '198.51.100.20' };
  const a = await remaining({ ...edge, 'X-Forwarded-For': '203.0.113.1, 192.0.2.1' });
  const b = await remaining({ ...edge, 'X-Forwarded-For': '203.0.113.2, 192.0.2.9' });
  assert.strictEqual(b, a - 1);
});

test('different visitors behind the same edge are counted separately', async () => {
  const xff = { 'X-Forwarded-For': '192.0.2.50' };
  const a = await remaining({ ...xff, 'CF-Connecting-IP': '198.51.100.31' });
  const b = await remaining({ ...xff, 'CF-Connecting-IP': '198.51.100.32' });
  assert.strictEqual(a, b);
});

test('health reports the chain length and no address', async () => {
  const text = await (await fetch(`${base}/health`, {
    headers: { 'X-Forwarded-For': '203.0.113.77, 192.0.2.77' }
  })).text();
  const body = JSON.parse(text);
  assert.strictEqual(body.forwardedEntries, 2);
  assert.strictEqual(body.trustProxyHops, 1);
  assert.ok(!text.includes('203.0.113.77') && !text.includes('192.0.2.77'));
});

test('refresh and debug are ignored', async (t) => {
  let calls = 0;
  t.mock.method(upstream, 'get', async () => {
    calls += 1;
    return { data: { totalCount: 1, totalPages: 1, collection: [{ formNumber: 'NAVMC 1', status: 'Active' }] } };
  });
  await fetch(`${base}/api/navmc-forms`);
  const body = await (await fetch(`${base}/api/navmc-forms?refresh=1&debug=1`)).json();
  assert.strictEqual(calls, 1);
  assert.strictEqual(body.totalCount, 1);
  assert.ok(!('sampleItem' in body) && !('upstream' in body));
});

test('an oversized upstream response is refused', async () => {
  assert.strictEqual(upstream.defaults.maxContentLength, MAX_UPSTREAM_BYTES);
  const big = http.createServer((req, res) => {
    res.on('error', () => {});
    res.end(Buffer.alloc(MAX_UPSTREAM_BYTES + 1));
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => big.once('listening', resolve));
  await assert.rejects(upstream.get(`http://127.0.0.1:${big.address().port}/`), /maxContentLength/);
  big.closeAllConnections();
  big.close();
});

test('the generic proxy still refuses other hosts', async () => {
  const res = await fetch(`${base}/api/proxy?url=${encodeURIComponent('https://example.com/')}`);
  assert.strictEqual(res.status, 403);
});
