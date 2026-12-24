const express = require('express');
const cors = require('cors');
const axios = require('axios');
const https = require('https');

// Rate limiting to prevent abuse
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { isIP } = require('net');

const app = express();
const PORT = process.env.PORT || 3000;

// This service holds no secrets. It reads only PORT, ALLOWED_ORIGINS and
// TRUST_PROXY_HOPS from the environment. Do not add a credential here without an auth design.

// Trust a fixed number of proxy hops, never `true`. Render appends to a
// client-supplied X-Forwarded-For instead of replacing it, so trusting the whole
// chain let any caller pick a new address and get a fresh rate limit.
// Render does not document its hop count. The correct value is the
// forwardedEntries number /health returns for a request that sends no
// X-Forwarded-For of its own. The default of 1 cannot be spoofed.
const TRUST_PROXY_HOPS = /^[1-9]$/.test(process.env.TRUST_PROXY_HOPS || '')
  ? Number(process.env.TRUST_PROXY_HOPS)
  : 1;
app.set('trust proxy', TRUST_PROXY_HOPS);

// Render's public edge is Cloudflare, which sets CF-Connecting-IP itself and
// does not pass on a client's value. Prefer it so that visitors are counted
// one by one; fall back to the hop-limited req.ip.
function clientAddress(req) {
  const edge = req.get('cf-connecting-ip');
  return edge && isIP(edge)
    ? { ip: edge, source: 'cf-connecting-ip' }
    : { ip: req.ip, source: 'trust-proxy' };
}

// CORS allowlist.
// semperadmin.github.io serves the GitHub Pages build.
// nexus.app.cloud.gov is the cloud.gov production frontend.
// List only origins this project controls. nexus.github.io belongs to an
// unrelated GitHub account and the furby203824 copy is retired.
// localhost entries cover local dev with Vite/static servers on common ports.
//
// ALLOWED_ORIGINS (comma-separated env var) extends this list at runtime so a
// new frontend origin needs a Render env change, not a code deploy. A stale
// deploy previously dropped nexus.app.cloud.gov and silently broke every
// browser fetch from production.
const DEFAULT_ALLOWED_ORIGINS = [
  'https://semperadmin.github.io',
  'https://nexus.app.cloud.gov',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

const ALLOWED_ORIGINS = Array.from(new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean)
]));

console.log(`[CORS] Allowlist (${ALLOWED_ORIGINS.length}): ${ALLOWED_ORIGINS.join(', ')}`);

app.use(cors({
  origin: (origin, callback) => {
    // No Origin header: curl, server-to-server, and same-origin navigations.
    if (!origin) {
      return callback(null, true);
    }
    if (ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    console.warn(`[CORS] Blocked origin: ${origin}`);
    // Resolve false rather than throwing. Throwing yields a 500 and hides the
    // real cause. Resolving false omits the ACAO header and lets the browser
    // enforce the block, which is the intended behavior.
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Type'],
  maxAge: 86400 // 24 hours
}));

// Preflight requests are handled by the allowlisted cors() middleware above.
// Express 5 (path-to-regexp v8) rejects bare '*' route strings at startup,
// and the old app.options('*', cors()) also answered preflights with an
// unrestricted default cors() instead of the allowlist.

// Enable JSON body parsing
app.use(express.json());

// Rate limiting middleware
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  message: { success: false, error: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(clientAddress(req).ip),
});

// Apply rate limiting to all API routes
app.use('/api/', apiLimiter);

// TLS-validated outbound agent. DoD trust store applies via NODE_EXTRA_CA_CERTS
// at the host level if the source site presents a DoD-issued certificate the
// platform does not trust by default. Never disable rejectUnauthorized.
const httpsAgent = new https.Agent({
  rejectUnauthorized: true,
  keepAlive: true
});

// Cap every upstream response so one oversized page cannot exhaust memory.
const MAX_UPSTREAM_BYTES = 15 * 1024 * 1024;
const upstream = axios.create({
  httpsAgent,
  maxContentLength: MAX_UPSTREAM_BYTES,
  maxBodyLength: 1024 * 1024
});

// Health check endpoint - exposed at both /health and /api/health
// /api/health alias keeps the URL shape consistent with other API routes,
// useful for Render health probes and frontend uptime checks.
app.get(['/health', '/api/health'], (req, res) => {
  // commit and corsAllowlist make deploy staleness detectable from outside.
  // A live instance running old code is otherwise indistinguishable from a
  // current one until a CORS-dependent route fails in a browser.
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    commit: process.env.RENDER_GIT_COMMIT || 'unknown',
    corsAllowlist: ALLOWED_ORIGINS,
    // Counts and labels only, never an address. Used to check TRUST_PROXY_HOPS.
    trustProxyHops: TRUST_PROXY_HOPS,
    forwardedEntries: (req.get('x-forwarded-for') || '').split(',').filter(v => v.trim()).length,
    clientIpSource: clientAddress(req).source
  });
});

