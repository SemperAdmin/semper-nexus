// APPLICATION_CONFIG: UI, layout, and message-type rendering rules
const APPLICATION_CONFIG = {
  MESSAGE_TEMPLATES: {
    maradmin: { subjectSource: 'subject', showDetails: true, prependIdToTitle: true, hideIdColumn: true },
    mcpub:    { subjectSource: 'subject', showDetails: false, prependIdToTitle: true, hideIdColumn: true },
    almar:    { subjectSource: 'subject', showDetails: false, prependIdToTitle: true, hideIdColumn: true },
    dodforms: { subjectSource: 'subject', showDetails: false, prependIdToTitle: true, hideIdColumn: true },
    dodfmr:   { subjectSource: 'subject', showDetails: false, prependIdToTitle: false, hideIdColumn: true },
    igmc:     { subjectSource: 'subject', showDetails: true, prependIdToTitle: false, hideIdColumn: false },
    alnav:    { subjectSource: 'subject', showDetails: true, prependIdToTitle: false, hideIdColumn: false },
    secnav:   { subjectSource: 'subject', showDetails: true, prependIdToTitle: false, hideIdColumn: false },
    jtr:      { subjectSource: 'subject', showDetails: true, prependIdToTitle: false, hideIdColumn: true },
    dodi:     { subjectSource: 'subject', showDetails: false, prependIdToTitle: true, hideIdColumn: true },
    cmr:      { subjectSource: 'subject', showDetails: false, prependIdToTitle: false, hideIdColumn: true }
  }
};

// ============================================================================
// ERROR ANALYTICS SYSTEM
// Centralized error tracking for debugging and monitoring
// ============================================================================
const ErrorAnalytics = {
  errors: [],
  MAX_ERRORS: 100, // Keep last 100 errors in memory

  /**
   * Track an error with context
   * @param {string} source - Where the error occurred (e.g., 'fetchFeed', 'parseRSS')
   * @param {Error|string} error - The error object or message
   * @param {object} context - Additional context (url, type, etc.)
   */
  track(source, error, context = {}) {
    const errorEntry = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      source,
      message: error?.message ?? (typeof error === 'object' && error !== null ? JSON.stringify(error) : String(error)),
      stack: error?.stack ?? null,
      context,
      userAgent: navigator.userAgent,
      url: window.location.href
    };

    // Add to beginning of array (newest first)
    this.errors.unshift(errorEntry);

    // Keep only last MAX_ERRORS
    if (this.errors.length > this.MAX_ERRORS) {
      this.errors = this.errors.slice(0, this.MAX_ERRORS);
    }

    // Log structured error
    console.error(`[ErrorAnalytics] ${source}:`, {
      message: errorEntry.message,
      context: errorEntry.context,
      timestamp: errorEntry.timestamp
    });

    return errorEntry;
  },

  /**
   * Get recent errors, optionally filtered by source
   * @param {string} source - Filter by source (optional)
   * @param {number} limit - Max errors to return (default 10)
   */
  getRecent(source = null, limit = 10) {
    let filtered = this.errors;
    if (source) {
      filtered = filtered.filter(e => e.source === source);
    }
    return filtered.slice(0, limit);
  },

  /**
   * Get error statistics
   */
  getStats() {
    const stats = {
      total: this.errors.length,
      bySource: {},
      last24h: 0,
      lastHour: 0
    };

    const now = Date.now();
    const hourAgo = now - (60 * 60 * 1000);
    const dayAgo = now - (24 * 60 * 60 * 1000);

    this.errors.forEach(err => {
      // Count by source
      stats.bySource[err.source] = (stats.bySource[err.source] || 0) + 1;

      // Count by time
      const errorTime = new Date(err.timestamp).getTime();
      if (errorTime > hourAgo) stats.lastHour++;
      if (errorTime > dayAgo) stats.last24h++;
    });

    return stats;
  },

  /**
   * Clear all tracked errors
   */
  clear() {
    const count = this.errors.length;
    this.errors = [];
    console.log(`[ErrorAnalytics] Cleared ${count} errors`);
    return count;
  },

  /**
   * Export errors for debugging/reporting
   */
  export() {
    return {
      exportedAt: new Date().toISOString(),
      stats: this.getStats(),
      errors: this.errors
    };
  }
};

// Make ErrorAnalytics available globally for debugging
window.ErrorAnalytics = ErrorAnalytics;

// Global error handler for uncaught errors
window.addEventListener('error', (event) => {
  ErrorAnalytics.track('uncaught', event.error || event.message, {
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno
  });
});

// Global handler for unhandled promise rejections
window.addEventListener('unhandledrejection', (event) => {
  ErrorAnalytics.track('unhandledRejection', event.reason, {
    type: 'promise'
  });
});

console.log('[ErrorAnalytics] Initialized - use window.ErrorAnalytics.getStats() to view error statistics');

// RSS Feed URLs
const RSS_FEEDS = {
  maradmin: "https://www.marines.mil/DesktopModules/ArticleCS/RSS.ashx?ContentType=6&Site=481&max=500&category=14336",
  mcpub: "https://www.marines.mil/DesktopModules/ArticleCS/RSS.ashx?ContentType=5&Site=481&max=500",
  almar: "https://www.marines.mil/DesktopModules/ArticleCS/RSS.ashx?ContentType=6&Site=481&max=500&category=14335",
  alnav: null, // Using static data file loaded from lib/alnav-data.js
  secnav: null, // Using static data file loaded from lib/secnav-data.js
  jtr: "https://www.travel.dod.mil/DesktopModules/ArticleCS/RSS.ashx?ContentType=1&Site=1311&Category=22932&isdashboardselected=0&max=500"
};

// ALNAV URLs - Direct HTML scraping from Navy website (RSS feed broken)
function getAlnavUrls() {
  const currentYear = new Date().getFullYear();
  const urls = [];

  // Fetch ALNAV messages from current year and previous 2 years
  for (let i = 0; i < 3; i++) {
    const year = currentYear - i;
    urls.push(`https://www.mynavyhr.navy.mil/References/Messages/ALNAV-${year}/`);
  }

  return urls;
}

// SECNAV URLs - Now using static data file (loaded from lib/secnav-data.js)
// This function is deprecated but kept for compatibility
function getSecnavUrls() {
  return [];
}

// DoD FMR URLs - Department of Defense Financial Management Regulation
function getDodFmrUrls() {
  // DoD FMR change pages
  return ['https://comptroller.war.gov/FMR/change.aspx'];
}

// DD Forms and DoD Issuances (DoDI) are static types since 15 Sep 2026:
// lib/dd-forms-data.js and lib/dodi-data.js, refreshed from a workstation by
// npm run fetch-dd-forms and npm run fetch-dodi. The runtime fetch from
// esd.whs.mil failed for every user: the site sends no CORS header, the Render
// proxy's domain allowlist excludes esd.whs.mil, and Akamai returns 403 to
// datacenter ranges. See scripts/fetch-dodi.mjs.

// Custom Proxy Server Configuration
// Set this to your deployed proxy server URL to bypass CORS issues
// Examples:
//   - Node.js server: "https://your-app.onrender.com"
//   - Cloudflare Worker: "https://semper-nexus-proxy.your-subdomain.workers.dev"
//   - Local server: "http://localhost:3000"
// Leave empty to use fallback CORS proxies (unreliable)
// Prefer local proxy during development; fall back to deployed URL otherwise
const CUSTOM_PROXY_URL = (() => {
  const deployed = "https://usmc-directives-proxy.onrender.com";
  const local = "http://localhost:3000";
  try {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      // The GenAI.mil local helper serves this page on 127.0.0.1:8767 and runs
      // no feed proxy on :3000, so it keeps the deployed proxy. Any other
      // loopback origin is a dev server and uses the local proxy.
      const onHelper = window.location.port === '8767';
      if ((host === 'localhost' || host === '127.0.0.1') && !onHelper) {
        return local;
      }
    }
  } catch (_) {
    // Ignore detection errors and use deployed URL
  }
  return deployed;
})();

console.log('[Proxy] Using proxy base URL:', CUSTOM_PROXY_URL);

// Public CORS relays removed per Phase 1.2 of COMPLIANCE-CHECKLIST.md.
// All cross-origin fetches now route exclusively through CUSTOM_PROXY_URL.
// Purge any cached relay preference from prior installs.
try {
  localStorage.removeItem('preferred_cors_proxy');
  localStorage.removeItem('proxy_cache_timestamp');
} catch (_) {
  // ignore
}

const refreshBtn = document.getElementById("refreshBtn");
const themeToggle = document.getElementById("themeToggle");
const statusDiv = document.getElementById("status");
const errorDiv = document.getElementById("error");
const resultsDiv = document.getElementById("results");
const summaryStatsDiv = document.getElementById("summaryStats");
const lastUpdateSpan = document.getElementById("lastUpdate");
const searchInput = document.getElementById("searchInput");
// Date range is now controlled by buttons only (dropdown removed)
const DEFAULT_DATE_RANGE = 1; // "Today"
let currentDateRange = DEFAULT_DATE_RANGE;

// The date range applies uniformly to every message type - reference
// catalogs (NAVMC, DD Forms, DoDI, FA Checklists) included - and to the
// All Messages view. Type tabs scope WHICH results are listed; the range
// buttons scope WHEN. A previous per-type exemption kept catalogs visible
// inside narrow windows, but it made the tab counters disagree with the
// range in force; the deliberate model is: pick "All" in the range row to
// see full catalogs. (Catalog entries with no usable date carry an epoch
// pubDate, so they only appear under the "All" range.)
function effectiveDateRange(_type) {
  return currentDateRange;
}

// Human phrasing for the window in force, used wherever a filtered count is
// shown. "Showing 5 of 500" read as a contradiction beside a four-day date
// range: the denominator counted every record loaded, never the window the
// filter actually applied. Naming the window removes the ambiguity.
const DATE_RANGE_LABELS = {
  1: 'today',
  7: 'the last 7 days',
  14: 'the last 14 days',
  30: 'the last 30 days',
  60: 'the last 60 days',
  90: 'the last 90 days',
  180: 'the last 180 days'
};

function dateRangeLabel(days) {
  return DATE_RANGE_LABELS[days] || `the last ${days} days`;
}

// Every connector-backed feed in one array. Matches the All Messages
// aggregation exactly, so the denominator in the status line and the All tab
// counter can never disagree.
function allFeedMessages() {
  return [
    ...allMaradmins, ...allMcpubs, ...allAlmars, ...allAlnavs, ...allSecnavs,
    ...allDodForms, ...allIgmcChecklists, ...allNavmcForms, ...allJtrs,
    ...allDodFmr, ...allDodi, ...allCourtMartial
  ];
}

// Count of messages surviving the filters currently in force. One
// implementation feeds the status line, the summary card, and every tab
// counter, so the numbers on screen are always computed the same way.
function countInScope(messages, type) {
  const range = effectiveDateRange(type);
  const term = searchInput.value.toLowerCase().trim();
  let out = messages;
  if (range > 0) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - range);
    out = out.filter(m => m.pubDateObj >= cutoffDate);
  }
  if (term) {
    out = out.filter(m => matchesSearch(m, term));
  }
  return out.length;
}

// Keep the range buttons in sync with the range in force.
function syncDateRangeButtons() {
  const active = effectiveDateRange(currentMessageType);
  quickFilterButtons.forEach(btn => {
    const isActive = parseInt(btn.dataset.days) === active;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive);
  });
}
const clearSearchBtn = document.getElementById("clearSearch");
const messageTypeButtons = document.querySelectorAll(".message-type-btn");
const quickFilterButtons = document.querySelectorAll(".quick-filter-btn");

/**
 * Set button content with a self-hosted inline SVG icon (lib/icons.js).
 * Backward-compatible signature: legacy 'fa-X' class names map to semantic
 * icon names automatically. Pass 'fa-spin' in extraIconClasses to animate.
 * @param {HTMLElement} element - The element to update
 * @param {string} iconClass - Icon name ('moon') or legacy class ('fa-moon')
 * @param {string} text - Text to display after the icon
 * @param {string[]} extraIconClasses - Pass ['fa-spin'] to spin the icon
 */
function setIconContent(element, iconClass, text = '', extraIconClasses = []) {
  const spin = Array.isArray(extraIconClasses) && extraIconClasses.includes('fa-spin');
  const wrapper = document.createElement('span');
  wrapper.className = 'icon-wrapper';
  if (window.NexusIcons && typeof window.NexusIcons.setIcon === 'function') {
    window.NexusIcons.setIcon(wrapper, iconClass, { spin: spin });
  } else {
    // Icon module not loaded yet - degrade to text only
    wrapper.textContent = '';
  }
  if (text) {
    element.replaceChildren(wrapper, ` ${text}`);
  } else {
    element.replaceChildren(wrapper);
  }
}
/**
 * Phase 5.1: sanitize innerHTML in place using DOMPurify (loaded via lib/safe-html.js).
 * Call immediately after assigning innerHTML on any element whose template
 * interpolates external feed data (item.subject, message.id, etc.).
 * Fails closed: if SafeHTML is not loaded, content is wiped to empty string.
 */
function sanitizeInPlace(element) {
  if (!element) return;
  if (window.SafeHTML && typeof window.SafeHTML.sanitize === 'function') {
    element.innerHTML = window.SafeHTML.sanitize(element.innerHTML);
  } else {
    console.error('[Sanitize] SafeHTML not loaded. Wiping content to fail closed.');
    element.innerHTML = '';
  }
}



let currentMessages = [];
let allMaradmins = []; // Store all MARADMINs
let allMcpubs = []; // Store all MCPEL items (internal type 'mcpub' preserved for legacy compatibility)
let allAlnavs = []; // Store all ALNAVs
let allAlmars = []; // Store all ALMARs
let allDodForms = []; // DD Forms (static, lib/dd-forms-data.js)
let allIgmcChecklists = []; // FA Checklists (loaded from lib/fa-checklists.js; legacy variable name preserved)
let allNavmcForms = []; // NAVMC Forms
let allSecnavs = []; // Store all SECNAV directives
let allJtrs = []; // Store all JTR (Joint Travel Regulations) updates
let allDodFmr = []; // Store all DoD FMR changes
let allDodi = []; // DoD Issuances (static, lib/dodi-data.js)
let allCourtMartial = []; // Court-Martial Reports (static, lib/court-martial-data.js)
let allNavmcRaw = []; // Raw DLA DSO records backing allNavmcForms (cached verbatim)
// Per-feed load failures, keyed by message type. Drives a visible empty state
// so a blocked fetch reads as an error instead of an empty result set.
const feedLoadErrors = {};
let currentMessageType = 'maradmin'; // Track current view: 'maradmin', 'mcpub', 'alnav', 'almar', 'dodforms', 'igmc', 'secnav', 'jtr', 'dodfmr', 'dodi', 'cmr', or 'all'

// Init
document.addEventListener("DOMContentLoaded", () => {
  loadCachedData();
  loadIgmcChecklists(); // Load IGMC Checklists from static data file
  loadCourtMartialReports(); // Load Court-Martial Reports from static data file
  loadDodIssuances(); // Load DoD Issuances from static data file (lib/dodi-data.js)
  loadDdForms(); // Load DD Forms from static data file (lib/dd-forms-data.js)
  loadSecnavDirectives(); // Load SECNAV Directives from static data file (lib/secnav-data.js)
  loadAlnavMessages(); // Load ALNAV Messages from static data file (lib/alnav-data.js)
  // Note: Static files may be empty if fetch scripts failed during build
  // This is expected in GitHub Actions due to network restrictions
  restoreFilterPreferences();
  fetchAllFeeds();
  initTheme();
  startAutoRefresh();
  initStickyHeader();
  initKeyboardShortcuts();
  initHowToVideos(); // After restoreFilterPreferences, so the chip matches the restored tab
  initGenAi(); // Ask panel; the per-card Explain buttons are added in renderCompactView
});
refreshBtn.addEventListener("click", () => {
  // Warn user about API quota consumption before refreshing
  const confirmed = confirm(
    'Manual Refresh Warning\n\n' +
    'This will fetch fresh data from all sources.\n\n' +
    '• Most data is cached for 1 hour\n' +
    '• Auto-refresh runs every 10 minutes\n\n' +
    'Are you sure you want to refresh now?'
  );

  if (!confirmed) {
    return; // User cancelled
  }

  refreshBtn.disabled = true;
  setIconContent(refreshBtn, 'fa-arrows-rotate', 'Refreshing...', ['fa-spin']);
  loadIgmcChecklists(); // Reload IGMC Checklists from static data file
  loadCourtMartialReports(); // Reload Court-Martial Reports from static data file
  loadDodIssuances(); // Reload DoD Issuances from static data file
  loadDdForms(); // Reload DD Forms from static data file
  loadSecnavDirectives(); // Reload SECNAV Directives from static data file
  loadAlnavMessages(); // Reload ALNAV Messages from static data file
  fetchAllFeeds().then(() => {
    refreshBtn.disabled = false;
    setIconContent(refreshBtn, 'fa-arrows-rotate', 'Refresh');
  });
});
themeToggle.addEventListener("click", toggleTheme);

