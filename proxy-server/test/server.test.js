const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { app, upstream, MAX_UPSTREAM_BYTES, resetFeedCaches } = require('../server.js');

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

test('the generic proxy checks every redirect hop', async (t) => {
  // The route accepts only https on allowlisted hosts, so the first request is
  // pointed at a local stub here. Everything after that is the real client:
  // the route's own options, a real redirect, and the route's own hop check.
  let landed = 0;
  const elsewhere = http.createServer((req, res) => { landed += 1; res.end('reached'); }).listen(0, '127.0.0.1');
  const source = http.createServer((req, res) => {
    res.writeHead(302, { location: hops[req.url] });
    res.end();
  }).listen(0, '127.0.0.1');
  // Close the stubs even when an assertion fails, or the run would hang.
  t.after(() => { for (const stub of [source, elsewhere]) { stub.closeAllConnections(); stub.close(); } });
  await Promise.all([source, elsewhere].map(stub => new Promise(resolve => stub.once('listening', resolve))));

  // The local hop comes first: if the check were missing, the test would fail
  // there, before any request could leave this machine.
  const hops = {
    '/to-http': `http://127.0.0.1:${elsewhere.address().port}/`,
    '/to-other-host': 'https://example.com/',
    '/to-odd-port': 'https://www.navy.mil:8443/'
  };

  const realGet = upstream.get.bind(upstream);
  for (const path of Object.keys(hops)) {
    const stubbed = t.mock.method(upstream, 'get', (url, config) =>
      realGet(`http://127.0.0.1:${source.address().port}${path}`, config));
    const res = await fetch(`${base}/api/proxy?url=${encodeURIComponent('https://www.navy.mil/')}`);
    const body = await res.json();
    stubbed.mock.restore();
    assert.strictEqual(res.status, 500, path);
    assert.match(body.message, /Redirect to a disallowed target blocked/, path);
  }
  assert.strictEqual(landed, 0);
});

// --- Feed failure handling --------------------------------------------------
// The three feed routes report what happened at the source site. They never
// reuse the source's status as their own, and never pass a refusal page on as
// a success.

const HOUR = 60 * 60 * 1000;
const RETRY_WINDOW = 5 * 60 * 1000;
const navmcPage = {
  data: {
    totalCount: 2,
    totalPages: 1,
    collection: [
      { formNumber: 'NAVMC 10', status: 'Active' },
      { formNumber: 'NAVMC 11', status: 'Active' }
    ]
  }
};
const sourceUnreachable = () =>
  Object.assign(new Error('getaddrinfo ENOTFOUND dso.dla.mil'), { code: 'ENOTFOUND' });
const sourceRefused = (status) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } });

test('NAVMC: with no copy to fall back on, an unreachable source is a 503', async (t) => {
  resetFeedCaches();
  let calls = 0;
  t.mock.method(upstream, 'get', async () => { calls += 1; throw sourceUnreachable(); });

  const res = await fetch(`${base}/api/navmc-forms`);
  const body = await res.json();
  assert.strictEqual(res.status, 503);
  assert.strictEqual(body.upstream, 'unreachable');
  assert.strictEqual(body.upstreamCode, 'ENOTFOUND');

  // The next visitor does not wait on another attempt inside the retry window.
  const again = await fetch(`${base}/api/navmc-forms`);
  assert.strictEqual(again.status, 503);
  assert.strictEqual(calls, 1);
  assert.ok(Number(again.headers.get('retry-after')) > 0);
});

test('NAVMC: an expired copy is served, marked stale, while the source is down', async (t) => {
  resetFeedCaches();
  const start = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start });
  let calls = 0;
  let down = false;
  t.mock.method(upstream, 'get', async () => {
    calls += 1;
    if (down) throw sourceUnreachable();
    return navmcPage;
  });

  const fresh = await (await fetch(`${base}/api/navmc-forms`)).json();
  assert.strictEqual(fresh.totalCount, 2);
  assert.strictEqual(fresh.stale, false);

  // The copy expires and the source goes away.
  down = true;
  t.mock.timers.setTime(start + HOUR + 60000);
  const res = await fetch(`${base}/api/navmc-forms`);
  const stale = await res.json();
  assert.strictEqual(res.status, 200);
  assert.strictEqual(stale.totalCount, 2);
  assert.strictEqual(stale.stale, true);
  assert.ok(stale.cacheAgeMs > HOUR);
  assert.strictEqual(calls, 2);

  // Inside the retry window the stale copy is served with no new attempt.
  const held = await (await fetch(`${base}/api/navmc-forms`)).json();
  assert.strictEqual(held.stale, true);
  assert.strictEqual(calls, 2);

  // After the window the source is tried again; a recovery replaces the copy.
  down = false;
  t.mock.timers.setTime(start + HOUR + 60000 + RETRY_WINDOW + 1000);
  const back = await (await fetch(`${base}/api/navmc-forms`)).json();
  assert.strictEqual(back.stale, false);
  assert.strictEqual(calls, 3);
  resetFeedCaches();
});