// Proxy endpoint for ALNAV
app.get('/api/alnav/:year', async (req, res) => {
  const year = req.params.year;
  const url = `https://www.mynavyhr.navy.mil/References/Messages/ALNAV-${year}/`;

  console.log(`Fetching ALNAV for year ${year}...`);

  try {
    const response = await upstream.get(url, {
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });

    res.type('html').send(response.data);
  } catch (error) {
    console.error(`Error fetching ALNAV: ${error.message}`);
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch ALNAV data',
      message: error.message,
      url: url
    });
  }
});

// How a failed call to a source site is reported to our caller.
// The source's status is never reused as ours: a 403 from the source read as
// this proxy forbidding the caller, and a DNS failure read as a bug here.
//   no response at all (DNS, connect, timeout)  -> 503, upstream: unreachable
//   the source answered with an error status    -> 502, upstream: refused|failed
function upstreamFailure(error) {
  const status = error.response?.status;
  if (!status) {
    return { status: 503, body: { upstream: 'unreachable', upstreamCode: error.code || null } };
  }
  return {
    status: 502,
    body: { upstream: status >= 500 ? 'failed' : 'refused', upstreamStatus: status }
  };
}

// Some source sites sit behind a firewall that refuses a request with a short
// "Request Rejected" page and status 200. That page is a refusal, not content.
function isRejectionPage(body) {
  return typeof body === 'string' && body.length < 4096 && /<title>\s*Request Rejected\s*<\/title>/i.test(body);
}

// Proxy endpoint for SECNAV/OPNAV directives
app.get('/api/navy-directives', async (req, res) => {
  const url = 'https://www.secnav.navy.mil/doni/Directives/Forms/Secnav%20Current.aspx';

  console.log('Fetching SECNAV/OPNAV directives...');

  try {
    const response = await upstream.get(url, {
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });

    if (isRejectionPage(response.data)) {
      console.error('Error fetching SECNAV: the source firewall rejected the request');
      return res.status(502).json({
        error: 'Failed to fetch SECNAV data',
        message: 'The source site refused the request',
        upstream: 'refused',
        url: url
      });
    }

    res.type('html').send(response.data);
  } catch (error) {
    console.error(`Error fetching SECNAV: ${error.message}`);
    const failure = upstreamFailure(error);
    res.status(failure.status).json({
      error: 'Failed to fetch SECNAV data',
      message: error.message,
      ...failure.body,
      url: url
    });
  }
});

// NAVMC Forms via DLA DSO DON Forms API
// Source SPA: https://dso.dla.mil/DONForms/?search=NAVMC
// Backend API: https://dso.dla.mil/DONNavyForms-RequestService/api/forms/search
//
// DLA returns ~1764 records for SearchQuery=NAVMC across all DLA-indexed
// fields (formNumber, formTitle, command). Most are blank-formNumber or
// warehouse products with command=NAVMC but non-NAVMC formNumbers. To
// surface only real NAVMC-numbered Marine Corps forms, this route paginates
// every page server-side, filters strictly on formNumber prefix, and caches
// the filtered list in memory with a TTL.