// Debounce search input for better performance (300ms delay)
searchInput.addEventListener("input", debounce(filterMessages, 300));
// dateRangeSelect removed - using quick filter buttons only
clearSearchBtn.addEventListener("click", clearSearch);
messageTypeButtons.forEach(btn => {
  // External link tabs (anchor elements like PAA) handle their own navigation
  if (btn.tagName === 'A') return;
  btn.addEventListener("click", () => switchMessageType(btn.dataset.type));
});
quickFilterButtons.forEach(btn => {
  btn.addEventListener("click", () => handleQuickFilter(btn));
});

// Show skeleton loading placeholders
function showSkeletonLoaders() {
  statusDiv.textContent = "Loading...";
  resultsDiv.innerHTML = `
    <div class="skeleton-loader">
      ${Array(8).fill(0).map(() => `
        <div class="skeleton-row">
          <div class="compact-card-header">
            <div class="skeleton-item" style="height: 28px; width: 80%;"></div>
          </div>
          <div class="compact-card-details">
            <div>
              <div class="skeleton-item" style="height: 12px; width: 40%; margin-bottom: 0.5rem;"></div>
              <div class="skeleton-item" style="height: 20px; width: 70%;"></div>
            </div>
            <div>
              <div class="skeleton-item" style="height: 12px; width: 50%; margin-bottom: 0.5rem;"></div>
              <div class="skeleton-item" style="height: 20px; width: 80%;"></div>
            </div>
            <div>
              <div class="skeleton-item" style="height: 12px; width: 40%; margin-bottom: 0.5rem;"></div>
              <div class="skeleton-item" style="height: 24px; width: 60%;"></div>
            </div>
            <div>
              <div class="skeleton-item" style="height: 12px; width: 50%; margin-bottom: 0.5rem;"></div>
              <div class="skeleton-item" style="height: 30px; width: 90%;"></div>
            </div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

// Hide skeleton loaders
function hideSkeletonLoaders() {
  const skeletons = document.querySelectorAll('.skeleton-loader');
  skeletons.forEach(skeleton => skeleton.remove());
}

// Fetch all RSS feeds (MARADMINs, MCPEL, ALNAVs, ALMARs, and Nexus)
async function fetchAllFeeds() {
  showSkeletonLoaders();
  errorDiv.classList.add("hidden");

  // Fetch every feed concurrently. The prior sequential await chain ran NAVMC
  // ninth, behind six RSS fetches with 3 retries at 15s each, so a cold proxy
  // starved the last feeds in the chain. Each fetcher writes its own array and
  // handles its own errors, so concurrency introduces no shared-state races.
  // ALNAV uses static data file (Semper Gumby mode - awaiting RSS feed).
  const feedTasks = [
    ['maradmin', () => fetchFeed('maradmin', RSS_FEEDS.maradmin)],
    ['mcpub', () => fetchFeed('mcpub', RSS_FEEDS.mcpub)],
    ['almar', () => fetchFeed('almar', RSS_FEEDS.almar)],
    ['secnav', () => fetchFeed('secnav', RSS_FEEDS.secnav)],
    ['jtr', () => fetchFeed('jtr', RSS_FEEDS.jtr)],
    ['dodfmr', () => fetchDodFmrChanges()],
    ['navmc', () => fetchNavmcForms()]
  ];

  const results = await Promise.allSettled(feedTasks.map(([, run]) => run()));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const type = feedTasks[index][0];
      const message = (result.reason && result.reason.message) || String(result.reason);
      console.error(`[Feeds] ${type} rejected: ${message}`);
      feedLoadErrors[type] = message;
    }
  });

  // Update display
  filterMessages();
  updateLastUpdate();
  updateTabCounters();
}

// Fetch NAVMC Forms from the Render proxy (which calls DLA DSO API).
// Source: https://dso.dla.mil/DONForms/?search=NAVMC
// Proxy filters to forms whose formNumber starts with NAVMC.
async function fetchNavmcForms() {
  if (!CUSTOM_PROXY_URL) {
    console.warn('[NAVMC] CUSTOM_PROXY_URL not set; skipping NAVMC Forms fetch');
    return;
  }
  console.log('[NAVMC] Fetching NAVMC Forms from proxy...');
  try {
    // Request the full cached set in one shot. Proxy holds 1215+ deduped
    // NAVMC-numbered forms in memory and serves them from cache instantly.
    const url = `${CUSTOM_PROXY_URL}/api/navmc-forms?page=1&pageSize=2000`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const items = Array.isArray(data.collection) ? data.collection : [];
    allNavmcRaw = items;
    allNavmcForms = items.map(mapNavmcRecord);
    allNavmcForms.sort((a, b) => b.pubDateObj - a.pubDateObj);
    delete feedLoadErrors.navmc;
    console.log(`[NAVMC] Loaded ${allNavmcForms.length} NAVMC Forms (filtered from ${data.sourceCount || 0}, ${data.totalCount || 0} total available)`);
    cacheData();
  } catch (error) {
    ErrorAnalytics.track('fetchNavmcForms', error, { source: 'DLA DSO via proxy' });
    console.error('[NAVMC] Failed:', error.message);
    // A CORS block surfaces here as "Failed to fetch" with no status code.
    // Record it so the NAVMC tab renders a diagnosable message.
    feedLoadErrors.navmc = error.message || 'Unknown error';
  }
}

// Map one DLA DSO record to the app's internal message shape.
// Module scope so cache hydration reuses the identical mapping instead of
// storing derived fields (searchTokens alone roughly triples cache size).
function mapNavmcRecord(f) {
  // Missing creationDate previously fell back to the current timestamp, which
  // stamped undated forms with today's date and pinned them to the top of the
  // newest-first sort permanently. Fall back to lastRevisionDate, then to
  // epoch, matching how loadDodIssuances treats unparseable dates.
  const rawDate = f.creationDate || f.lastRevisionDate || '';
  const parsedDate = rawDate ? new Date(rawDate) : new Date(0);
  const safeDateObj = isNaN(parsedDate.getTime()) ? new Date(0) : parsedDate;
  // Normalize to ISO so the date filter and sort treat all message types
  // consistently.
  const pubDate = safeDateObj.toISOString();
  const id = f.formNumber || `Form ${f.id || ''}`;
  const subject = (f.formTitle || '').replace(/<[^>]+>/g, '').trim() || id;
  const status = f.status || '';
  const isCanceled = status.toLowerCase() === 'canceled';
  // Prefix Canceled marker in subject for visual distinction in the list.
  // Card renderer reads status field directly for CSS state styling.
  const displaySubject = isCanceled ? `[CANCELED] ${subject}` : subject;
  const searchText = `${id} ${subject} ${f.sponsor || ''} ${f.command || ''} ${f.stockNumber || ''} ${status}`.toLowerCase();
  // Pre-tokenize for multi-word search. Filter at app level expects
  // searchTokens array - omitting it throws on multi-word queries.
  const searchTokens = searchText.split(/\s+/).filter(token => token.length > 2);
  return {
    id: id,
    numericId: String(f.id || f.stockNumber || id),
    subject: displaySubject,
    title: id,
    // The proxy sends no per-form link, so every card opened the same
    // NAVMC-wide search. Pre-fill the DLA search with this form's number.
    link: f.dsoSearchLink || ('https://dso.dla.mil/DONForms/?search=' + encodeURIComponent(id.replace(/\s*\(.*$/, ''))),
    pubDate: pubDate,
    pubDateObj: safeDateObj,
    summary: `${f.sponsor || ''} | ${status}`.trim(),
    description: `Sponsor ${f.sponsor || 'n/a'}. Command ${f.command || 'n/a'}. Stock ${f.stockNumber || 'n/a'}. Status ${status || 'n/a'}.`,
    category: f.formType || '',
    type: 'navmc',
    status: status,
    isCanceled: isCanceled,
    searchText: searchText,
    searchTokens: searchTokens,
    detailsFetched: true,
    maradminNumber: null
  };
}

// Fetch a specific RSS feed
async function fetchFeed(type, url) {
  console.log(`Fetching ${type.toUpperCase()}s...`);

  // Skip if URL is null (using static data file instead)
  if (!url) {
    console.log(`⏭️  Skipping ${type.toUpperCase()} RSS fetch - using static data file`);
    return;
  }

  // Try custom proxy server first if configured (most reliable)
  if (CUSTOM_PROXY_URL) {
    try {
      const proxyUrl = `${CUSTOM_PROXY_URL}/api/proxy?url=${encodeURIComponent(url)}`;
      console.log(`Trying custom proxy for ${type}...`);

      // Retry logic for when proxy is spinning up (Render free tier)
      const retries = 3;
      let delay = 2000; // Start with 2 second delay

      for (let attempt = 0; attempt < retries; attempt++) {
        try {
          const response = await fetch(proxyUrl, { timeout: 15000 });
          if (response.ok) {
            const text = await response.text();
            processRSSData(text, type);
            return;
          }
          // If we get a response but it's not ok, don't retry
          if (response.status !== 503 && response.status !== 502) {
            break;
          }
        } catch(fetchErr) {
          if (attempt < retries - 1) {
            console.log(`Custom proxy attempt ${attempt + 1} failed, retrying in ${delay/1000}s...`);
            statusDiv.textContent = `Waking up proxy server... (${attempt + 1}/${retries})`;
            await new Promise(resolve => setTimeout(resolve, delay));
            delay *= 2; // Exponential backoff
          }
        }
      }
    } catch(err) {
      console.log(`Custom proxy failed for ${type}, trying direct fetch...`, err.message);
    }
  }

  // Try direct fetch
  try {
    const text = await tryDirectFetch(url);
    if (text) {
      processRSSData(text, type);
      return;
    }
  } catch(err) {
    console.log(`Direct fetch for ${type} failed, trying fallback proxies...`, err);
  }

  // No public-relay fallback. Cross-origin path is the Render proxy only.
  // If we reach here, both Render and direct fetch failed.
  console.error(`[${type.toUpperCase()}] All fetch methods failed`);

  const messageArrays = {
    maradmin: allMaradmins,
    mcpub: allMcpubs,
    jtr: allJtrs,
    almar: allAlmars
  };
  const messages = messageArrays[type] || [];
  const criticalFeedTypes = ['maradmin', 'mcpub'];
  if (messages.length === 0 && criticalFeedTypes.includes(type)) {
    showError(
      `Unable to fetch ${type.toUpperCase()}.`,
      'The proxy server is unreachable and direct fetch is blocked by browser CORS. Try again in 30 seconds while the proxy wakes up.',
      'error'
    );
  }
}

// Try direct fetch without proxy
async function tryDirectFetch(url) {
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Request timeout')), 10000)
  );

  const fetchPromise = fetch(url, {
    method: 'GET',
    mode: 'cors',
    cache: 'no-cache'
  });

  const response = await Promise.race([fetchPromise, timeoutPromise]);
  if (!response.ok) {throw new Error(`HTTP ${response.status}`);}
  return await response.text();
}

/**
 * Process the RSS data once fetched
 * @param {string} text - Raw RSS/XML text
 * @param {string} type - Message type (maradmin, mcpub, alnav, etc.)
 */
function processRSSData(text, type) {
  const parsed = parseRSS(text, type);
  parsed.sort((a,b)=>new Date(b.pubDate)-new Date(a.pubDate));

  if (type === 'maradmin') {
    allMaradmins = parsed;
  } else if (type === 'mcpub') {
    allMcpubs = parsed;
  } else if (type === 'almar') {
    allAlmars = parsed;
  } else if (type === 'alnav') {
    allAlnavs = parsed;
  } else if (type === 'secnav') {
    // SECNAV now has its own dedicated RSS feed
    allSecnavs = parsed;
  } else if (type === 'jtr') {
    // JTR (Joint Travel Regulations) updates
    allJtrs = parsed;
  }

  cacheData();
  console.log(`Loaded ${parsed.length} ${type.toUpperCase()}s`);
}

// Fetch and parse ALNAV messages from Navy website
async function fetchAlnavMessages() {
  console.log('Fetching ALNAV messages from Navy website...');

  try {
    const urls = getAlnavUrls();
    const allMessages = [];

    // Fetch all ALNAV pages
    for (const url of urls) {
      try {
        const messages = await fetchAlnavPage(url);
        allMessages.push(...messages);
        console.log(`Loaded ${messages.length} ALNAVs from ${url}`);
      } catch (error) {
        // console.warn(`Skip ${url}:`, error.message);
      }
    }

    // Remove duplicates based on message ID
    const uniqueMessages = [];
    const seen = new Set();
    for (const msg of allMessages) {
      if (!seen.has(msg.id)) {
        seen.add(msg.id);
        uniqueMessages.push(msg);
      }
    }

    // Sort by date (newest first)
    uniqueMessages.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

    allAlnavs = uniqueMessages;
    cacheData();
    console.log(`Total ALNAVs loaded: ${allAlnavs.length}`);
  } catch (error) {
    console.error('Error fetching ALNAV messages:', error);
  }
}

// Fetch a page through the Render proxy. Returns the response text, or null
// when the proxy is not configured, refuses the host, or fails. Callers treat
// null as "this route did not work" and fall through to their own error path.
// The proxy accepts only hosts on its allowlist (see proxy-server/server.js).
async function fetchViaCustomProxy(targetUrl) {
  if (!CUSTOM_PROXY_URL) {return null;}
  try {
    const proxyUrl = `${CUSTOM_PROXY_URL}/api/proxy?url=${encodeURIComponent(targetUrl)}`;
    const response = await Promise.race([
      fetch(proxyUrl),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Render proxy timeout')), 15000))
    ]);
    if (response.ok) {return await response.text();}
    return null;
  } catch (err) {
    console.log(`Render proxy fetch failed for ${targetUrl}:`, err.message);
    return null;
  }
}

// Fetch and parse a single ALNAV page
async function fetchAlnavPage(url) {
  try {
    let text;

    // Try custom proxy first if configured
    if (CUSTOM_PROXY_URL) {
      try {
        const year = url.match(/ALNAV-(\d{4})/)?.[1] || new Date().getFullYear();
        const proxyUrl = `${CUSTOM_PROXY_URL}/api/alnav/${year}`;
        console.log(`Using custom proxy for ALNAV: ${proxyUrl}`);

        const response = await fetch(proxyUrl);
        if (response.ok) {
          text = await response.text();
          console.log('Custom proxy succeeded for ALNAV');
        }
      } catch (err) {
        // console.log('Custom proxy failed for ALNAV, trying direct fetch...', err.message);
      }
    }

    // Try direct fetch if custom proxy not configured or failed
    if (!text) {
      try {
        text = await tryDirectFetch(url);
      } catch (err) {
        console.log('Direct fetch failed for ALNAV, trying fallback proxies...');
      }
    }

    // If direct fails, route through the Render proxy
    if (!text) {text = await fetchViaCustomProxy(url);}

    if (!text) {
      throw new Error('All fetch attempts failed');
    }

    // Parse the HTML
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');

    return parseAlnavLinks(doc, url);
  } catch (error) {
    // console.error(`Error fetching ALNAV page ${url}:`, error);
    return [];
  }
}

// Parse ALNAV links from HTML document
function parseAlnavLinks(doc, sourceUrl) {
  const messages = [];

  // Find all links to PDF, MSG, or TXT files
  const links = doc.querySelectorAll('a[href$=".pdf"], a[href$=".msg"], a[href$=".txt"], a[href$=".PDF"], a[href$=".MSG"], a[href$=".TXT"]');

  console.log(`parseAlnavLinks: Found ${links.length} potential ALNAV links`);

  links.forEach(link => {
    try {
      const title = link.textContent.trim();
      const href = new URL(link.getAttribute('href'), sourceUrl).href;

      if (!title || !href) {
        console.log('Skipping link - no title or href:', { title, href });
        return;
      }

      // Extract ALNAV number from title or filename
      // Examples: "ALNAV 001/25", "ALNAV 001-25", "001-25.pdf"
      const alnavMatch = title.match(/ALNAV[_\s-]*(\d{3})[/-](\d{2,4})/i) ||
                         href.match(/ALNAV[_\s-]*(\d{3})[/-](\d{2,4})/i) ||
                         title.match(/(\d{3})[/-](\d{2,4})/) ||
                         href.match(/(\d{3})[/-](\d{2,4})/);

      if (!alnavMatch) {
        console.log('No ALNAV pattern match:', { title, href });
        return;
      }

      const number = alnavMatch[1];
      let year = alnavMatch[2];

      // Convert 2-digit year to 4-digit
      if (year.length === 2) {
        const currentYear = new Date().getFullYear();
        const century = Math.floor(currentYear / 100) * 100;
        year = century + parseInt(year);

        // If year is more than 10 years in the future, it's probably from the past century
        if (year > currentYear + 10) {
          year -= 100;
        }
      }

      const id = `ALNAV ${number}/${year}`;

      // Try to extract date from title or use current date as fallback
      let pubDate = new Date();
      let pubDateObj = new Date();

      // Look for date in title (various formats)
      const dateMatch = title.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})/i) ||
                        title.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) ||
                        title.match(/(\d{4})-(\d{2})-(\d{2})/);

      if (dateMatch) {
        try {
          pubDateObj = new Date(dateMatch[0]);
          if (!isNaN(pubDateObj.getTime())) {
            pubDate = pubDateObj.toISOString();
          }
        } catch (e) {
          // Use default date
        }
      } else {
        // Use year from ALNAV number
        pubDateObj = new Date(year, 0, 1);
        pubDate = pubDateObj.toISOString();
      }

      const message = {
        id: id,
        subject: title,
        link: href,
        pubDate: pubDate,
        pubDateObj: pubDateObj,
        type: 'alnav',
        searchText: `${id} ${title}`.toLowerCase()
      };

      messages.push(message);
    } catch (error) {
      console.error('Error parsing ALNAV link:', error);
    }
  });

  console.log(`parseAlnavLinks: Parsed ${messages.length} ALNAVs from ${links.length} links`);
  return messages;
}