test('NAVMC: a refusal by the source is a 502, not the source status', async (t) => {
  resetFeedCaches();
  t.mock.method(upstream, 'get', async () => { throw sourceRefused(403); });
  const res = await fetch(`${base}/api/navmc-forms`);
  const body = await res.json();
  assert.strictEqual(res.status, 502);
  assert.strictEqual(body.upstream, 'refused');
  assert.strictEqual(body.upstreamStatus, 403);
  resetFeedCaches();
});

test('DoDI: a refusal by the source is a 502, not this proxy forbidding the caller', async (t) => {
  resetFeedCaches();
  t.mock.method(upstream, 'get', async () => { throw sourceRefused(403); });
  const res = await fetch(`${base}/api/dodi`);
  const body = await res.json();
  assert.strictEqual(res.status, 502);
  assert.strictEqual(body.upstream, 'refused');
  assert.strictEqual(body.upstreamStatus, 403);
  resetFeedCaches();
});

// The DoDI listing is one HTML table. These tests pin how its rows become
// records, so that changing the HTML parser cannot alter the feed unnoticed.

const dodiRow = (cls, ...cells) => `<tr class="${cls}">${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
const dodiPage = (...rows) => '<!doctype html><html><body><table class="dnnGrid">' +
  '<tr class="dnnGridHeader"><th>Issuance #</th><th>Date</th><th>Subject</th><th>CH #</th><th>CH Date</th><th>Memo</th><th>OPR</th></tr>' +
  rows.join('\n') + '</table></body></html>';
const dodiFrom = async (t, html, query = '') => {
  resetFeedCaches();
  t.mock.method(upstream, 'get', async () => ({ status: 200, data: html }));
  const res = await fetch(`${base}/api/dodi${query}`);
  const body = await res.json();
  resetFeedCaches();
  return { res, body };
};

test('DoDI: an issuance row becomes a record with its link resolved', async (t) => {
  const { res, body } = await dodiFrom(t, dodiPage(
    dodiRow('dnnGridItem',
      '<a href="/Portals/54/Documents/DD/issuances/dodi/100001p.pdf?ver=2019-06-04">DoDI&nbsp;1000.01</a>',
      ' 4/16/2012 ', 'ID Cards &amp; the\n   Geneva   Conventions &ndash; policy', 'CH 2', '6/4/2018', '', 'USW(P&amp;R)'),
    dodiRow('dnnGridAltItem',
      '<a href="//www.esd.whs.mil/protocol-relative.pdf"> DoDI   3000.03 </a><a href="second.pdf">second</a>',
      '2/2/2021', 'Two links', '1', '3/3/2022', 'memo text', 'USD(A&amp;S)', 'an eighth cell'),
    dodiRow('dnnGridItem',
      '<b><a href="?page=2#frag"><span>DoDI</span> <i>6000.06</i></a></b>',
      '6/6/2021', 'Relative link', '', '', '', 'W')
  ));
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(body.collection, [
    {
      id: 'DoDI 1000.01',
      link: 'https://www.esd.whs.mil/Portals/54/Documents/DD/issuances/dodi/100001p.pdf?ver=2019-06-04',
      issuanceDate: '4/16/2012',
      subject: 'ID Cards & the Geneva Conventions \u2013 policy',
      chNumber: 'CH 2',
      chDate: '6/4/2018',
      relatedMemo: '',
      opr: 'USW(P&R)'
    },
    {
      id: 'DoDI 3000.03',
      link: 'https://www.esd.whs.mil/protocol-relative.pdf',
      issuanceDate: '2/2/2021',
      subject: 'Two links',
      chNumber: '1',
      chDate: '3/3/2022',
      relatedMemo: 'memo text',
      opr: 'USD(A&S)'
    },
    {
      id: 'DoDI 6000.06',
      link: 'https://www.esd.whs.mil/Directives/issuances/dodi/?page=2#frag',
      issuanceDate: '6/6/2021',
      subject: 'Relative link',
      chNumber: '',
      chDate: '',
      relatedMemo: '',
      opr: 'W'
    }
  ]);
});

test('DoDI: a row without a usable link still becomes a record', async (t) => {
  const { body } = await dodiFrom(t, dodiPage(
    dodiRow('dnnGridItem', 'DoWI 1000.04', '11/12/2019', 'No link', '&nbsp;', '', '<a href="memo.pdf">Memo</a>', 'USW(P&R)'),
    dodiRow('dnnGridAltItem', '<a>DoDI 4000.04</a>', '4/4/2021', 'Anchor without href', '', '', '', 'Y'),
    dodiRow('dnnGridItem', '<a href="http://[bad">DoDI 5000.05</a>', '5/5/2021', 'Unparseable link', '', '', '', 'Z')
  ));
  assert.deepStrictEqual(body.collection.map(item => [item.id, item.link, item.chNumber, item.relatedMemo]), [
    ['DoWI 1000.04', '', '', 'Memo'],
    ['DoDI 4000.04', '', '', ''],
    ['DoDI 5000.05', 'http://[bad', '', '']
  ]);
});

test('DoDI: rows that are not issuances are skipped', async (t) => {
  const { body } = await dodiFrom(t, dodiPage(
    dodiRow('dnnGridItem', 'too short', 'x'),
    dodiRow('dnnGridItem', '<a href="relative/path.pdf"></a>   ', '3/3/2021', 'Empty number', '', '', '', 'X'),
    dodiRow('notgrid', '<a href="skip.pdf">skip</a>', '', '', '', '', '', ''),
    dodiRow('dnnGridAltItem', 'DoDI 7000.07', '7/7/2021', 'The only real row', '', '', '', 'V')
  ));
  assert.strictEqual(body.totalCount, 1);
  assert.strictEqual(body.collection[0].id, 'DoDI 7000.07');
});

test('DoDI: only the cells of the row itself are counted', async (t) => {
  // A table nested in a cell has cells of its own. They must not make a short
  // row look complete, and they must not shift the columns of a full row.
  const nested = '<table><tr><td>inner a</td><td>inner b</td><td>inner c</td><td>inner d</td><td>inner e</td><td>inner f</td></tr></table>';
  const { body } = await dodiFrom(t, dodiPage(
    dodiRow('dnnGridItem', `short ${nested}`, 'x'),
    dodiRow('dnnGridItem', `${nested}<a href="x.pdf">DoDI 2000.02</a>`, '1/1/2020', 'Nested table', '', '', '', 'OPR')
  ));
  assert.strictEqual(body.totalCount, 1);
  assert.strictEqual(body.collection[0].id, 'DoDI 2000.02');
  assert.strictEqual(body.collection[0].issuanceDate, '1/1/2020');
  assert.strictEqual(body.collection[0].opr, 'OPR');
});

test('DoDI: paging slices the parsed list', async (t) => {
  const rows = [1, 2, 3, 4, 5].map(n => dodiRow(n % 2 ? 'dnnGridItem' : 'dnnGridAltItem', `DoDI 100${n}.0${n}`, '', '', '', '', '', ''));
  const { body } = await dodiFrom(t, dodiPage(...rows), '?page=2&pageSize=2');
  assert.strictEqual(body.totalCount, 5);
  assert.strictEqual(body.totalPages, 3);
  assert.strictEqual(body.hasNextPage, true);
  assert.deepStrictEqual(body.collection.map(item => item.id), ['DoDI 1003.03', 'DoDI 1004.04']);
});

test('Navy directives: a firewall rejection page is not passed on as a success', async (t) => {
  const rejection = '<html><head><title>Request Rejected</title></head><body>The requested URL was rejected. ' +
    'Please consult with your administrator.<br><br>Your support ID is: &lt;123&gt;</body></html>';
  t.mock.method(upstream, 'get', async () => ({ status: 200, data: rejection }));
  const res = await fetch(`${base}/api/navy-directives`);
  const body = await res.json();
  assert.strictEqual(res.status, 502);
  assert.strictEqual(body.upstream, 'refused');
});

test('Navy directives: a real listing page still passes through', async (t) => {
  const page = '<!DOCTYPE html><html><head><title>SECNAV Current</title></head><body><table><tr><td>SECNAVINST 5210.8F</td></tr></table></body></html>';
  t.mock.method(upstream, 'get', async () => ({ status: 200, data: page }));
  const res = await fetch(`${base}/api/navy-directives`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(await res.text(), page);
});