const NAVMC_UPSTREAM_BASE = 'https://dso.dla.mil/DONNavyForms-RequestService/api/forms/search';
const NAVMC_UPSTREAM_PAGE_SIZE = 100; // DLA caps at 100 per page
const NAVMC_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
// After a failed refresh, wait this long before trying the source again.
// Until then visitors get the last good copy, or the same failure, at once.
const NAVMC_RETRY_AFTER_MS = 5 * 60 * 1000;

const emptyNavmcCache = () => ({
  fetchedAt: 0,
  items: null,
  totalUpstream: 0,
  inFlight: null,
  failedAt: 0,
  lastFailure: null
});
let navmcCache = emptyNavmcCache();

function buildNavmcUpstream(page, pageSize) {
  return `${NAVMC_UPSTREAM_BASE}?SearchQuery=NAVMC&Page=${page}&PageSize=${pageSize}&SortBy=FormNumber&SortOrder=Ascending`;
}

async function fetchUpstreamPage(page, pageSize) {
  const url = buildNavmcUpstream(page, pageSize);
  const response = await upstream.get(url, {
    timeout: 30000,
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'Nexus-Proxy/2.0 (PoC; +https://github.com/furby203824/Nexus)'
    }
  });
  return response.data || {};
}

async function refreshNavmcCache() {
  // Probe page 1 to discover totalCount, then fetch remaining pages in parallel.
  // 18 pages × 100 records ≈ 1764 records. Parallel keeps total latency under
  // a few seconds. DLA returns full payloads, so memory cost is bounded.
  console.log('[NAVMC] Refreshing cache - fetching all pages from DLA');
  const t0 = Date.now();

  const first = await fetchUpstreamPage(1, NAVMC_UPSTREAM_PAGE_SIZE);
  const totalCount = first.totalCount || 0;
  const totalPages = first.totalPages || 0;
  const firstCollection = Array.isArray(first.collection) ? first.collection : [];

  const remainingPages = [];
  for (let p = 2; p <= totalPages; p++) remainingPages.push(p);

  const remainingResults = await Promise.all(
    remainingPages.map(p => fetchUpstreamPage(p, NAVMC_UPSTREAM_PAGE_SIZE)
      .catch(err => {
        console.error(`[NAVMC] Page ${p} failed: ${err.message}`);
        return { collection: [] };
      })
    )
  );

  const allRecords = [
    ...firstCollection,
    ...remainingResults.flatMap(r => Array.isArray(r.collection) ? r.collection : [])
  ];

  // Strict filter: formNumber must begin with NAVMC.
  // Also exclude status==='Canceled' - obsolete entries do not belong in
  // an active reference list. ~50% of DLA records carry this status.
  const navmcOnly = allRecords.filter(f => {
    const fn = (f?.formNumber || '').toUpperCase().trim();
    if (!fn.startsWith('NAVMC')) return false;
    const status = (f?.status || '').toLowerCase();
    if (status === 'canceled') return false;
    return true;
  });

  // Deduplicate by formNumber. When two records share a formNumber, prefer
  // the Active status entry. Tiebreak on newest creationDate. This collapses
  // the DigitalProduct + WarehouseProduct duplicates DLA indexes separately.
  const byFormNumber = new Map();
  for (const rec of navmcOnly) {
    const key = (rec.formNumber || '').toUpperCase().trim();
    const existing = byFormNumber.get(key);
    if (!existing) {
      byFormNumber.set(key, rec);
      continue;
    }
    const existingActive = existing.status === 'Active';
    const recActive = rec.status === 'Active';
    if (recActive && !existingActive) {
      byFormNumber.set(key, rec);
    } else if (recActive === existingActive) {
      // Same status. Keep newer creationDate.
      const existingDate = new Date(existing.creationDate || 0).getTime();
      const recDate = new Date(rec.creationDate || 0).getTime();
      if (recDate > existingDate) byFormNumber.set(key, rec);
    }
  }
  const deduped = Array.from(byFormNumber.values());

  navmcCache = {
    ...emptyNavmcCache(),
    fetchedAt: Date.now(),
    items: deduped,
    totalUpstream: totalCount
  };

  console.log(`[NAVMC] Cache refreshed in ${Date.now() - t0}ms - ${deduped.length} unique NAVMC-numbered (${navmcOnly.length} pre-dedup) of ${allRecords.length} fetched (${totalCount} reported)`);
  return navmcCache;
}