// Fetch and parse DoD FMR changes from DoD website
async function fetchDodFmrChanges() {
  console.log('Fetching DoD FMR changes from DoD website...');

  try {
    const urls = getDodFmrUrls();
    const allMessages = [];

    // Fetch all DoD FMR pages
    for (const url of urls) {
      try {
        const messages = await fetchDodFmrPage(url);
        allMessages.push(...messages);
        console.log(`Loaded ${messages.length} DoD FMR changes from ${url}`);
      } catch (error) {
        console.warn(`Skip ${url}:`, error.message);
      }
    }

    // Remove duplicates based on message ID
    const uniqueMessages = [];
    const seen = new Set();
    for (const msg of allMessages) {
      if (!seen.has(msg.id)) {
        seen.add(msg.id);
        uniqueMessages.push(msg);
      }
    }

    // Sort by date (newest first)
    uniqueMessages.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

    allDodFmr = uniqueMessages;
    cacheData();
    console.log(`Total DoD FMR changes loaded: ${allDodFmr.length}`);
  } catch (error) {
    console.error('Error fetching DoD FMR changes:', error);
  }
}

// Fetch and parse a single DoD FMR page
async function fetchDodFmrPage(url) {
  try {
    console.log(`Fetching DoD FMR page: ${url}`);

    // Try direct fetch first with timeout
    let text = null;
    try {
      const directResponse = await Promise.race([
        fetch(url),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 10000))
      ]);

      if (directResponse.ok) {
        text = await directResponse.text();
      }
    } catch (directError) {
      console.log('Direct fetch failed, routing through Render proxy...');
    }

    // If direct fetch failed, try the Render proxy
    if (!text) {text = await fetchViaCustomProxy(url);}

    if (!text) {
      throw new Error('All fetch attempts failed');
    }

    // Parse the HTML
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');

    return parseDodFmrLinks(doc, url);
  } catch (error) {
    console.error(`Error fetching DoD FMR page ${url}:`, error);
    return [];
  }
}

// Parse DoD FMR change links from HTML document
// DoD FMR change page (comptroller.war.gov/FMR/change.aspx) is organized by
// month/year sections. Each section heading is "Month YYYY" followed by a list
// of FMR PDF links. Walk the DOM in document order, track the most recent
// section heading, and assign that date to every link below it as the
// pubDate fallback when no explicit date is in the link.
function parseDodFmrLinks(doc, sourceUrl) {
  const messages = [];
  const seenHrefs = new Set(); // de-dupe (same PDF can appear multiple times)
  const MONTH_NAMES = { january:0, february:1, march:2, april:3, may:4, june:5, july:6, august:7, september:8, october:9, november:10, december:11 };
  const SECTION_RE = /^\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s*$/i;

  // Walk every element. Track current section date as we go.
  let currentSectionDate = null;
  const walker = doc.createTreeWalker(doc.body || doc, NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;

    // 1. Section heading detection. Use textContent of element only when
    //    the element contains a short string matching "Month YYYY".
    //    Skip <a> elements (links never become section headers).
    if (node.tagName !== 'A') {
      const text = (node.textContent || '').trim();
      if (text.length < 40) {
        const m = text.match(SECTION_RE);
        if (m) {
          const monthIdx = MONTH_NAMES[m[1].toLowerCase()];
          const year = parseInt(m[2], 10);
          if (monthIdx !== undefined && year >= 1990 && year <= 2099) {
            // Only treat as section header when the element is a leaf or
            // a header-like tag. This avoids matching a wrapper <div> that
            // happens to contain only a header child.
            const isLeaf = node.children.length === 0;
            const isHeaderLike = /^(H[1-6]|STRONG|B|SPAN|LI|P|BUTTON)$/.test(node.tagName);
            if (isLeaf || isHeaderLike) {
              currentSectionDate = new Date(Date.UTC(year, monthIdx, 1));
            }
          }
        }
      }
      continue;
    }

    // 2. Link processing. Only PDF/document links count.
    const hrefAttr = node.getAttribute('href');
    if (!hrefAttr) {continue;}
    if (!/\.(pdf|aspx)(\?|#|$)/i.test(hrefAttr) && !/change/i.test(hrefAttr)) {continue;}

    const title = (node.textContent || '').trim();
    if (!title) {continue;}

    let href;
    try {
      href = new URL(hrefAttr, sourceUrl).href;
    } catch (_) { continue; }

    if (seenHrefs.has(href)) {continue;}
    seenHrefs.add(href);

    // Build ID
    let id;
    const changeMatch = title.match(/Change\s+(?:Notice\s+)?(\d+)/i) ||
                        title.match(/FMR\s+Change\s+(\d+)/i) ||
                        href.match(/change[_-]?(\d+)/i);
    if (changeMatch) {
      id = `FMR Change ${changeMatch[1]}`;
    } else {
      const volChapterMatch = title.match(/Volume\s+(\d+[A-Z]?),?\s+Chapter\s+(\d+)/i);
      if (volChapterMatch) {
        id = `FMR Vol ${volChapterMatch[1]} Ch ${volChapterMatch[2]}`;
      } else {
        id = title.substring(0, 50);
      }
    }
    if (!id) {continue;}

    const message = createDodFmrMessage(id, title, href, currentSectionDate);
    messages.push(message);
  }

  return messages;
}

// Helper function to create DoD FMR message object.
// Date resolution priority:
//   1. Explicit YYYYMMDD in the filename (e.g., VOL_04_CH_24_20260304_...)
//   2. Explicit date string in the link text (DD Mon YYYY, M/D/YYYY, YYYY-MM-DD)
//   3. Section month/year from the surrounding "Month YYYY" heading, day=01
//   4. Final fallback: 2000-01-01
function createDodFmrMessage(id, title, href, sectionDate) {
  let pubDateObj = null;

  // 1. Filename date (8-digit YYYYMMDD)
  const filenameMatch = href.match(/(20[0-9]{2})([01][0-9])([0-3][0-9])/);
  if (filenameMatch) {
    const y = parseInt(filenameMatch[1], 10);
    const m = parseInt(filenameMatch[2], 10) - 1;
    const d = parseInt(filenameMatch[3], 10);
    const candidate = new Date(Date.UTC(y, m, d));
    if (!isNaN(candidate.getTime())) {pubDateObj = candidate;}
  }

  // 2. Explicit date in title
  if (!pubDateObj) {
    const dateMatch = title.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})/i) ||
                      title.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) ||
                      title.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (dateMatch) {
      try {
        const candidate = new Date(dateMatch[0]);
        if (!isNaN(candidate.getTime())) {pubDateObj = candidate;}
      } catch (_) { /* fall through */ }
    }
  }

  // 3. Section month/year fallback (1st of that month)
  if (!pubDateObj && sectionDate instanceof Date && !isNaN(sectionDate.getTime())) {
    pubDateObj = sectionDate;
  }

  // 4. Final fallback
  if (!pubDateObj) {
    pubDateObj = new Date('2000-01-01');
  }

  const pubDate = pubDateObj.toISOString();

  return {
    id: id,
    subject: title,
    link: href,
    pubDate: pubDate,
    pubDateObj: pubDateObj,
    type: 'dodfmr',
    searchText: `${id} ${title}`.toLowerCase()
  };
}

// Generic static data loader (reduces duplication across IGMC, SECNAV, ALNAV)
function loadStaticData(config) {
  const { dataKey, metaKey, typeName } = config;
  const typeUpper = typeName.toUpperCase();

  console.log(`Loading ${typeUpper} from static data file...`);

  try {
    // Check if data is available
    const data = window[dataKey];
    if (typeof data === 'undefined' || !Array.isArray(data)) {
      console.warn(`${dataKey} data not found or invalid`);
      return [];
    }

    console.log(`Found ${data.length} ${typeUpper} in static data`);

    // Transform data into message format
    const transformed = data.map(item => {
      // Parse publication date
      let pubDateObj = new Date();
      if (item.pubDate) {
        try {
          pubDateObj = new Date(item.pubDate);
          if (isNaN(pubDateObj.getTime())) {
            pubDateObj = new Date();
          }
        } catch (e) {
          console.warn(`Could not parse date: ${item.pubDate}`);
        }
      }

      return {
        id: item.id,
        subject: item.subject || item.title,
        link: item.link,
        pubDate: pubDateObj.toISOString(),
        pubDateObj: pubDateObj,
        type: typeName,
        description: item.description || '',
        searchText: `${item.id} ${item.title} ${item.subject || ''} ${item.description || ''}`.toLowerCase()
      };
    });

    // Sort by publication date descending (newest first)
    transformed.sort((a, b) => b.pubDateObj - a.pubDateObj);

    console.log(`Loaded ${transformed.length} ${typeUpper}`);

    // Log metadata if available
    const meta = window[metaKey];
    if (meta) {
      console.log(`[${typeUpper}] Source:`, meta.sourceUrl);
      console.log(`[${typeUpper}] Generated:`, meta.generatedAt);
    }

    return transformed;
  } catch (error) {
    console.error(`Error loading ${typeUpper}:`, error);
    return [];
  }
}

// Load IGMC Checklists from static data file
function loadIgmcChecklists() {
  console.log('Loading IGMC Checklists from static data file...');

  try {
    // Check if FA_CHECKLISTS data is available (loaded from lib/fa-checklists.js)
    if (typeof window.FA_CHECKLISTS === 'undefined' || !Array.isArray(window.FA_CHECKLISTS)) {
      console.warn('FA_CHECKLISTS data not found or invalid');
      allIgmcChecklists = [];
      return;
    }

    const checklists = window.FA_CHECKLISTS;
    console.log(`Found ${checklists.length} IGMC Checklists in static data`);

    // Transform IGMC Checklists data into message format
    allIgmcChecklists = checklists.map(checklist => {
      // Use effective date as pubDate, or default to current date
      let pubDateObj = new Date();
      if (checklist.effectiveDate) {
        try {
          // Try to parse the effective date (format: "01 Jan 2024")
          const parsedDate = new Date(checklist.effectiveDate);
          if (!isNaN(parsedDate.getTime())) {
            pubDateObj = parsedDate;
          }
        } catch (e) {
          console.warn(`Could not parse date: ${checklist.effectiveDate}`);
        }
      }

      // Create a formatted subject line
      const subject = `${checklist.faNumber}: ${checklist.functionalArea} - ${checklist.category}`;

      // Create description with checklist details
      const description = `
        <strong>FA Number:</strong> ${checklist.faNumber}<br>
        <strong>Functional Area:</strong> ${checklist.functionalArea}<br>
        <strong>Category:</strong> ${checklist.category}<br>
        <strong>Sponsor:</strong> ${checklist.sponsor}<br>
        <strong>Effective Date:</strong> ${checklist.effectiveDate}
      `;

      return {
        id: checklist.faNumber,
        subject: subject,
        link: window.FA_CHECKLISTS_META?.sourceUrl || 'https://www.igmc.marines.mil/Divisions/Inspections-Division/Checklists/',
        pubDate: pubDateObj.toISOString(),
        pubDateObj: pubDateObj,
        type: 'igmc',
        description: description,
        searchText: `${checklist.faNumber} ${checklist.functionalArea} ${checklist.category} ${checklist.sponsor}`.toLowerCase(),
        // Include original checklist data for reference
        igmcChecklist: checklist
      };
    });

    // Sort by effective date descending (newest first)
    allIgmcChecklists.sort((a, b) => {
      return b.pubDateObj - a.pubDateObj;
    });

    console.log(`Loaded ${allIgmcChecklists.length} IGMC Checklists`);

    // Log metadata if available
    if (window.FA_CHECKLISTS_META) {
      console.log('[IGMC] Source:', window.FA_CHECKLISTS_META.sourceUrl);
      console.log('[IGMC] Generated:', window.FA_CHECKLISTS_META.generatedAt);
    }
  } catch (error) {
    console.error('Error loading IGMC Checklists:', error);
    allIgmcChecklists = [];
  }
}

// Load Court-Martial Reports from the static data file generated by
// scripts/fetch-court-martial.mjs. Same shape as the FA checklist loader: no
// network call at runtime, so this tab renders even with the proxy down.
function loadCourtMartialReports() {
  try {
    if (typeof window.COURT_MARTIAL_REPORTS === 'undefined' || !Array.isArray(window.COURT_MARTIAL_REPORTS)) {
      console.warn('COURT_MARTIAL_REPORTS data not found or invalid');
      allCourtMartial = [];
      return;
    }

    const sourceUrl = window.COURT_MARTIAL_META?.sourceUrl || 'https://www.sja.marines.mil/Court-Martial-Reports/';

    allCourtMartial = window.COURT_MARTIAL_REPORTS.map(report => {
      // publicationDate is M/D/YYYY. Fall back to the first of the report month
      // so a malformed date never lands the record on today and pins it to the
      // top of a newest-first sort.
      const parsed = new Date(report.publicationDate);
      const fallback = new Date(`${report.period}-01T00:00:00Z`);
      const pubDateObj = isNaN(parsed.getTime())
        ? (isNaN(fallback.getTime()) ? new Date(0) : fallback)
        : parsed;

      const subject = `${report.title} Court-Martial Dispositions`;
      const searchText = `${report.title} ${report.reportMonth} ${report.reportYear} court martial dispositions general special ${report.description}`.toLowerCase();

      return {
        id: report.title,
        numericId: report.period,
        subject: subject,
        title: report.title,
        // Deep link to the month's PDF. The listing page is the fallback when a
        // record carries no href.
        link: report.url || sourceUrl,
        pubDate: pubDateObj.toISOString(),
        pubDateObj: pubDateObj,
        summary: report.description,
        description: `${report.description}. Reporting period ${report.reportMonth} ${report.reportYear}. Published ${report.publicationDate}.`,
        category: 'Court-Martial Dispositions',
        type: 'cmr',
        searchText: searchText,
        // filterMessages assumes searchTokens exists on every message.
        searchTokens: searchText.split(/\s+/).filter(token => token.length > 2),
        detailsFetched: true,
        maradminNumber: null,
        courtMartialReport: report
      };
    });

    allCourtMartial.sort((a, b) => b.pubDateObj - a.pubDateObj);
    console.log(`Loaded ${allCourtMartial.length} Court-Martial Reports`);

    if (window.COURT_MARTIAL_META) {
      console.log('[CMR] Source:', window.COURT_MARTIAL_META.sourceUrl);
      console.log('[CMR] Coverage:', window.COURT_MARTIAL_META.coverage);
    }
  } catch (error) {
    ErrorAnalytics.track('loadCourtMartialReports', error, { source: 'lib/court-martial-data.js' });
    console.error('Error loading Court-Martial Reports:', error);
    allCourtMartial = [];
  }
}

// Load DoD Issuances (DoDI) from the static data file generated by
// scripts/fetch-dodi.mjs. No network call at runtime. An empty or missing file
// registers as a feed failure so the tab reads "failed to load", never "no
// messages found": zero here means the workstation fetch has not run yet.
function loadDodIssuances() {
  const source = 'lib/dodi-data.js';
  try {
    const rows = Array.isArray(window.DODI_ISSUANCES) ? window.DODI_ISSUANCES : null;
    if (!rows || rows.length === 0) {
      allDodi = [];
      feedLoadErrors.dodi = `Static data file ${source} is ${rows ? 'empty' : 'missing'}. Run npm run fetch-dodi from a workstation and redeploy.`;
      console.warn('[DODI]', feedLoadErrors.dodi);
      return;
    }
    allDodi = rows.map(d => {
      // esd.whs.mil ships M/D/YYYY. Normalize to ISO so the date filter and
      // sort match every other type. Invalid dates fall to epoch and sort last.
      const parsed = d.issuanceDate ? new Date(d.issuanceDate) : new Date(0);
      const pubDateObj = isNaN(parsed.getTime()) ? new Date(0) : parsed;
      const id = d.id || '';
      // Multi-volume issuances (DoDI 1402.03 has five, 5154.31 has six) share
      // one id and often one subject; only the PDF filename carries the volume.
      // Surface it so five identical-looking cards read as five documents.
      const volMatch = /vol(?:ume)?[_-]?0*(\d+)/i.exec(d.link || '');
      const volSuffix = volMatch && !/vol/i.test(d.subject || '') ? ` (Volume ${volMatch[1]})` : '';
      const subject = ((d.subject || '').trim() || id) + volSuffix;
      const chSuffix = d.chNumber && d.chDate ? ` (${d.chNumber} ${d.chDate})` : '';
      const searchText = `${id} ${subject} ${d.opr || ''} ${d.relatedMemo || ''}`.toLowerCase();
      return {
        id,
        numericId: id,
        subject,
        title: id,
        link: d.link || window.DODI_META?.sourceUrl || 'https://www.esd.whs.mil/Directives/issuances/dodi/',
        pubDate: pubDateObj.toISOString(),
        pubDateObj,
        summary: `${d.opr || ''}${chSuffix}`.trim(),
        description: `OPR ${d.opr || 'n/a'}. ${d.chNumber ? 'Change ' + d.chNumber + ' on ' + d.chDate + '. ' : ''}${d.relatedMemo ? 'Related memo ' + d.relatedMemo + '.' : ''}`.trim(),
        category: 'DoD Issuance',
        type: 'dodi',
        searchText,
        // filterMessages assumes searchTokens exists on every message.
        searchTokens: searchText.split(/\s+/).filter(token => token.length > 2),
        detailsFetched: true,
        maradminNumber: null
      };
    });
    allDodi.sort((a, b) => (b.pubDateObj - a.pubDateObj) || a.id.localeCompare(b.id));
    delete feedLoadErrors.dodi;
    console.log(`Loaded ${allDodi.length} DoD Issuances from ${source}`);
  } catch (error) {
    ErrorAnalytics.track('loadDodIssuances', error, { source });
    console.error('Error loading DoD Issuances:', error);
    allDodi = [];
    feedLoadErrors.dodi = error.message || 'Unknown error';
  }
}