async function getNavmcCache() {
  const fresh = navmcCache.items && (Date.now() - navmcCache.fetchedAt) < NAVMC_CACHE_TTL_MS;
  if (fresh) return navmcCache;

  // The source failed a moment ago. Do not make every visitor wait on another
  // attempt: serve the last good copy if there is one, else the same failure.
  const coolingDown = navmcCache.lastFailure &&
    (Date.now() - navmcCache.failedAt) < NAVMC_RETRY_AFTER_MS;
  if (coolingDown) {
    if (navmcCache.items) return navmcCache;
    throw navmcCache.lastFailure;
  }

  // Coalesce concurrent refreshes - only one upstream scan at a time.
  if (navmcCache.inFlight) return navmcCache.inFlight;

  navmcCache.inFlight = refreshNavmcCache()
    .catch(error => {
      // An expired copy beats no list at all. The route marks it stale.
      console.error(`[NAVMC] Refresh failed: ${error.message}`);
      navmcCache.failedAt = Date.now();
      navmcCache.lastFailure = error;
      if (navmcCache.items) return navmcCache;
      throw error;
    })
    .finally(() => {
      navmcCache.inFlight = null;
    });
  return navmcCache.inFlight;
}

app.get('/api/navmc-forms', async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const pageSize = Math.min(parseInt(req.query.pageSize, 10) || 100, 2000);

  try {
    const cache = await getNavmcCache();
    const items = cache.items || [];

    const totalCount = items.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const start = (page - 1) * pageSize;
    const slice = items.slice(start, start + pageSize);

    res.json({
      page,
      pageSize,
      totalCount,
      totalPages,
      hasNextPage: page < totalPages,
      sourceCount: cache.totalUpstream,
      filteredCount: totalCount,
      cacheAgeMs: Date.now() - cache.fetchedAt,
      // true when the source is down and this is the last good copy
      stale: (Date.now() - cache.fetchedAt) >= NAVMC_CACHE_TTL_MS,
      collection: slice
    });
  } catch (error) {
    console.error(`[NAVMC] Error: ${error.message}`);
    const failure = upstreamFailure(error);
    const waitMs = NAVMC_RETRY_AFTER_MS - (Date.now() - navmcCache.failedAt);
    if (waitMs > 0) res.set('Retry-After', String(Math.ceil(waitMs / 1000)));
    res.status(failure.status).json({
      error: 'Failed to fetch NAVMC forms',
      message: error.message,
      ...failure.body
    });
  }
});

// DoDI Issuances scraper
// Source: https://www.esd.whs.mil/Directives/issuances/dodi/
// Page is a DNN ASP.NET table with all issuances on one page (~1000 rows).
// Parse the table, cache 1 hour, serve paginated subsets.

const DODI_UPSTREAM_URL = 'https://www.esd.whs.mil/Directives/issuances/dodi/';
const DODI_BASE_URL = 'https://www.esd.whs.mil';
const DODI_CACHE_TTL_MS = 60 * 60 * 1000;

const emptyDodiCache = () => ({
  fetchedAt: 0,
  items: null,
  inFlight: null
});
let dodiCache = emptyDodiCache();

// Test hook: forget both feed caches so a test starts from a cold instance.
function resetFeedCaches() {
  navmcCache = emptyNavmcCache();
  dodiCache = emptyDodiCache();
}

// The HTML packages are ES modules and this file is CommonJS, so they are
// loaded with import() on first use and reused after that. Loading them here
// and not at startup also means a runtime that cannot load them loses this one
// route and not the whole service.
let htmlToolsLoading = null;
function loadHtmlTools() {
  if (!htmlToolsLoading) {
    htmlToolsLoading = Promise.all([
      import('parse5'),
      import('parse5-htmlparser2-tree-adapter'),
      import('css-select'),
      import('domutils')
    ]).then(([parse5, treeAdapter, cssSelect, domutils]) => ({
      // parse5 builds the tree a browser would, including the implied tbody.
      parseDocument: html => parse5.parse(html, { treeAdapter: treeAdapter.adapter }),
      selectAll: cssSelect.selectAll,
      selectOne: cssSelect.selectOne,
      textContent: domutils.textContent
    })).catch(error => {
      htmlToolsLoading = null;
      throw error;
    });
  }
  return htmlToolsLoading;
}

// Each issuance row carries class dnnGridItem or dnnGridAltItem.
// Cells in order: Issuance #, Issuance Date, Subject, CH #, CH Date,
// Related Memo, OPR.
function parseDodiIssuances(html, { parseDocument, selectAll, selectOne, textContent }) {
  if (typeof html !== 'string') {
    throw new TypeError('The DoDI source did not return HTML text');
  }

  const items = [];

  for (const row of selectAll('tr.dnnGridItem, tr.dnnGridAltItem', parseDocument(html))) {
    // The row's own cells only. A table nested inside a cell has cells too.
    const cells = row.children.filter(node => node.type === 'tag' && node.name === 'td');
    if (cells.length < 7) continue;
    const cellText = index => textContent(cells[index]);

    const linkEl = selectOne('a', cells[0]);
    const id = ((linkEl && textContent(linkEl)) || cellText(0) || '').trim().replace(/\s+/g, ' ');
    if (!id) continue;

    let link = ((linkEl && linkEl.attribs.href) || '').trim();
    // Resolve any relative form (root-, protocol-, or path-relative) against
    // the page the table came from; leave unparseable values as-is.
    if (link) {
      try { link = new URL(link, DODI_UPSTREAM_URL).href; } catch (e) { /* keep raw */ }
    }

    items.push({
      id,
      link,
      issuanceDate: cellText(1).trim(),
      subject: cellText(2).trim().replace(/\s+/g, ' '),
      chNumber: cellText(3).trim().replace(/\s+/g, ' '),
      chDate: cellText(4).trim(),
      relatedMemo: cellText(5).trim().replace(/\s+/g, ' '),
      opr: cellText(6).trim().replace(/\s+/g, ' ')
    });
  }

  return items;
}

async function refreshDodiCache() {
  const t0 = Date.now();
  console.log('[DODI] Refreshing cache - fetching from esd.whs.mil');
  const htmlTools = await loadHtmlTools();

  const response = await upstream.get(DODI_UPSTREAM_URL, {
    timeout: 60000,
    headers: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  });

  const items = parseDodiIssuances(response.data, htmlTools);

  dodiCache = {
    fetchedAt: Date.now(),
    items,
    inFlight: null
  };

  console.log(`[DODI] Cache refreshed in ${Date.now() - t0}ms - ${items.length} issuances`);
  return dodiCache;
}

async function getDodiCache() {
  const fresh = dodiCache.items && (Date.now() - dodiCache.fetchedAt) < DODI_CACHE_TTL_MS;
  if (fresh) return dodiCache;
  if (dodiCache.inFlight) return dodiCache.inFlight;
  dodiCache.inFlight = refreshDodiCache().finally(() => {
    if (dodiCache.inFlight) dodiCache.inFlight = null;
  });
  return dodiCache.inFlight;
}