// Load DD Forms from the static data file generated by
// scripts/fetch-dd-forms.mjs. Same contract as loadDodIssuances.
function loadDdForms() {
  const source = 'lib/dd-forms-data.js';
  try {
    const rows = Array.isArray(window.DD_FORMS) ? window.DD_FORMS : null;
    if (!rows || rows.length === 0) {
      allDodForms = [];
      feedLoadErrors.dodforms = `Static data file ${source} is ${rows ? 'empty' : 'missing'}. Run npm run fetch-dd-forms from a workstation and redeploy.`;
      console.warn('[DD Forms]', feedLoadErrors.dodforms);
      return;
    }
    allDodForms = rows.map(f => {
      // Edition dates arrive as M/D/YYYY or M/YYYY. V8 rejects M/YYYY, so it
      // is read as the first of that month. Anything else unparseable falls
      // to epoch rather than today, so it never pins itself to the top.
      const edition = (f.edition || '').trim();
      const monthOnly = /^(\d{1,2})\/(\d{4})$/.exec(edition);
      const parsed = monthOnly ? new Date(`${monthOnly[1]}/1/${monthOnly[2]}`) : (edition ? new Date(edition) : new Date(0));
      const pubDateObj = isNaN(parsed.getTime()) ? new Date(0) : parsed;
      const searchText = `${f.id} ${f.title} ${f.opr || ''} ${f.controlled || ''}`.toLowerCase();
      return {
        id: f.id,
        subject: f.title,
        link: f.link || f.sourcePage || window.DD_FORMS_META?.sourceUrl || 'https://www.esd.whs.mil/Directives/forms/',
        pubDate: pubDateObj.toISOString(),
        pubDateObj,
        type: 'dodforms',
        edition: f.edition,
        controlled: f.controlled,
        opr: f.opr,
        searchText,
        searchTokens: searchText.split(/\s+/).filter(token => token.length > 2)
      };
    });
    delete feedLoadErrors.dodforms;
    console.log(`Loaded ${allDodForms.length} DD Forms from ${source}`);
  } catch (error) {
    ErrorAnalytics.track('loadDdForms', error, { source });
    console.error('Error loading DD Forms:', error);
    allDodForms = [];
    feedLoadErrors.dodforms = error.message || 'Unknown error';
  }
}

// Load SECNAV Directives from static data file
function loadSecnavDirectives() {
  allSecnavs = loadStaticData({
    dataKey: 'SECNAV_DIRECTIVES',
    metaKey: 'SECNAV_META',
    typeName: 'secnav'
  });
}

// Load ALNAV Messages from static data file
function loadAlnavMessages() {
  allAlnavs = loadStaticData({
    dataKey: 'ALNAV_MESSAGES',
    metaKey: 'ALNAV_META',
    typeName: 'alnav'
  });
}

// Fetch full message details from the message page
async function fetchMessageDetails(message) {
  if (message.detailsFetched) {return message;}

  try {
    // Route message detail fetch through the Render proxy only
    const html = await fetchViaCustomProxy(message.link);
    if (!html) {throw new Error('Proxy fetch failed for message details');}

    // Parse the HTML content
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const bodyText = doc.body?.textContent || '';

    if (message.type === 'maradmin') {
      // Extract MARADMIN number from content
      const maradminMatch = bodyText.match(/MARADMIN\s+(?:NUMBER\s+)?(\d+[/-]\d+)/i);

      if (maradminMatch) {
        message.maradminNumber = maradminMatch[1];
        message.id = `MARADMIN ${maradminMatch[1]}`;
      }

    } else if (message.type === 'mcpub') {
      // Extract PDF download link for MCPEL items
      const pdfLinkElement = doc.querySelector('a.button-primary[href*=".pdf"]');

      if (pdfLinkElement) {
        let pdfUrl = pdfLinkElement.getAttribute('href');

        // Make sure it's an absolute URL
        if (pdfUrl && !pdfUrl.startsWith('http')) {
          pdfUrl = 'https://www.marines.mil' + pdfUrl;
        }

        message.pdfUrl = pdfUrl;

        // Extract publication title from the link
        const titleElement = pdfLinkElement.querySelector('.relatedattachmenttitle');
        if (titleElement) {
          const pubTitle = titleElement.textContent.trim();
          message.id = pubTitle;
        }
      }

      // Extract basic info for MCPEL items
      message.mcpubInfo = extractMCPubInfo(bodyText);
    }

    message.detailsFetched = true;

    // Update cache
    cacheData();

    console.log(`Fetched details for ${message.id}:`, message);
    return message;

  } catch(error) {
    console.error(`Error fetching details for ${message.id}:`, error);
    message.detailsFetched = true; // Mark as attempted
    return message;
  }
}

// Extract MCPub specific information
function extractMCPubInfo(content) {
  const info = {
    description: '',
    subject: '',
    effectiveDate: ''
  };

  // Look for subject/description
  const subjectMatch = content.match(/(?:subject|description)[:.\s]+([^\n.]+)/i);
  if (subjectMatch) {
    info.subject = subjectMatch[1].trim().substring(0, 200);
  }

  // Look for effective date
  const dateMatch = content.match(/effective(?:\s+date)?[:.\s]+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/i);
  if (dateMatch) {
    info.effectiveDate = dateMatch[1];
  }

  return info;
}


// Parse RSS XML - Enhanced to extract more metadata
function parseRSS(xmlText, type){
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText,"application/xml");
  // Handle both RSS (item) and Atom (entry) formats
  let items = Array.from(xml.querySelectorAll("item"));
  if (items.length === 0) {
    items = Array.from(xml.querySelectorAll("entry"));
  }

  console.log(`Total RSS items found for ${type}: ${items.length}`);

  const parsed = items.map((item, index) => {
    const title = item.querySelector("title")?.textContent || "";
    // Handle both RSS (link as text) and Atom (link as href attribute)
    let link = item.querySelector("link")?.textContent || "";
    if (!link) {
      link = item.querySelector("link")?.getAttribute("href") || "";
    }
    // Handle both RSS (pubDate) and Atom (published/updated)
    const pubDate = item.querySelector("pubDate")?.textContent ||
                    item.querySelector("published")?.textContent ||
                    item.querySelector("updated")?.textContent || "";
    const description = item.querySelector("description")?.textContent ||
                       item.querySelector("media\\:description")?.textContent ||
                       item.querySelector("summary")?.textContent || "";
    const category = item.querySelector("category")?.textContent || "";

    let id, numericId, subject;

    if (type === 'maradmin') {
      // Extract MARADMIN ID from multiple sources
      let idMatch = title.match(/MARADMIN\s+(\d+[/-]\d+)/i);
      if (!idMatch && description) {
        idMatch = description.match(/MARADMIN\s+(\d+[/-]\d+)/i);
      }

      if (idMatch) {
        id = idMatch[0];
        numericId = idMatch[1];
        subject = title.replace(/MARADMIN\s+\d+[/-]?\d*\s*[-:]?\s*/i, "").trim();
      } else {
        const linkMatch = link.match(/\/Article\/(\d+)\//);
        id = linkMatch ? `Article ${linkMatch[1]}` : `Message ${index + 1}`;
        numericId = linkMatch ? linkMatch[1] : String(index + 1);
        subject = title;
      }
    } else if (type === 'mcpub') {
      // Extract MCPUB ID from title (e.g., "MCO 5110.1D", "MCBUL 5000")
      const mcpubMatch = title.match(/(MCO|MCBUL|MCRP|FMFM|MCWP|NAVMC)\s+[\d.-]+[A-Z]*(?:\.\d+[A-Z]*)?/i);
      if (mcpubMatch) {
        id = mcpubMatch[0];
        numericId = mcpubMatch[0];
        subject = title.replace(/(MCO|MCBUL|MCRP|FMFM|MCWP|NAVMC)\s+[\d.-]+[A-Z]*(?:\.\d+[A-Z]*)?\s*[-:]?\s*/i, "").trim();
      } else {
        const linkMatch = link.match(/\/Article\/(\d+)\//);
        id = linkMatch ? `Article ${linkMatch[1]}` : `MCPUB ${index + 1}`;
        numericId = linkMatch ? linkMatch[1] : String(index + 1);
        subject = title;
      }
    } else if (type === 'alnav') {
      // Extract ALNAV ID from title (e.g., "ALNAV 001/25")
      const alnavMatch = title.match(/ALNAV\s+(\d+[/-]\d+)/i);
      if (alnavMatch) {
        id = alnavMatch[0];
        numericId = alnavMatch[1];
        subject = title.replace(/ALNAV\s+\d+[/-]?\d*\s*[-:]?\s*/i, "").trim();
      } else {
        id = `ALNAV ${index + 1}`;
        numericId = String(index + 1);
        subject = title;
      }
    } else if (type === 'almar') {
      // Extract ALMAR ID from description field first, then fall back to title
      let almarMatch = null;
      if (description) {
        almarMatch = description.match(/ALMAR\s+(\d+[/-]\d+)/i);
      }
      if (!almarMatch) {
        almarMatch = title.match(/ALMAR\s+(\d+[/-]\d+)/i);
      }

      if (almarMatch) {
        id = almarMatch[0];
        numericId = almarMatch[1];
        subject = title.replace(/ALMAR\s+\d+[/-]?\d*\s*[-:]?\s*/i, "").trim();
      } else {
        id = `ALMAR ${index + 1}`;
        numericId = String(index + 1);
        subject = title;
      }
    } else if (type === 'secnav') {
      // Extract SECNAV ID from title (e.g., "SECNAV 5000.1")
      const directiveMatch = title.match(/SECNAV\s+[\d.]+[A-Z]*/i);
      if (directiveMatch) {
        id = directiveMatch[0];
        numericId = directiveMatch[0];
        subject = title.replace(/SECNAV\s+[\d.]+[A-Z]*\s*[-:]?\s*/i, "").trim();
      } else {
        id = `SECNAV ${index + 1}`;
        numericId = String(index + 1);
        subject = title;
      }
    } else if (type === 'jtr') {
      // JTR items - use title as-is or extract from RSS feed
      id = title.substring(0, 50);
      numericId = String(index + 1);
      subject = title;
    }

    // Clean and extract description
    const cleanDescription = description.replace(/<[^>]*>/g, "").trim();
    const summary = firstSentence(cleanDescription);

    // Build comprehensive search index
    const searchText = `${id} ${subject} ${cleanDescription}`.toLowerCase();
    // Tokenize for faster word-based searching
    const searchTokens = searchText.split(/\s+/).filter(token => token.length > 2);

    return {
      id,
      numericId,
      subject,
      title,
      link,
      pubDate: new Date(pubDate).toISOString(),
      pubDateObj: new Date(pubDate),
      summary,
      description: cleanDescription,
      category,
      type, // Add message type
      searchText: searchText,
      searchTokens: searchTokens, // Pre-tokenized for faster search
      detailsFetched: false,
      maradminNumber: null
    };
  });

  console.log(`Parsed ${parsed.length} ${type.toUpperCase()}s from ${items.length} RSS items`);
  return parsed;
}

// Switch between message types
function switchMessageType(type) {
  currentMessageType = type;

  // Update button states and ARIA attributes for accessibility
  messageTypeButtons.forEach(btn => {
    const isActive = btn.dataset.type === type;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive);
  });

  // Save preference
  localStorage.setItem('filter_message_type', type);

  updateTabHowTo(type);
  filterMessages();
}

// Show humorous error message for ALNAV/SECNAV
function showAlnavSecnavErrorMessage() {
  resultsDiv.innerHTML = `
    <div style="max-width: 800px; margin: 3rem auto; padding: 2rem; background: linear-gradient(135deg, #fff3cd 0%, #f8d7da 100%); border: 3px solid #cc0000; border-radius: 12px; text-align: center; box-shadow: 0 4px 16px rgba(0,0,0,0.15);">
      <h2 style="color: #cc0000; font-size: 2rem; font-weight: 800; margin-bottom: 1rem; text-transform: uppercase;">
        🦅 SEMPER GUMBY! We're Flexible. 🦅
      </h2>
      <div style="background: white; padding: 1.5rem; border-radius: 8px; margin: 1.5rem 0; border-left: 4px solid #cc0000;">
        <p style="color: #333; font-size: 1.1rem; line-height: 1.8; margin: 0;">
          <strong style="color: #cc0000;">Attention to orders!</strong> The official guidance feed is currently under scheduled (but violent) maintenance. The engineers are wrestling with the ${currentMessageType.toUpperCase()} API link to get the latest directives loaded.
        </p>
      </div>
      <p style="color: #721c24; font-size: 1rem; font-weight: 600; margin-top: 1.5rem;">
        ⛔ Do not attempt to pass this point! We'll be back online before you can muster a fresh pot of coffee. Ooh-rah!
      </p>
    </div>
  `;
  statusDiv.textContent = `${currentMessageType.toUpperCase()} feed temporarily unavailable`;

  // Hide summary stats
  const summaryStats = document.getElementById('summaryStats');
  if (summaryStats) {
    summaryStats.classList.add('hidden');
  }
}

// Search match for one record. Words of three or more characters must all
// appear (AND logic, partial match inside a token, any order). A term with no
// word that long falls back to a plain substring match on the search text.
// Tokens are derived from searchText on first use: several loaders (ALNAV,
// SECNAV, DODFMR, FA checklists, DoDI, DD forms) never stored searchTokens,
// so a two-word search on All Messages threw on the first such record and
// left the list and the status line stale.
function matchesSearch(m, term) {
  const text = m.searchText || '';
  const words = term.split(/\s+/).filter(word => word.length > 2);
  if (words.length === 0) {
    return text.includes(term);
  }
  if (words.length === 1) {
    return text.includes(words[0]);
  }
  if (!m.searchTokens) {
    m.searchTokens = text.split(/\s+/).filter(token => token.length > 2);
  }
  return words.every(word => m.searchTokens.some(token => token.includes(word)));
}

// Filter and Search Functions
function filterMessages() {
  const searchTerm = searchInput.value.toLowerCase().trim();
  const dateRange = effectiveDateRange(currentMessageType);
  syncDateRangeButtons();

  // Get messages based on current type
  let allMessages = [];
  if (currentMessageType === 'maradmin') {
    allMessages = [...allMaradmins];
  } else if (currentMessageType === 'mcpub') {
    allMessages = [...allMcpubs];
  } else if (currentMessageType === 'almar') {
    allMessages = [...allAlmars];
  } else if (currentMessageType === 'dodforms') {
    allMessages = [...allDodForms];
  } else if (currentMessageType === 'igmc') {
    allMessages = [...allIgmcChecklists];
  } else if (currentMessageType === 'jtr') {
    allMessages = [...allJtrs];
  } else if (currentMessageType === 'dodfmr') {
    allMessages = [...allDodFmr];
  } else if (currentMessageType === 'secnav') {
    allMessages = [...allSecnavs];
  } else if (currentMessageType === 'alnav') {
    allMessages = [...allAlnavs];
  } else if (currentMessageType === 'navmc') {
    allMessages = [...allNavmcForms];
  } else if (currentMessageType === 'dodi') {
    allMessages = [...allDodi];
  } else if (currentMessageType === 'cmr') {
    allMessages = [...allCourtMartial];
  } else if (currentMessageType === 'all') {
    // Every connector-backed feed, ALNAV and SECNAV included. Only the
    // SharePoint link tabs (PAA/PAAN/TAN/FAN/ICAN) have no data to add.
    allMessages = allFeedMessages();
    allMessages.sort((a,b)=>new Date(b.pubDate)-new Date(a.pubDate));
  }

  console.log(`Starting filter with ${allMessages.length} total ${currentMessageType.toUpperCase()} messages`);
  let filtered = allMessages;

  // Apply date filter uniformly - every type, catalogs included
  if (dateRange > 0) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - dateRange);
    console.log(`Filtering by date: last ${dateRange} days (since ${cutoffDate.toLocaleDateString()})`);
    filtered = filtered.filter(m => m.pubDateObj >= cutoffDate);
    console.log(`After date filter: ${filtered.length} messages`);
  }

  // Apply search filter. One matcher serves the list, the status line, and
  // the tab counters, so the three never disagree.
  if (searchTerm) {
    console.log(`Filtering by search term: "${searchTerm}"`);
    filtered = filtered.filter(m => matchesSearch(m, searchTerm));
    console.log(`After search filter: ${filtered.length} messages`);
  }

  currentMessages = filtered;
  renderMaradmins(currentMessages);
  updateResultsCount();
  updateTabCounters();
}

function clearSearch() {
  searchInput.value = "";
  currentDateRange = DEFAULT_DATE_RANGE;
  handleDateRangeChange();
}

// Restore filter preferences from localStorage
function restoreFilterPreferences() {
  // Restore message type
  const savedMessageType = localStorage.getItem('filter_message_type');
  if (savedMessageType && savedMessageType !== 'maradmin') {
    currentMessageType = savedMessageType;
    messageTypeButtons.forEach(btn => {
      const isActive = btn.dataset.type === savedMessageType;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive);
    });
  }

  // Restore date range
  const savedDateRange = localStorage.getItem('filter_date_range');
  if (savedDateRange) {
    currentDateRange = parseInt(savedDateRange);
    handleDateRangeChange();
  }
}

// Handle quick filter button clicks
function handleQuickFilter(button) {
  const days = button.dataset.days;

  // Update button states and ARIA attributes for accessibility
  quickFilterButtons.forEach(btn => {
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
  });
  button.classList.add('active');
  button.setAttribute('aria-pressed', 'true');

  // Update current date range
  currentDateRange = parseInt(days);

  // Save preference
  localStorage.setItem('filter_date_range', days);

  // Filter messages
  filterMessages();
}

// Handle date range change (for programmatic updates)
function handleDateRangeChange() {
  // Update quick filter button states and ARIA attributes for accessibility
  quickFilterButtons.forEach(btn => {
    const isActive = parseInt(btn.dataset.days) === currentDateRange;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive);
  });

  // Save preference
  localStorage.setItem('filter_date_range', String(currentDateRange));

  filterMessages();
}

// Start auto-refresh every 10 minutes
function startAutoRefresh() {
  // Auto-refresh every 10 minutes (600000 ms)
  setInterval(() => {
    console.log('Auto-refreshing feeds...');
    fetchAllFeeds();
  }, 600000); // 10 minutes
}

function updateResultsCount() {
  const range = effectiveDateRange(currentMessageType);
  const term = searchInput.value.trim();
  // Denominator is every message in scope, not every message loaded. Against
  // the old "17 of 500", the 500 counted records the active filter had already
  // excluded, so the line contradicted the date range printed beneath it.
  const scopeTotal = countInScope(allFeedMessages(), 'all');

  let countText;
  if (scopeTotal === 0) {
    // "Showing all 0" reads as a boast about nothing.
    countText = `Showing 0 messages`;
  } else if (currentMessages.length === scopeTotal) {
    countText = `Showing all ${scopeTotal} messages`;
  } else {
    countText = `Showing ${currentMessages.length} of ${scopeTotal} messages`;
  }
  if (range > 0) {
    countText += ` from ${dateRangeLabel(range)}`;
  }
  if (term) {
    countText += ` matching "${term}"`;
  }
  statusDiv.textContent = countText;
}

// Update tab counters with filtered message counts
function updateTabCounters() {

  // Helper function to get filtered count for a type. The range is resolved
  // per type, so an exempt tab reports its full catalog rather than the
  // handful of entries inside the default window.
  function getFilteredCount(messages, type) {
    return countInScope(messages, type);
  }

  // Update each tab with its count
  messageTypeButtons.forEach(btn => {
    const type = btn.dataset.type;
    let count = 0;
    let baseText = '';

    switch(type) {
      case 'maradmin':
        count = getFilteredCount(allMaradmins, type);
        baseText = 'MARADMIN';
        break;
      case 'mcpub':
        count = getFilteredCount(allMcpubs, type);
        baseText = 'MCPEL';
        break;
      case 'alnav':
        count = getFilteredCount(allAlnavs, type);
        baseText = 'ALNAV';
        break;
      case 'almar':
        count = getFilteredCount(allAlmars, type);
        baseText = 'ALMAR';
        break;
      case 'dodforms':
        count = getFilteredCount(allDodForms, type);
        baseText = 'DD FORMS';
        break;
      case 'igmc':
        count = getFilteredCount(allIgmcChecklists, type);
        baseText = 'FA CHECKLISTS';
        break;
      case 'cmr':
        count = getFilteredCount(allCourtMartial, type);
        baseText = 'COURT MARTIAL';
        break;
      case 'navmc':
        count = getFilteredCount(allNavmcForms, type);
        baseText = 'NAVMC FORMS';
        break;
      case 'secnav':
        count = getFilteredCount(allSecnavs, type);
        baseText = 'SECNAV';
        break;
      case 'jtr':
        count = getFilteredCount(allJtrs, type);
        baseText = 'DTMO (JTR)';
        break;
      case 'dodfmr':
        count = getFilteredCount(allDodFmr, type);
        baseText = 'DODFMR';
        break;
      case 'dodi':
        count = getFilteredCount(allDodi, type);
        baseText = 'DODI';
        break;
      case 'paa':
      case 'paan':
      case 'tan':
      case 'fan':
      case 'ican':
        // External SharePoint links - leave anchor content untouched
        return;
      case 'all':
        // Every feed the All view aggregates, static types included. Leaving
        // Court-Martial out here read 3189 on the badge over a 3302-row list.
        count = getFilteredCount([...allMaradmins, ...allMcpubs, ...allAlmars, ...allAlnavs, ...allSecnavs, ...allDodForms, ...allIgmcChecklists, ...allNavmcForms, ...allJtrs, ...allDodFmr, ...allDodi, ...allCourtMartial], type);
        baseText = 'All Messages';
        break;
    }

    // Update button text with counter badge and ARIA label for accessibility
    btn.innerHTML = `${baseText} <span class="tab-counter" aria-label="${count} ${count === 1 ? 'message' : 'messages'}">${count}</span>`;
  });
}

// Render summary statistics panel
function renderSummaryStats() {
  // Same denominator as the status line: messages in scope, not loaded.
  const totalShowingText = `${currentMessages.length} of ${countInScope(allFeedMessages(), 'all')}`;

  // Get date range
  const dates = currentMessages.map(m => m.pubDateObj).sort((a, b) => a - b);
  const oldestDate = dates.length > 0 ? formatDate(dates[0]) : 'N/A';
  const newestDate = dates.length > 0 ? formatDate(dates[dates.length - 1]) : 'N/A';

  // Count by type if showing all (ALNAV and SECNAV excluded from All Messages)
  let typeBreakdown = '';
  if (currentMessageType === 'all') {
    const maradminCount = currentMessages.filter(m => m.type === 'maradmin').length;
    const mcpubCount = currentMessages.filter(m => m.type === 'mcpub').length;
    const almarCount = currentMessages.filter(m => m.type === 'almar').length;
    const dodFormsCount = currentMessages.filter(m => m.type === 'dodforms').length;
    const igmcCount = currentMessages.filter(m => m.type === 'igmc').length;
    const navmcCount = currentMessages.filter(m => m.type === 'navmc').length;
    const jtrCount = currentMessages.filter(m => m.type === 'jtr').length;
    const dodfmrCount = currentMessages.filter(m => m.type === 'dodfmr').length;
    const alnavCount = currentMessages.filter(m => m.type === 'alnav').length;
    const secnavCount = currentMessages.filter(m => m.type === 'secnav').length;
    const dodiCount = currentMessages.filter(m => m.type === 'dodi').length;
    typeBreakdown = `
      <div class="stat-item">
        <span class="stat-label">MARADMIN:</span>
        <span class="stat-value">${maradminCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">ALMAR:</span>
        <span class="stat-value">${almarCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">ALNAV:</span>
        <span class="stat-value">${alnavCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">SECNAV:</span>
        <span class="stat-value">${secnavCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">DODI:</span>
        <span class="stat-value">${dodiCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">MCPEL:</span>
        <span class="stat-value">${mcpubCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">DODFMR:</span>
        <span class="stat-value">${dodfmrCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">DTMO (JTR):</span>
        <span class="stat-value">${jtrCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">FA CHECKLISTS:</span>
        <span class="stat-value">${igmcCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">NAVMC FORMS:</span>
        <span class="stat-value">${navmcCount}</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">DD FORMS:</span>
        <span class="stat-value">${dodFormsCount}</span>
      </div>
    `;
  }

  // Check if stats should be collapsed (from localStorage)
  const isCollapsed = localStorage.getItem('stats_collapsed') === 'true';

  summaryStatsDiv.innerHTML = `
    <div class="stats-header">
      <h3>Summary Overview</h3>
      <button class="stats-toggle-btn" onclick="toggleSummaryStats()">
        ${isCollapsed ? '▼' : '▲'}
      </button>
    </div>
    <div class="stats-grid ${isCollapsed ? 'collapsed' : ''}">
      <div class="stat-item">
        <span class="stat-label">Total Showing:</span>
        <span class="stat-value">${totalShowingText}</span>
      </div>
      ${typeBreakdown}
      <div class="stat-item">
        <span class="stat-label">Date Range:</span>
        <span class="stat-value">${oldestDate} - ${newestDate}</span>
      </div>
    </div>
  `;
  sanitizeInPlace(summaryStatsDiv);
}

// Toggle summary stats collapse/expand
function toggleSummaryStats() {
  const statsGrid = summaryStatsDiv.querySelector('.stats-grid');
  const toggleBtn = summaryStatsDiv.querySelector('.stats-toggle-btn');

  if (statsGrid.classList.contains('collapsed')) {
    statsGrid.classList.remove('collapsed');
    toggleBtn.textContent = '▲';
    localStorage.setItem('stats_collapsed', 'false');
  } else {
    statsGrid.classList.add('collapsed');
    toggleBtn.textContent = '▼';
    localStorage.setItem('stats_collapsed', 'true');
  }
}

// Feature removed: Copy link to clipboard functionality has been removed per APPLICATION_CONFIG

// Utilities
function firstSentence(text) {
  if(!text) {return "";}
  const m = text.replace(/<[^>]*>/g,"").match(/^[^.!?]+[.!?]/);
  return m ? m[0] : text.substring(0,150)+"...";
}

// Empty result set with a recorded fetch failure is a load error, not a
// filter miss. The prior single message made a blocked cross-origin fetch
// indistinguishable from a search returning nothing.
// Built with textContent to keep upstream error strings out of innerHTML.
function renderEmptyState() {
  resultsDiv.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'no-results';
  wrapper.setAttribute('role', 'status');

  const failure = feedLoadErrors[currentMessageType];
  const primary = document.createElement('p');
  primary.textContent = failure
    ? 'This source failed to load. Results are unavailable, not empty.'
    : 'No messages found matching your criteria.';
  wrapper.appendChild(primary);

  if (failure) {
    const detail = document.createElement('p');
    detail.className = 'no-results-detail';
    detail.textContent = `Reason: ${failure}`;
    wrapper.appendChild(detail);

    const hint = document.createElement('p');
    hint.className = 'no-results-detail';
    hint.textContent = /^Static data file/.test(failure)
      ? 'This source is a committed data file, not a live fetch. It fills in on the next deploy after the fetch script runs.'
      : 'A "Failed to fetch" reason points at the proxy: unreachable, rate limited, or missing this origin from its CORS allowlist.';
    wrapper.appendChild(hint);
  }

  resultsDiv.appendChild(wrapper);
}

function renderMaradmins(arr) {
  resultsDiv.innerHTML = "";

  // Always show summary stats
  renderSummaryStats();
  summaryStatsDiv.classList.remove('hidden');

  if (arr.length === 0) {
    renderEmptyState();
    return;
  }

  // Always render compact view
  renderCompactView(arr);
}

// Render compact list view
function renderCompactView(arr) {
  const container = document.createElement("div");
  container.className = "compact-view";

  // Add cards
  arr.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "compact-card";
    card.dataset.index = index;

    const typeLabels = {
      'maradmin': 'MARADMIN',
      'mcpub':    'MCPEL',
      'alnav':    'ALNAV',
      'almar':    'ALMAR',
      'dodforms': 'DD FORM',
      'secnav':   'SECNAV',
      'jtr':      'DTMO',
      'dodfmr':   'DODFMR',
      'igmc':     'FA CHECKLIST',
      'navmc':    'NAVMC FORM',
      'cmr':      'COURT MARTIAL',
      'dodi':     'DODI'
    };
    const typeLabel = typeLabels[item.type] || item.type.toUpperCase();
    const typeBadge = `<span class="type-badge type-${item.type}">${typeLabel}</span>`;

    // Get configuration for this message type
    const config = APPLICATION_CONFIG.MESSAGE_TEMPLATES[item.type] || {
      subjectSource: 'subject',
      showDetails: true,
      prependIdToTitle: false,
      hideIdColumn: false
    };

    // Determine which field to display as subject
    let displaySubject = config.subjectSource === 'summary' ? (item.summary || item.subject) : item.subject;
    // The marines.mil MCPEL feed titles items by number only and carries the
    // publication title in the description, so the card printed "MCO 1610.7B: "
    // with nothing after the colon. Fall back to the description text.
    if (!displaySubject || !displaySubject.trim()) {
      displaySubject = (item.description || item.summary || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').replace(/\.\.\.$/, '').trim();
    }

    // Prepend ID to title if configured
    if (config.prependIdToTitle && item.id) {
      displaySubject = `${item.id}: ${displaySubject}`;
    }

    // Determine link URL
    const linkUrl = item.link;

    // Check if message is from today
    const isNew = isMessageNew(item.pubDateObj);
    const newBadge = isNew ? '<span class="new-badge">NEW</span>' : '';

    // Build action buttons placeholder
    let actionButtons = '<span class="no-actions">—</span>';

    // Build ID column HTML (conditionally shown)
    const idColumnHtml = config.hideIdColumn ? '' : `
        <div class="compact-detail-col">
          <span class="compact-detail-label">ID</span>
          <div class="compact-detail-value">
            <span class="compact-id">${item.id}</span>
            ${newBadge}
          </div>
        </div>`;

    card.innerHTML = `
      <!-- Subject Header Row -->
      <div class="compact-card-header">
        <a href="${linkUrl}" target="_blank" rel="noopener noreferrer" class="compact-subject">${displaySubject}</a>
        ${config.hideIdColumn ? newBadge : ''}
      </div>

      <!-- Details Grid -->
      <div class="compact-card-details">
        ${idColumnHtml}

        <div class="compact-detail-col">
          <span class="compact-detail-label">Date</span>
          <span class="compact-detail-value compact-date">${formatDate(item.pubDateObj)}</span>
        </div>

        <div class="compact-detail-col">
          <span class="compact-detail-label">Type</span>
          <div class="compact-detail-value">
            ${typeBadge}
          </div>
        </div>

        <div class="compact-detail-col compact-detail-col--action">
          <span class="compact-detail-label">Action</span>
          <div class="compact-detail-value">
            ${actionButtons}
          </div>
        </div>
      </div>
    `;
    sanitizeInPlace(card);

    // Add expandable details row
    const detailsRow = document.createElement("div");
    detailsRow.className = "compact-details-row";
    detailsRow.id = `compact-details-${index}`;
    detailsRow.style.display = "none";
    detailsRow.innerHTML = `
      <div class="compact-details-content">
        <div class="compact-actions">
          <a href="${item.link}" target="_blank" rel="noopener noreferrer" class="compact-link-btn">View Full Message →</a>
        </div>
      </div>
    `;
    sanitizeInPlace(detailsRow);

    // Explain (GenAI.mil): replaces the empty Action placeholder. Built with
    // DOM calls after sanitizing, so its listener survives.
    const actionHost = card.querySelector('.compact-detail-col--action .compact-detail-value');
    if (actionHost && window.NexusGenAI) {
      actionHost.textContent = '';
      actionHost.appendChild(createExplainButton(item, detailsRow));
    }

    container.appendChild(card);
    container.appendChild(detailsRow);
  });

  resultsDiv.appendChild(container);
}