app.get('/api/dodi', async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const pageSize = Math.min(parseInt(req.query.pageSize, 10) || 100, 2000);

  try {
    const cache = await getDodiCache();
    const items = cache.items || [];

    const totalCount = items.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const start = (page - 1) * pageSize;
    const slice = items.slice(start, start + pageSize);

    res.json({
      page,
      pageSize,
      totalCount,
      totalPages,
      hasNextPage: page < totalPages,
      cacheAgeMs: Date.now() - cache.fetchedAt,
      collection: slice
    });
  } catch (error) {
    console.error(`[DODI] Error: ${error.message}`);
    const failure = upstreamFailure(error);
    res.status(failure.status).json({
      error: 'Failed to fetch DoDI issuances',
      message: error.message,
      ...failure.body
    });
  }
});

// Allowlist for the generic proxy route. Official sources only.
const PROXY_ALLOWED_DOMAINS = [
  'mynavyhr.navy.mil',
  'secnav.navy.mil',
  'navy.mil',
  'marines.mil',        // USMC RSS feeds (MARADMIN, MCPUB, ALMAR)
  'travel.dod.mil'      // DoD JTR (Joint Travel Regulations)
];

// Returns null when the target is allowed, or { status, error } when it is not.
// Used for the requested URL and again for every redirect hop.
function checkProxyTarget(protocol, hostname, port) {
  // Only https on the standard port. A non-default port would let the
  // allowlisted hosts be used for internal port scanning or service probing.
  if (protocol !== 'https:' || (port !== '' && port != null && String(port) !== '443')) {
    return { status: 400, error: 'Only https targets on the standard port are allowed' };
  }
  // Exact host or true dot-boundary subdomain match. A bare endsWith() would
  // treat any hostname ending in the allowlisted string as allowed.
  const host = String(hostname || '').toLowerCase();
  const isAllowed = PROXY_ALLOWED_DOMAINS.some(domain =>
    host === domain || host.endsWith('.' + domain)
  );
  if (!isAllowed) {
    return { status: 403, error: 'Domain not allowed' };
  }
  return null;
}

// Generic proxy endpoint (use with caution)
app.get('/api/proxy', async (req, res) => {
  const targetUrl = req.query.url;

  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  let urlObj;
  try {
    urlObj = new URL(targetUrl);
  } catch (e) {
    return res.status(400).json({ error: 'Invalid url parameter' });
  }

  const rejection = checkProxyTarget(urlObj.protocol, urlObj.hostname, urlObj.port);
  if (rejection) {
    return res.status(rejection.status).json({
      error: rejection.error,
      allowedDomains: PROXY_ALLOWED_DOMAINS
    });
  }

  console.log(`Proxying request to: ${targetUrl}`);

  try {
    const response = await upstream.get(targetUrl, {
      timeout: 30000,
      maxRedirects: 5,
      // Every redirect hop passes the same check as the first URL. Without
      // this, an allowlisted host answering with a redirect would carry the
      // request to any destination.
      beforeRedirect: (options) => {
        const hop = checkProxyTarget(options.protocol, options.hostname, options.port);
        if (hop) {
          throw new Error(`Redirect to a disallowed target blocked: ${hop.error}`);
        }
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8,application/rss+xml'
      }
    });

    // Detect content type from response or URL
    const contentType = response.headers['content-type'] ||
                       (targetUrl.includes('.xml') || targetUrl.includes('/rss') || targetUrl.includes('rss.')
                         ? 'application/xml'
                         : 'text/html');

    res.type(contentType).send(response.data);
  } catch (error) {
    console.error(`Error proxying request: ${error.message}`);
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch data',
      message: error.message,
      url: targetUrl
    });
  }
});

// Feedback endpoint removed for compliance - see PRIVACY_POLICY.md and TERMS_OF_SERVICE.md

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Proxy server running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
    console.log(`ALNAV endpoint: http://localhost:${PORT}/api/alnav/2025`);
    console.log(`SECNAV endpoint: http://localhost:${PORT}/api/navy-directives`);
    console.log(`NAVMC Forms endpoint: http://localhost:${PORT}/api/navmc-forms?page=1&pageSize=100`);
  });
}

module.exports = { app, upstream, MAX_UPSTREAM_BYTES, resetFeedCaches };