// Toggle details in compact view
function toggleCompactDetails(index, message) {
  const detailsRow = document.getElementById(`compact-details-${index}`);
  const btn = event.target;

  const isExpanded = btn.classList.contains('details-expanded');
  const summarySection = detailsRow.querySelector('.compact-summary');
  const descSection = detailsRow.querySelector('.compact-description');
  const categorySection = detailsRow.querySelector('.compact-category');
  const actionsSection = detailsRow.querySelector('.compact-actions');

  if (isExpanded) {
    if (summarySection) {summarySection.style.display = 'none';}
    if (descSection) {descSection.style.display = 'none';}
    if (categorySection) {categorySection.style.display = 'none';}
    if (actionsSection) {actionsSection.style.display = 'none';}
    detailsRow.style.display = 'none';
    setIconContent(btn, 'fa-list', 'Details');
    btn.classList.remove('details-expanded');
  } else {
    detailsRow.style.display = 'block';
    if (summarySection) {summarySection.style.display = 'block';}
    if (descSection) {descSection.style.display = 'block';}
    if (categorySection) {categorySection.style.display = 'block';}
    if (actionsSection) {actionsSection.style.display = 'block';}
    setIconContent(btn, 'fa-list', 'Hide Details');
    btn.classList.add('details-expanded');
  }
}

// Escape HTML to prevent code injection and display issues
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Toggle message details
async function toggleDetails(index, message) {
  const detailsDiv = document.getElementById(`details-${index}`);
  const btn = event.target;

  // If already visible, hide it
  if (detailsDiv.style.display === 'block') {
    detailsDiv.style.display = 'none';
    setIconContent(btn, 'fa-file-lines', 'Show Details');
    return;
  }

  // Show the details div
  detailsDiv.style.display = 'block';

  // If not fetched yet, fetch now
  if (!message.detailsFetched) {
    detailsDiv.textContent = '';
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'loading-details';
    loadingDiv.textContent = 'Fetching message details...';
    detailsDiv.appendChild(loadingDiv);
    btn.disabled = true;

    try {
      await fetchMessageDetails(message);

      // Update button text
      setIconContent(btn, 'fa-list', 'Hide Details');
      btn.disabled = false;

      // Display details based on message type
      if (message.type === 'maradmin') {
        // Display MARADMIN details
        detailsDiv.innerHTML = `
          <div class="maradmin-details-content">
            <h4>Message Details</h4>
            ${message.maradminNumber ? `<p class="maradmin-number-found"><span class="icon-wrapper" data-icon="file-lines"></span> MARADMIN Number: <strong>${message.maradminNumber}</strong></p>` : '<p class="no-details-found">No additional details extracted.</p>'}
          </div>
        `;
        sanitizeInPlace(detailsDiv);
      } else if (message.type === 'mcpub') {
        // Display PDF download and info for MCPEL items
        detailsDiv.innerHTML = `
          <div class="mcpub-details">
            <h4>Publication Details</h4>
            ${message.pdfUrl ? `
        sanitizeInPlace(detailsDiv);
              <div class="pdf-download">
                <a href="${message.pdfUrl}" target="_blank" rel="noopener noreferrer" class="download-pdf-btn">
                  <span class="icon-wrapper" data-icon="download"></span> Download PDF
                </a>
                <p class="pdf-link-url">${message.id || 'PDF Document'}</p>
              </div>
            ` : ''}
            ${message.mcpubInfo && message.mcpubInfo.subject ? `
              <div class="mcpub-info">
                <strong>Subject:</strong> ${message.mcpubInfo.subject}
              </div>
            ` : ''}
            ${message.mcpubInfo && message.mcpubInfo.effectiveDate ? `
              <div class="mcpub-info">
                <strong>Effective Date:</strong> ${message.mcpubInfo.effectiveDate}
              </div>
            ` : ''}
            ${!message.pdfUrl ? '<p class="no-pdf-found">No PDF download link found on this page.</p>' : ''}
          </div>
        `;
      } else {
        detailsDiv.innerHTML = '<div class="error-details">Could not extract details from this message.</div>';
        sanitizeInPlace(detailsDiv);
      }

      // Update the ID in the header if we found the MARADMIN number
      if (message.maradminNumber && message.id.startsWith('Article')) {
        const headerIdSpan = detailsDiv.closest('.maradmin').querySelector('.maradmin-id');
        if (headerIdSpan) {
          headerIdSpan.textContent = `MARADMIN ${message.maradminNumber}`;
        }
      }

    } catch (error) {
      detailsDiv.textContent = '';
      const errorDiv = document.createElement('div');
      errorDiv.className = 'error-details';
      errorDiv.textContent = 'Failed to fetch message details. Please try again.';
      detailsDiv.appendChild(errorDiv);
      btn.disabled = false;
      setIconContent(btn, 'fa-rotate-right', 'Retry');
    }
  } else {
    // Already fetched, just display
    setIconContent(btn, 'fa-list', 'Hide Details');

    if (message.type === 'maradmin') {
      detailsDiv.innerHTML = `
        <div class="maradmin-details-content">
          <h4>Message Details</h4>
          ${message.maradminNumber ? `<p class="maradmin-number-found"><span class="icon-wrapper" data-icon="file-lines"></span> MARADMIN Number: <strong>${message.maradminNumber}</strong></p>` : '<p class="no-details-found">No additional details extracted.</p>'}
        </div>
      `;
      sanitizeInPlace(detailsDiv);
    } else if (message.type === 'mcpub') {
      detailsDiv.innerHTML = `
        <div class="mcpub-details">
          <h4>Publication Details</h4>
          ${message.pdfUrl ? `
      sanitizeInPlace(detailsDiv);
            <div class="pdf-download">
              <a href="${message.pdfUrl}" target="_blank" rel="noopener noreferrer" class="download-pdf-btn">
                <span class="icon-wrapper" data-icon="download"></span> Download PDF
              </a>
              <p class="pdf-link-url">${message.id || 'PDF Document'}</p>
            </div>
          ` : ''}
          ${message.mcpubInfo && message.mcpubInfo.subject ? `
            <div class="mcpub-info">
              <strong>Subject:</strong> ${message.mcpubInfo.subject}
            </div>
          ` : ''}
          ${message.mcpubInfo && message.mcpubInfo.effectiveDate ? `
            <div class="mcpub-info">
              <strong>Effective Date:</strong> ${message.mcpubInfo.effectiveDate}
            </div>
          ` : ''}
          ${!message.pdfUrl ? '<p class="no-pdf-found">No PDF download link found on this page.</p>' : ''}
        </div>
      `;
    }
  }
}

// ============================================================================
// GenAI.mil: Explain on a card, Ask over the results shown
// lib/genai.js holds the logic (key, loopback check, chat adapter, PII screen,
// prompts). This block is the DOM. Model output is only ever set with
// textContent, never innerHTML. Off the local helper both features open the
// setup panel instead, because api.genai.mil refuses browser calls.
// ============================================================================
const genaiState = {
  model: window.NexusGenAI ? window.NexusGenAI.DEFAULT_MODEL : '',
  models: [],
  busy: false,
  confirmedQuestion: null, // health-term question the user has been warned about
  showError: null,
  explained: new WeakMap(), // item -> last explanation text
  threads: new WeakMap() // item -> follow-up turns, explanation first
};

function genaiEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

function genaiButton(label, className, onClick) {
  const btn = genaiEl('button', `genai-btn ${className || ''}`.trim(), label);
  btn.type = 'button';
  if (onClick) {
    btn.addEventListener('click', onClick);
  }
  return btn;
}

function genaiOnHelper() {
  return !!(window.NexusGenAI && window.NexusGenAI.loopbackApiBase() !== null);
}

// One request at a time: a completion bills STARK credits.
function setGenAiBusy(busy) {
  genaiState.busy = busy;
  document.querySelectorAll('.genai-explain-btn, .genai-followup-btn').forEach(btn => {
    btn.disabled = busy;
  });
}

// The GunnyBot overlay. lib/a11y.js supplies the focus trap, Escape and
// focus restore; without it the overlay still opens and closes.
let genaiTrap = null;

function openGenAiPanel(focusSelector, opener) {
  const panel = document.getElementById('genaiAsk');
  if (!panel) {
    return;
  }
  renderGenAiPanel();
  panel.classList.remove('hidden');
  if (window.NexusA11y && typeof window.NexusA11y.trapModal === 'function') {
    genaiTrap = window.NexusA11y.trapModal(panel, opener || document.activeElement);
  }
  const target = focusSelector ? panel.querySelector(focusSelector) : null;
  if (target) {
    // After the trap's own deferred focus on the first control.
    setTimeout(() => target.focus(), 10);
  } else if (!genaiTrap) {
    const close = document.getElementById('closeGenAiModal');
    if (close) {
      close.focus();
    }
  }
}

function closeGenAiPanel() {
  const panel = document.getElementById('genaiAsk');
  if (genaiTrap) {
    genaiTrap.close();
    genaiTrap = null;
    return;
  }
  if (panel) {
    panel.classList.add('hidden');
  }
}

function genaiSafeHref(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
}

function buildGenAiSetup() {
  const G = window.NexusGenAI;
  const wrap = genaiEl('section', 'genai-setup');
  wrap.setAttribute('aria-label', 'About GunnyBot and the local helper');
  if (!G.HELPER_DOWNLOAD_ENABLED) {
    const h = genaiEl('h2', '', 'GunnyBot helper not yet available');
    h.style.fontSize = '1.1rem';
    wrap.appendChild(h);
    wrap.appendChild(genaiEl('p', '',
      'GunnyBot explains directives using GenAI.mil through a small helper that runs on your own computer. ' +
      'The helper is not available for download until this app is approved for official use.'));
    wrap.appendChild(genaiEl('p', 'genai-muted',
      'How it would work: the helper runs only on your computer, listens only on 127.0.0.1, talks only to GenAI.mil, ' +
      'and keeps your key in memory only.'));
    return wrap;
  }
  const heading = genaiEl('h2', '', 'Set up GunnyBot on this computer');
  heading.style.fontSize = '1.1rem';
  wrap.appendChild(heading);
  wrap.appendChild(genaiEl('p', 'genai-muted',
    'GenAI.mil only answers through a small helper running on your own computer. You set it up once. ' +
    'It needs Python 3.9 or later, and Anaconda counts.'));

  const steps = genaiEl('ol');

  // Step 1: the script
  const s1 = genaiEl('li');
  s1.appendChild(genaiEl('p', '', 'Download the helper and save it in your Downloads folder.'));
  const row1 = genaiEl('div', 'genai-row');
  const dl = genaiEl('a', 'genai-btn', `Download ${G.HOST_SCRIPT_NAME}`);
  dl.href = G.hostDownloadHref(G.HOST_SCRIPT_NAME);
  dl.setAttribute('download', G.HOST_SCRIPT_NAME);
  const nt = genaiEl('a', 'genai-btn', `Open ${G.HOST_SCRIPT_NAME} in a new tab`);
  nt.href = G.HOST_SCRIPT_PUBLIC_URL;
  nt.target = '_blank';
  nt.rel = 'noopener noreferrer';
  row1.append(dl, nt);
  s1.appendChild(row1);
  s1.appendChild(genaiEl('p', 'genai-muted',
    'If the browser says the file is not commonly downloaded, choose Keep. If the download does not start, ' +
    `use Open in a new tab, press Ctrl+S, and save it as ${G.HOST_SCRIPT_NAME} in Downloads.`));
  steps.appendChild(s1);

  // Step 2: the starter
  const s2 = genaiEl('li');
  s2.appendChild(genaiEl('p', '',
    'Download the starter, save it in the same folder, and double-click it. It finds Python, Anaconda included, and starts the helper.'));
  const bat = genaiEl('a', 'genai-btn', `Download ${G.HOST_LAUNCHER_NAME}`);
  bat.href = G.hostDownloadHref(G.HOST_LAUNCHER_NAME);
  bat.setAttribute('download', G.HOST_LAUNCHER_NAME);
  s2.appendChild(bat);
  s2.appendChild(genaiEl('p', 'genai-muted', 'If Windows says it protected your PC, choose More info, then Run anyway.'));
  const adv = genaiEl('details');
  adv.appendChild(genaiEl('summary', '', 'Advanced: start it from PowerShell instead'));
  adv.appendChild(genaiEl('p', 'genai-muted', 'Open PowerShell from the Start menu, paste this command, and press Enter.'));
  const pre = genaiEl('pre', 'genai-launch-command', G.HOST_LAUNCH_COMMAND);
  pre.setAttribute('aria-label', 'PowerShell command');
  const copy = genaiButton('Copy command', '', async () => {
    try {
      await navigator.clipboard.writeText(G.HOST_LAUNCH_COMMAND);
      copy.textContent = 'Copied';
    } catch {
      // Clipboard refused. The command sits in a selectable box above.
    }
  });
  adv.append(pre, copy);
  adv.appendChild(genaiEl('p', 'genai-muted', 'Saved the file somewhere else? Change the path at the end of the command.'));
  s2.appendChild(adv);
  steps.appendChild(s2);

  // Steps 3 and 4
  const s3 = genaiEl('li');
  s3.append('A new tab opens at ', genaiEl('code', '', G.HOST_DEFAULT_ORIGIN), '. Use Semper Nexus in that tab, and use GunnyBot Explain or Ask GunnyBot there.');
  steps.appendChild(s3);
  steps.appendChild(genaiEl('li', '', 'Keep the helper window open while you use it. Closing the window stops the helper.'));
  wrap.appendChild(steps);

  wrap.appendChild(genaiEl('p', 'genai-muted',
    `The browser keeps saved filters and cached data separately for each address. What you saved in this tab does not appear in the ${G.HOST_DEFAULT_ORIGIN} tab. ` +
    'If GenAI.mil says your key is locked, open the unlock link it gives and sign in with your CAC.'));
  return wrap;
}

function buildGenAiForm() {
  const G = window.NexusGenAI;
  const frag = document.createDocumentFragment();

  frag.appendChild(genaiEl('p', 'genai-notice',
    'GenAI.mil is authorized for CUI and PII, including names, SSNs and DoD ID numbers. Do not enter PHI (protected health information).'));

  // Key (memory only) and model
  const keyBox = genaiEl('div', 'genai-row');
  keyBox.id = 'genaiKeyBox';
  const modelBox = genaiEl('div', 'genai-row');
  const errorBox = genaiEl('p', 'genai-error hidden');
  errorBox.id = 'genaiError';
  errorBox.setAttribute('role', 'alert');

  const showError = (msg) => {
    errorBox.textContent = msg || '';
    errorBox.classList.toggle('hidden', !msg);
  };
  genaiState.showError = showError;

  const renderKey = () => {
    keyBox.textContent = '';
    modelBox.textContent = '';
    if (G.hasKey()) {
      keyBox.appendChild(genaiEl('span', 'genai-muted', 'Key held in this tab only. Enter it again after a reload.'));
      keyBox.appendChild(genaiButton('Forget key', '', () => {
        G.clearKey();
        genaiState.models = [];
        genaiState.confirmedQuestion = null;
        showError('');
        renderKey();
      }));
      const label = genaiEl('label', '', 'Model ');
      let field;
      if (genaiState.models.length > 0) {
        field = genaiEl('select');
        genaiState.models.forEach(m => {
          const opt = genaiEl('option', '', m);
          opt.value = m;
          field.appendChild(opt);
        });
        field.value = genaiState.model;
      } else {
        field = genaiEl('input');
        field.type = 'text';
        field.value = genaiState.model;
      }
      field.id = 'genaiModel';
      field.addEventListener('change', () => {
        genaiState.model = field.value.trim() || G.DEFAULT_MODEL;
      });
      label.appendChild(field);
      modelBox.appendChild(label);
    } else {
      const input = genaiEl('input');
      input.type = 'password';
      input.id = 'genaiKeyInput';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'Paste your STARK key';
      input.setAttribute('aria-label', 'GenAI.mil STARK key');
      const use = genaiButton('Use key', '', async () => {
        const k = input.value.trim();
        if (!k) {
          return;
        }
        G.setKey(k);
        input.value = '';
        showError('');
        const res = await G.listModels(k);
        if (res.ok) {
          genaiState.models = res.models;
          if (res.models.length > 0 && res.models.indexOf(genaiState.model) === -1) {
            genaiState.model = res.models[0];
          }
        } else {
          showError(res.error);
        }
        renderKey();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          use.click();
        }
      });
      keyBox.append(input, use);
      keyBox.appendChild(genaiEl('span', 'genai-muted',
        'The key stays in memory. It is never saved to the browser, so enter it again after a reload.'));
    }
  };
  renderKey();
  frag.append(keyBox, modelBox);

  const how = genaiEl('p', 'genai-muted',
    'Press GunnyBot Explain on any card. Then ask follow-up questions in the box under its explanation.');
  frag.append(how, errorBox);
  return frag;
}

function renderGenAiPanel() {
  const body = document.getElementById('genaiAskBody');
  if (!body || !window.NexusGenAI) {
    return;
  }
  const wantSetup = !genaiOnHelper();
  const hasSetup = !!body.querySelector('.genai-setup');
  const hasForm = !!body.querySelector('#genaiKeyBox');
  if (wantSetup && !hasSetup) {
    body.textContent = '';
    body.appendChild(buildGenAiSetup());
  } else if (!wantSetup && !hasForm) {
    body.textContent = '';
    body.appendChild(buildGenAiForm());
  }
}

// Explain: send this card's own text. The result shows in the card's details row.
function createExplainButton(item, detailsRow) {
  const btn = genaiButton('GunnyBot Explain', 'genai-explain-btn');
  btn.setAttribute('aria-label', `GunnyBot Explain ${item.id || 'this item'}`);
  btn.disabled = genaiState.busy;
  btn.addEventListener('click', () => explainItem(item, detailsRow, btn));
  return btn;
}

// Follow-up questions on one explained card. The conversation stays with the
// card: GunnyBot sees the card text, its explanation and the earlier turns.
function buildFollowup(item) {
  const G = window.NexusGenAI;
  const wrap = genaiEl('div', 'genai-followup');
  const thread = genaiEl('div', 'genai-thread');
  thread.setAttribute('aria-live', 'polite');
  const label = genaiEl('label', '', 'Ask a follow-up about this item');
  const q = genaiEl('textarea');
  q.rows = 2;
  q.maxLength = 1000;
  q.placeholder = 'Example: Who has to act on this, and by when?';
  const fieldId = `genaiFollowup${Math.random().toString(36).slice(2, 9)}`;
  q.id = fieldId;
  label.htmlFor = fieldId;
  const err = genaiEl('p', 'genai-error hidden');
  err.setAttribute('role', 'alert');
  const showErr = (msg) => {
    err.textContent = msg || '';
    err.classList.toggle('hidden', !msg);
  };
  let confirmed = null;
  const ask = genaiButton('Ask GunnyBot', 'genai-btn--primary genai-followup-btn', async () => {
    if (genaiState.busy) {
      return;
    }
    const question = q.value.trim();
    if (!question) {
      return;
    }
    if (!G.hasKey()) {
      showErr('Enter your GenAI.mil key in the GunnyBot window first.');
      openGenAiPanel('#genaiKeyInput', ask);
      return;
    }
    const scan = G.scanForSensitiveData(question);
    if (scan.blocked) {
      confirmed = null;
      showErr(scan.message);
      return;
    }
    // An SSN or EDIPI pattern asks once. A second press on the same text sends it.
    if (scan.warn && confirmed !== question) {
      confirmed = question;
      showErr(scan.message);
      return;
    }
    confirmed = null;
    showErr('');
    const turns = genaiState.threads.get(item) || [];
    setGenAiBusy(true);
    ask.textContent = 'Asking GunnyBot...';
    try {
      const res = await G.chat({
        apiKey: G.getKey(),
        model: genaiState.model,
        messages: G.buildFollowupMessages(item, turns, question)
      });
      if (!res.ok) {
        showErr(res.error);
        return;
      }
      turns.push({ role: 'user', content: question }, { role: 'assistant', content: res.text });
      genaiState.threads.set(item, turns);
      thread.appendChild(genaiEl('p', 'genai-followup-q', `You asked: ${question}`));
      thread.appendChild(genaiEl('p', 'genai-answer-text', res.text));
      if (res.requestId) {
        thread.appendChild(genaiEl('p', 'genai-muted', `Request ID ${res.requestId}.`));
      }
      q.value = '';
    } finally {
      setGenAiBusy(false);
      ask.textContent = 'Ask GunnyBot';
      q.focus();
    }
  });
  ask.disabled = genaiState.busy;
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      ask.click();
    }
  });
  wrap.append(thread, label, q, ask, err);
  return wrap;
}

async function explainItem(item, detailsRow, btn) {
  const G = window.NexusGenAI;
  if (!G) {
    return;
  }
  if (!genaiOnHelper()) {
    openGenAiPanel();
    return;
  }
  let box = detailsRow.querySelector('.genai-explain');
  // A finished explanation toggles open and closed; it is not asked for twice.
  if (box && genaiState.explained.has(item)) {
    detailsRow.style.display = detailsRow.style.display === 'block' ? 'none' : 'block';
    return;
  }
  if (!G.hasKey()) {
    openGenAiPanel('#genaiKeyInput');
    if (genaiState.showError) {
      genaiState.showError('Enter your GenAI.mil key, then press GunnyBot Explain again.');
    }
    return;
  }
  if (genaiState.busy) {
    return;
  }
  if (!box) {
    box = genaiEl('div', 'genai-explain');
    box.setAttribute('aria-live', 'polite');
    detailsRow.querySelector('.compact-details-content').appendChild(box);
  }
  box.textContent = 'Explaining...';
  detailsRow.style.display = 'block';
  setGenAiBusy(true);
  try {
    const res = await G.chat({
      apiKey: G.getKey(),
      model: genaiState.model,
      messages: G.buildExplainMessages(item)
    });
    box.textContent = '';
    if (res.ok) {
      genaiState.explained.set(item, res.text);
      genaiState.threads.set(item, [{ role: 'assistant', content: res.text }]);
      box.appendChild(genaiEl('p', 'genai-answer-text', res.text));
      box.appendChild(genaiEl('p', 'genai-muted',
        'Explained from this card\'s text only. Check the source document before acting.' +
        (res.requestId ? ` Request ID ${res.requestId}.` : '')));
      box.appendChild(buildFollowup(item));
    } else {
      box.appendChild(genaiEl('p', 'genai-error', res.error));
    }
  } finally {
    setGenAiBusy(false);
    btn.focus();
  }
}

function initGenAi() {
  const panel = document.getElementById('genaiAsk');
  if (!panel || !window.NexusGenAI) {
    return;
  }
  const closeBtn = document.getElementById('closeGenAiModal');
  if (closeBtn) {
    closeBtn.addEventListener('click', closeGenAiPanel);
  }
  // Close on a click on the backdrop, outside the overlay content.
  panel.addEventListener('click', (e) => {
    if (e.target === panel) {
      closeGenAiPanel();
    }
  });
  // Escape when the focus trap is unavailable (the trap handles it itself).
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !genaiTrap) {
      closeGenAiPanel();
    }
  });
  // Header button: open the overlay. Off the helper it shows the setup steps.
  // On the helper it lands on the key field, or on the question box once a
  // key is held.
  const headerBtn = document.getElementById('gunnyBotBtn');
  if (headerBtn) {
    headerBtn.addEventListener('click', () => {
      const G = window.NexusGenAI;
      const focus = genaiOnHelper() && !G.hasKey() ? '#genaiKeyInput' : null;
      openGenAiPanel(focus, headerBtn);
    });
  }
}

// Self-repair for a stale offline cache. If the page loaded but its built
// stylesheet did not (an old service worker can serve a page whose hashed
// CSS no longer exists), unregister the service worker, clear its caches and
// reload once. A session flag stops a reload loop.
function repairMissingStyles() {
  const builtSheets = Array.prototype.filter.call(document.styleSheets, (s) => s.href && /\/assets\/[^/]+\.css(\?|$)/.test(s.href));
  const loaded = builtSheets.some((s) => {
    try {
      return s.cssRules && s.cssRules.length > 0;
    } catch (_) {
      return false;
    }
  });
  const expected = document.querySelector('link[rel="stylesheet"][href*="/assets/"]');
  if (!expected || loaded) {
    return;
  }
  let tried;
  try {
    tried = sessionStorage.getItem('nexus-style-repair') === '1';
    sessionStorage.setItem('nexus-style-repair', '1');
  } catch (_) {
    tried = true; // No session storage: do not risk a reload loop.
  }
  if (tried) {
    return;
  }
  const work = [];
  if ('serviceWorker' in navigator) {
    work.push(navigator.serviceWorker.getRegistrations().then((regs) => Promise.all(regs.map((r) => r.unregister()))));
  }
  if (window.caches && caches.keys) {
    work.push(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
  Promise.all(work).catch(() => {}).then(() => window.location.reload());
}
window.addEventListener('load', repairMissingStyles);

function formatDate(date) {
  const options = { year: 'numeric', month: 'short', day: 'numeric' };
  return date.toLocaleDateString('en-US', options);
}

// Check if message is from today
function isMessageNew(pubDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const messageDate = new Date(pubDate);
  messageDate.setHours(0, 0, 0, 0);
  return messageDate.getTime() === today.getTime();
}

/**
 * Show error message to user with detailed information
 * @param {string} msg - Main error message
 * @param {string} details - Additional details (optional)
 * @param {string} type - Error type: 'error', 'warning', 'info'
 */
function showError(msg, details = null, type = 'error') {
  let fullMessage = msg;
  if (details) {
    fullMessage += `<br><small>${details}</small>`;
  }

  errorDiv.innerHTML = fullMessage;
  sanitizeInPlace(errorDiv);
  errorDiv.classList.remove("hidden");
  errorDiv.className = `error-message ${type}`;

  // Auto-hide based on severity (and if we have cached data)
  const hasData = allMaradmins.length > 0 || allMcpubs.length > 0;
  if (hasData) {
    const hideDelay = type === 'info' ? 5000 : type === 'warning' ? 10000 : 15000;
    setTimeout(() => {
      errorDiv.classList.add("hidden");
    }, hideDelay);
  }
}

/**
 * Retry a fetch operation with exponential backoff
 * @param {Function} fetchFn - Function that returns a Promise
 * @param {number} maxRetries - Maximum number of retry attempts
 * @param {string} operationName - Name of operation for logging
 * @returns {Promise} Result of the fetch operation
 */
async function retryWithBackoff(fetchFn, maxRetries = 3, operationName = 'operation') {
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fetchFn();
    } catch (error) {
      lastError = error;

      if (attempt < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, attempt), 10000); // Max 10s delay
        console.log(`${operationName} failed (attempt ${attempt + 1}/${maxRetries + 1}). Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw new Error(`${operationName} failed after ${maxRetries + 1} attempts: ${lastError.message}`);
}

/**
 * Debounce function to limit rate of function calls
 * @param {Function} func - Function to debounce
 * @param {number} wait - Wait time in milliseconds
 * @returns {Function} Debounced function
 */
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Write one cache key in isolation. A single oversized payload throws
// QuotaExceededError, and a shared try block would abandon every remaining
// key. Isolating each write keeps one failure from wiping the whole cache.
function writeCacheKey(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn(`[Cache] Failed to write ${key}: ${e.name || 'Error'}`);
    return false;
  }
}

function cacheData() {
  const now = new Date().toISOString();
  // NAVMC caches the raw DLA records, not the mapped output. Mapped records
  // carry searchText and searchTokens, which roughly triple the payload and
  // push the whole cache toward the localStorage quota.
  const entries = [
    ["maradmin_cache", allMaradmins],
    ["mcpub_cache", allMcpubs],
    ["alnav_cache", allAlnavs],
    ["almar_cache", allAlmars],
    ["secnav_cache", allSecnavs],
    ["jtr_cache", allJtrs],
    ["dodfmr_cache", allDodFmr],
    ["navmc_raw_cache", allNavmcRaw]
  ];

  let written = 0;
  entries.forEach(([key, value]) => {
    if (writeCacheKey(key, value)) {
      written += 1;
    }
  });

  try {
    localStorage.setItem("cache_timestamp", now);
  } catch (e) {
    console.error("Failed to write cache timestamp:", e);
  }

  console.log(`[Cache] ${written}/${entries.length} keys cached at`, now);
}

function loadCachedData() {
  try {
    // Cache TTL Configuration - frequently updated feeds
    const CACHE_TTL = 60 * 60 * 1000; // 1 hour

    const ts = localStorage.getItem("cache_timestamp");
    let mainCacheExpired = false;

    if (ts) {
      const cacheAge = Date.now() - new Date(ts).getTime();
      if (cacheAge > CACHE_TTL) {
        console.log(`[Cache] Main cache expired (age: ${Math.round(cacheAge / 1000 / 60)} minutes), clearing frequently-updated feeds...`);
        const feedCacheKeys = [
          "maradmin_cache", "mcpub_cache", "alnav_cache", "almar_cache",
          "dodforms_cache", "secnav_cache", "jtr_cache", "dodfmr_cache",
          "navmc_raw_cache", "dodi_cache", "cache_timestamp" // dodforms/dodi: legacy keys, cleared once
        ];
        feedCacheKeys.forEach(key => localStorage.removeItem(key));
        mainCacheExpired = true;
      } else {
        console.log(`[Cache] Using cached data (age: ${Math.round(cacheAge / 1000 / 60)} minutes)`);
      }
    }

    // Purge any legacy summary cache entries from prior AI Summary feature
    localStorage.removeItem("summary_cache");
    localStorage.removeItem("summary_cache_timestamp");

    if (mainCacheExpired) {
      lastUpdateSpan.textContent = "Cache expired - fetching fresh data...";
      return; // Skip loading expired cache
    }

    const maradminCache = localStorage.getItem("maradmin_cache");
    const mcpubCache = localStorage.getItem("mcpub_cache");
    const alnavCache = localStorage.getItem("alnav_cache");
    const almarCache = localStorage.getItem("almar_cache");

    if (maradminCache) {
      allMaradmins = JSON.parse(maradminCache);
      allMaradmins = allMaradmins.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    if (mcpubCache) {
      allMcpubs = JSON.parse(mcpubCache);
      allMcpubs = allMcpubs.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    if (alnavCache) {
      allAlnavs = JSON.parse(alnavCache);
      allAlnavs = allAlnavs.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    if (almarCache) {
      allAlmars = JSON.parse(almarCache);
      allAlmars = allAlmars.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    const secnavCache = localStorage.getItem("secnav_cache");
    if (secnavCache) {
      allSecnavs = JSON.parse(secnavCache);
      allSecnavs = allSecnavs.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    const jtrCache = localStorage.getItem("jtr_cache");
    if (jtrCache) {
      allJtrs = JSON.parse(jtrCache);
      allJtrs = allJtrs.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    const dodfmrCache = localStorage.getItem("dodfmr_cache");
    if (dodfmrCache) {
      allDodFmr = JSON.parse(dodfmrCache);
      allDodFmr = allDodFmr.map(m => ({
        ...m,
        pubDateObj: new Date(m.pubDate)
      }));
    }

    // NAVMC hydrates from raw DLA records through the same mapper the live
    // fetch uses, so cached and fresh records are structurally identical.
    const navmcRawCache = localStorage.getItem("navmc_raw_cache");
    if (navmcRawCache) {
      const rawRecords = JSON.parse(navmcRawCache);
      if (Array.isArray(rawRecords) && rawRecords.length > 0) {
        allNavmcRaw = rawRecords;
        allNavmcForms = rawRecords.map(mapNavmcRecord);
        allNavmcForms.sort((a, b) => b.pubDateObj - a.pubDateObj);
        console.log(`[Cache] Hydrated ${allNavmcForms.length} NAVMC Forms`);
      }
    }

    if (ts) {
      lastUpdateSpan.textContent = new Date(ts).toLocaleString();
    }

    filterMessages();
  } catch(e) {
    ErrorAnalytics.track('loadCachedData', e, { source: 'localStorage' });
  }
}

function initTheme() {
  // Semper Style Guide: default theme is dark navy. Light parchment is the secondary toggle.
  const savedTheme = localStorage.getItem("theme");

  // No saved preference: default to dark per design system, regardless of OS preference
  if (!savedTheme) {
    document.body.classList.add("dark-theme");
    setIconContent(themeToggle, 'fa-sun', 'Light Mode');
    localStorage.setItem("theme", "dark");
    return;
  }

  // Honor user override
  if (savedTheme === "dark") {
    document.body.classList.add("dark-theme");
    setIconContent(themeToggle, 'fa-sun', 'Light Mode');
  } else {
    document.body.classList.remove("dark-theme");
    setIconContent(themeToggle, 'fa-moon', 'Dark Mode');
  }
}

function toggleTheme() {
  document.body.classList.toggle("dark-theme");
  const isDark = document.body.classList.contains("dark-theme");
  localStorage.setItem("theme", isDark ? "dark" : "light");
  setIconContent(themeToggle, isDark ? 'fa-sun' : 'fa-moon', isDark ? 'Light Mode' : 'Dark Mode');
}

function updateLastUpdate() {
  lastUpdateSpan.textContent = new Date().toLocaleString();
}

// Initialize shrink-on-scroll behavior: header stays visible and compacts when scrolled
function initStickyHeader() {
  const header = document.querySelector('header');
  if (!header) {return;}

  // Create a spacer to preserve layout when header is fixed
  let headerSpacer = document.getElementById('headerSpacer');
  if (!headerSpacer) {
    headerSpacer = document.createElement('div');
    headerSpacer.id = 'headerSpacer';
    header.parentNode.insertBefore(headerSpacer, header.nextSibling);
  }

  const setSpacerHeight = () => {
    const rect = header.getBoundingClientRect();
    headerSpacer.style.height = `${rect.height}px`;
  };

  const applyShrink = () => {
    const isScrolled = window.scrollY > 0;
    header.classList.toggle('scrolled', isScrolled);
    // After style changes, keep spacer height in sync
    // Measure immediately, next frame, and after transitions complete
    setSpacerHeight();
    window.requestAnimationFrame(setSpacerHeight);
    setTimeout(setSpacerHeight, 250);
  };

  // Initial state
  setSpacerHeight();
  applyShrink();

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (!ticking) {
      window.requestAnimationFrame(() => {
        applyShrink();
        ticking = false;
      });
      ticking = true;
    }
  }, { passive: true });

  // Keep spacer responsive
  window.addEventListener('resize', () => {
    setSpacerHeight();
  });

  // Observe header size changes (e.g., due to child transitions)
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => setSpacerHeight());
    ro.observe(header);
  } else {
    // Fallback: listen for transitionend bubbling from child elements
    header.addEventListener('transitionend', setSpacerHeight, { passive: true });
  }
}

// Initialize keyboard shortcuts
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // Ignore if user is typing in an input field
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
      // Allow ESC to blur input fields
      if (e.key === 'Escape') {
        e.target.blur();
      }
      return;
    }

    // Keyboard shortcuts
    switch(e.key.toLowerCase()) {
      case 'r':
        // R = Refresh
        e.preventDefault();
        refreshBtn.click();
        break;

      case 't':
        // T = Toggle theme
        e.preventDefault();
        toggleTheme();
        break;

      case 'f':
      case '/':
        // F or / = Focus search
        e.preventDefault();
        searchInput.focus();
        break;

      case 'p':
        // P = Print (only with Ctrl/Cmd)
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          window.print();
        }
        break;

      case '1':
        // 1 = MARADMINs tab
        e.preventDefault();
        switchMessageType('maradmin');
        break;

      case '2':
        // 2 = MCPEL tab
        e.preventDefault();
        switchMessageType('mcpub');
        break;

      case '3':
        // 3 = ALNAVs tab
        e.preventDefault();
        switchMessageType('alnav');
        break;

      case '4':
        // 4 = ALMARs tab
        e.preventDefault();
        switchMessageType('almar');
        break;

      case '5':
        // 5 = DoD Forms tab
        e.preventDefault();
        switchMessageType('dodforms');
        break;

      case '6':
        // 6 = All Messages tab
        e.preventDefault();
        switchMessageType('all');
        break;

      case '?':
        // ? = Show keyboard shortcuts help
        if (e.shiftKey) {
          e.preventDefault();
          showKeyboardShortcuts();
        }
        break;
    }
  });
}

// Show keyboard shortcuts modal
function showKeyboardShortcuts() {
  // Create modal if it doesn't exist
  let modal = document.getElementById('helpModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'helpModal';
    modal.className = 'feedback-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'helpModalTitle');

    modal.innerHTML = `
      <div class="feedback-modal-content">
        <div class="feedback-modal-header">
          <h2 id="helpModalTitle"><span class="icon-wrapper" data-icon="keyboard"></span> Keyboard Shortcuts</h2>
          <button id="closeHelpModal" class="feedback-close-btn" aria-label="Close help modal"><span class="icon-wrapper" data-icon="xmark"></span></button>
        </div>
        <div class="help-shortcuts">
          <div class="help-shortcut">
            <kbd>r</kbd>
            <span>Refresh messages</span>
          </div>
          <div class="help-shortcut">
            <kbd>t</kbd>
            <span>Toggle dark/light theme</span>
          </div>
          <div class="help-shortcut">
            <kbd>f</kbd> or <kbd>/</kbd>
            <span>Focus search box</span>
          </div>
          <div class="help-shortcut">
            <kbd>Ctrl</kbd> + <kbd>P</kbd>
            <span>Print current view</span>
          </div>
          <div class="help-shortcut">
            <kbd>1</kbd>-<kbd>8</kbd>
            <span>Switch between tabs</span>
          </div>
          <div class="help-shortcut">
            <kbd>Esc</kbd>
            <span>Clear search focus</span>
          </div>
          <div class="help-shortcut">
            <kbd>?</kbd>
            <span>Show this help</span>
          </div>
        </div>
      </div>
    `;
    sanitizeInPlace(modal);

    document.body.appendChild(modal);

    // Close button handler
    document.getElementById('closeHelpModal').addEventListener('click', () => {
      modal.classList.add('hidden');
    });

    // Close on outside click
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    });

    // Close on Escape key
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        modal.classList.add('hidden');
      }
    });
  }

  // Show modal
  modal.classList.remove('hidden');
  document.getElementById('closeHelpModal').focus();
}

// Feedback widget removed for compliance - see PRIVACY_POLICY.md and TERMS_OF_SERVICE.md

// ============================================================================
// WEB VITALS TRACKING
// Performance monitoring using official Google web-vitals library
// Tracks: LCP, INP (replaces FID), CLS, FCP, TTFB
// ============================================================================

/**
 * Initialize Web Vitals tracking
 * Uses official web-vitals library for accurate, maintained metrics
 * Note: Library loaded via CDN in index.html
 */
function initWebVitals() {
  // Only track in production (not during development)
  const isProduction = window.location.hostname !== 'localhost' &&
                      window.location.hostname !== '127.0.0.1';

  if (!isProduction) {
    console.log('[Web Vitals] Skipping tracking in development mode');
    return;
  }

  // Wait for web-vitals library to load from CDN
  if (typeof webVitals === 'undefined') {
    console.warn('[Web Vitals] Library not loaded yet, will retry...');
    setTimeout(initWebVitals, 100);
    return;
  }

  console.log('[Web Vitals] Initializing with official library v' + (webVitals.version || '3.x'));

  /**
   * Report Web Vital metric with rating
   * @param {Object} metric - Web Vital metric object {name, value, rating}
   */
  function reportWebVital(metric) {
    const { name, value, rating } = metric;

    // Format value based on metric type
    const formattedValue = name === 'CLS'
      ? value.toFixed(3)
      : value.toFixed(2) + 'ms';

    // Get rating emoji
    const ratingEmoji = rating === 'good' ? '✅' :
                       rating === 'needs-improvement' ? '⚠️' : '❌';

    console.log(`[Web Vitals] ${name}: ${formattedValue}`);
    console.log(`[Web Vitals] ${name} Rating: ${rating} ${ratingEmoji}`);

    // Optional: Send to analytics
    // sendToAnalytics({ metric: name, value, rating });
  }

  // Track all Core Web Vitals with the official library
  // INP (Interaction to Next Paint) - replaced FID in March 2024
  webVitals.onINP(reportWebVital);

  // LCP (Largest Contentful Paint)
  webVitals.onLCP(reportWebVital);

  // CLS (Cumulative Layout Shift)
  webVitals.onCLS(reportWebVital);

  // FCP (First Contentful Paint)
  webVitals.onFCP(reportWebVital);

  // TTFB (Time to First Byte)
  webVitals.onTTFB(reportWebVital);
}

// Initialize Web Vitals tracking when DOM is ready
if (document.readyState === 'complete') {
  initWebVitals();
} else {
  window.addEventListener('load', initWebVitals);
}

// Initialize legal modal functionality
function initLegalModal() {
  const privacyBtn = document.getElementById('privacyPolicyBtn');
  const termsBtn = document.getElementById('termsOfServiceBtn');
  const modal = document.getElementById('legalModal');
  const closeBtn = document.getElementById('closeLegalModal');
  const modalBody = document.getElementById('legalModalBody');
  const modalTitle = document.getElementById('legalModalTitle');

  if (!privacyBtn || !termsBtn || !modal) {
    console.warn('[Legal Modal] Required elements not found');
    return;
  }

  /**
   * Convert markdown to HTML
   */
  function markdownToHtml(markdown) {
    let html = markdown;

    // Remove horizontal dividers (---)
    html = html.replace(/^---\n/gm, '');
    html = html.replace(/\n---$/gm, '');

    // Headers (must be before bold replacement)
    html = html.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.*?)$/gm, '<h1>$1</h1>');

    // Bold
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

    // Links
    html = html.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    // Tables - convert markdown tables to HTML tables
    html = html.replace(/\|(.+)\n\|[-\s|]+\n((?:\|.+\n?)*)/g, function(match, header, rows) {
      const headerCells = header.split('|').map(h => h.trim()).filter(h => h);
      const headerHtml = '<thead><tr>' + headerCells.map(h => '<th>' + h + '</th>').join('') + '</tr></thead>';

      const rowArray = rows.trim().split('\n').filter(r => r.trim());
      const bodyHtml = '<tbody>' + rowArray.map(row => {
        const cells = row.split('|').map(c => c.trim()).filter(c => c);
        return '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>';
      }).join('') + '</tbody>';

      return '<table>' + headerHtml + bodyHtml + '</table>';
    });

    // Unordered lists - wrap consecutive list items
    html = html.replace(/^\* (.*?)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*?<\/li>)/s, function(match) {
      // Only wrap if not already in a list
      if (!match.includes('<ul>') && !match.includes('<ol>')) {
        return '<ul>' + match + '</ul>';
      }
      return match;
    });
    html = html.replace(/<\/li>\n<\/ul>\n<ul>/g, '</li>');

    // Ordered lists
    html = html.replace(/^\d+\. (.*?)$/gm, '<li>$1</li>');

    // Paragraphs - split by double newlines and wrap
    const blocks = html.split(/\n\n+/);
    html = blocks.map(block => {
      block = block.trim();
      if (!block) return '';
      // Don't wrap headers, lists, tables, or already wrapped content
      if (block.match(/^<[hlpuiot]/)) {
        return block;
      }
      return '<p>' + block + '</p>';
    }).filter(b => b).join('\n\n');

    return html;
  }

  /**
   * Load and display a legal document
   */
  async function loadLegalDocument(filename, title) {
    try {
      const response = await fetch('./' + filename);
      if (!response.ok) throw new Error(`Failed to load ${filename}`);

      const markdown = await response.text();
      const htmlContent = markdownToHtml(markdown);

      modalTitle.textContent = title === 'Privacy Policy' ? 'Privacy Policy' : 'Terms of Service';
      modalBody.innerHTML = htmlContent;
      modal.classList.remove('hidden');
      modal.focus();

      console.log(`[Legal Modal] Loaded ${title}`);
    } catch (error) {
      console.error(`[Legal Modal] Error loading ${filename}:`, error);
      modalBody.innerHTML = `<p style="color: #cc0000;">Error loading document. Please try again.</p>`;
      modal.classList.remove('hidden');
    }
  }

  /**
   * Close the modal
   */
  function closeModal() {
    modal.classList.add('hidden');
  }

  // Event listeners
  privacyBtn.addEventListener('click', () => {
    loadLegalDocument('PRIVACY_POLICY.md', 'Privacy Policy');
  });

  termsBtn.addEventListener('click', () => {
    loadLegalDocument('TERMS_OF_SERVICE.md', 'Terms of Service');
  });

  closeBtn.addEventListener('click', closeModal);

  // Close on escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });

  // Close on background click (click outside modal content)
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  console.log('[Legal Modal] Initialized');
}

// Initialize legal modal when DOM is ready
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  initLegalModal();
} else {
  document.addEventListener('DOMContentLoaded', initLegalModal);
}

// ============================================================================
// HOW-TO VIDEOS
// Short walkthroughs from the Semper Admin catalog (lib/how-to-videos.js,
// regenerated with npm run fetch-videos). The header How-To button and the
// footer link open a modal listing all of them; #tabHowTo under the tab row
// names the one that covers the active tab. Everything is built with DOM
// calls and textContent, so no sanitizer pass is needed.
// ============================================================================

function getHowToVideos() {
  const list = window.HOW_TO_VIDEOS;
  return Array.isArray(list) ? list : [];
}

function howToVideosForTab(type) {
  return getHowToVideos().filter(video => Array.isArray(video.tabs) && video.tabs.includes(type));
}

function isExternalHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value);
}

function createHowToIcon() {
  const icon = document.createElement('span');
  icon.className = 'icon-wrapper';
  icon.setAttribute('data-icon', 'circle-play');
  return icon;
}

function formatHowToLength(video) {
  return Number.isFinite(video.approxMinutes) && video.approxMinutes > 0
    ? `about ${video.approxMinutes} min`
    : '';
}

// MarineNet sits behind a CAC on a .mil network; YouTube is reachable from
// anywhere but is often blocked on government networks. Both are offered
// whenever the catalog has both URLs.
function renderHowToLinks(video) {
  const wrap = document.createElement('span');
  wrap.className = 'howto-links';

  const targets = [
    {
      url: video.marinenetUrl,
      label: 'MarineNet',
      name: `Watch ${video.title} on MarineNet (opens in a new tab, CAC sign-in required)`,
      title: 'Opens on MarineNet in a new tab. CAC sign-in on a .mil network required.'
    },
    {
      url: video.youtubeUrl,
      label: 'YouTube',
      name: `Watch ${video.title} on YouTube (opens in a new tab)`,
      title: 'Opens on YouTube in a new tab.'
    }
  ];

  targets.forEach(target => {
    if (!isExternalHttpUrl(target.url)) { return; }
    const link = document.createElement('a');
    link.className = 'howto-link';
    link.href = target.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = target.title;
    link.setAttribute('aria-label', target.name);
    const arrow = document.createElement('span');
    arrow.className = 'external-icon';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    link.append(`${target.label} `, arrow);
    wrap.append(link);
  });

  return wrap;
}

// Chip under the tab row. Called on every tab switch and once at startup
// after the saved tab is restored. The external link tabs (PAA and the other
// CAC tabs) navigate away instead of switching, so their video is reached
// from the modal only.
function updateTabHowTo(type = currentMessageType) {
  const chip = document.getElementById('tabHowTo');
  if (!chip) { return; }

  const videos = howToVideosForTab(type);
  chip.replaceChildren();
  if (videos.length === 0) {
    chip.classList.add('hidden');
    return;
  }

  videos.forEach(video => {
    const row = document.createElement('div');
    row.className = 'tab-howto-row';

    const label = document.createElement('span');
    label.className = 'tab-howto-label';
    label.append(createHowToIcon(), ' How-to video:');

    const title = document.createElement('span');
    title.className = 'tab-howto-title';
    title.textContent = video.title;

    row.append(label, title);

    const length = formatHowToLength(video);
    if (length) {
      const meta = document.createElement('span');
      meta.className = 'tab-howto-meta';
      meta.textContent = length;
      row.append(meta);
    }

    row.append(renderHowToLinks(video));
    chip.append(row);
  });

  chip.classList.remove('hidden');
}

function renderHowToList(container) {
  const videos = getHowToVideos();
  container.replaceChildren();

  if (videos.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'howto-empty';
    empty.textContent = 'No how-to videos are available yet.';
    container.append(empty);
    return;
  }

  const note = document.createElement('p');
  note.className = 'howto-note';
  note.textContent = videos.some(video => isExternalHttpUrl(video.youtubeUrl))
    ? 'Each video plays on MarineNet (CAC sign-in on a .mil network) or on YouTube. Links open in a new tab.'
    : 'Videos play on MarineNet. CAC sign-in on a .mil network is required. Links open in a new tab.';
  container.append(note);

  const groups = [
    { key: 'start', title: 'Getting started' },
    { key: 'tab', title: 'Tab by tab' }
  ];

  groups.forEach(group => {
    const items = videos.filter(video => (video.group || 'start') === group.key);
    if (items.length === 0) { return; }

    const section = document.createElement('section');
    section.className = 'howto-group';
    section.setAttribute('aria-labelledby', `howToGroup-${group.key}`);

    const heading = document.createElement('h3');
    heading.className = 'howto-group-title';
    heading.id = `howToGroup-${group.key}`;
    heading.textContent = group.title;

    const list = document.createElement('ul');
    list.className = 'howto-list';

    items.forEach(video => {
      const item = document.createElement('li');
      item.className = 'howto-item';

      const main = document.createElement('div');
      main.className = 'howto-item-main';

      const title = document.createElement('span');
      title.className = 'howto-item-title';
      title.textContent = video.title;
      main.append(title);

      const length = formatHowToLength(video);
      if (length) {
        const meta = document.createElement('span');
        meta.className = 'howto-item-meta';
        meta.textContent = ` · ${length}`;
        main.append(meta);
      }

      if (video.summary) {
        const summary = document.createElement('p');
        summary.className = 'howto-item-summary';
        summary.textContent = video.summary;
        main.append(summary);
      }

      item.append(main, renderHowToLinks(video));
      list.append(item);
    });

    section.append(heading, list);
    container.append(section);
  });
}

function initHowToVideos() {
  const modal = document.getElementById('howToModal');
  const body = document.getElementById('howToModalBody');
  const closeBtn = document.getElementById('closeHowToModal');
  const openers = [document.getElementById('howToBtn'), document.getElementById('howToFooterBtn')].filter(Boolean);

  if (!modal || !body || !closeBtn || openers.length === 0) {
    console.warn('[How-To] Required elements not found');
    return;
  }

  renderHowToList(body);
  updateTabHowTo();

  // lib/a11y.js supplies the focus trap, Escape handling, and focus restore.
  // Without it the modal still opens and closes; only focus management is
  // reduced.
  let trap = null;

  function openModal(opener) {
    modal.classList.remove('hidden');
    if (window.NexusA11y && typeof window.NexusA11y.trapModal === 'function') {
      trap = window.NexusA11y.trapModal(modal, opener);
    } else {
      closeBtn.focus();
    }
  }

  function closeModal() {
    if (trap) {
      trap.close();
      trap = null;
      return;
    }
    modal.classList.add('hidden');
  }

  openers.forEach(btn => btn.addEventListener('click', () => openModal(btn)));
  closeBtn.addEventListener('click', closeModal);

  // Close on background click (click outside modal content)
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  // Escape when the focus trap is unavailable (the trap handles it itself)
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !trap) {
      closeModal();
    }
  });

  console.log(`[How-To] ${getHowToVideos().length} videos listed`);
}
