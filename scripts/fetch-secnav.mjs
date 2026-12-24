#!/usr/bin/env node

/**
 * Fetch SECNAV instructions from the Navy's DONI site
 *
 * Reads the Navy's own list of instructions, filtered there to the SECNAV
 * echelon, and writes the active ones to a static JavaScript data file for
 * the application.
 *
 * The page does not carry the list as an HTML table. It carries it as data
 * in a script block (var WPQ1ListData = { "Row": [...], "NextHref": ... }),
 * 300 rows to a page, with a link to the next page.
 *
 * Source: https://www.secnav.navy.mil/doni/Directives/Forms/doniAllInstructions.aspx
 * Target: lib/secnav-data.js
 */

import { readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { load } from './html-query.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const SOURCE_URL = 'https://www.secnav.navy.mil/doni/Directives/Forms/doniAllInstructions.aspx?FilterField1=Echelon&FilterValue1=SECNAV';
const OUTPUT_FILE = join(__dirname, '../lib/secnav-data.js');

// The list is about 320 rows, two pages. A next link that never ends must not
// keep the job asking forever.
const MAX_PAGES = 20;

// A scrape returning fewer than this share of the committed record count is
// treated as partial rather than as real deletions upstream.
const SHRINK_TOLERANCE = 0.8;

async function existingRecordCount() {
  try {
    const current = await readFile(OUTPUT_FILE, 'utf-8');
    const match = current.match(/totalRecords:\s*(\d+)/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

// Browser headers for fetch requests (mimics real browser)
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Connection': 'keep-alive',
  'Upgrade-Insecure-Requests': '1'
};

// Direct fetch only. No third-party relays are used.
async function fetchSourcePage(url) {
  const response = await fetch(url, { headers: BROWSER_HEADERS });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return await response.text();
}

// Position just past the brace that closes the object opening at `start`.
// Braces and quotes inside strings do not count.
function endOfObject(text, start) {
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === '\\') {
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

/**
 * Read the list data the page carries in its script block.
 * Returns the object as the site wrote it: Row (the rows) and, when there is
 * a further page, NextHref.
 */
export function readListData(html) {
  const opening = /var\s+WPQ\d+ListData\s*=\s*\{/.exec(html);
  const start = opening ? opening.index + opening[0].length - 1 : -1;
  const end = opening ? endOfObject(html, start) : -1;
  if (end === -1) {
    throw new Error('The page has no list data');
  }
  const data = JSON.parse(html.slice(start, end));
  if (!Array.isArray(data.Row)) {
    throw new Error('The page has no list data rows');
  }
  return data;
}

// The list writes its text as HTML (&amp;, &#39;, &nbsp;).
const plainText = value => load(`<p>${value || ''}</p>`)('p').text().replace(/\s+/g, ' ').trim();

// The file is named for the instruction number, sometimes with marks around
// it: "4380.9B .pdf", "1420.3 (SECNAV).pdf", "SECNAVINST 1754.5C.pdf".
const instructionNumber = fileName => fileName
  .replace(/\.pdf$/i, '')
  .replace(/^SECNAVINST\s+/i, '')
  .replace(/\([^)]*\)/g, '')
  .replace(/[\s_]+$/, '')
  .trim();

// "8/28/2018" as "2018-08-28", or '' when it is not a real calendar day.
function calendarDay(text) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((text || '').trim());
  if (!match) return '';
  const [month, day, year] = match.slice(1).map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  const real = probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
  return real ? probe.toISOString().slice(0, 10) : '';
}

// "/doni/Directives/05000 General Management Security and Safety Services/..."
const categoryOf = fileRef => (fileRef.split('/')[3] || '').replace(/^\d+\s+/, '').trim();

/**
 * Turn the list data into the application's records: active SECNAV
 * instructions only.
 */
export function parseSecnav(listData) {
  const directives = [];
  for (const row of listData.Row) {
    if (row.Echelon !== 'SECNAV' || row.Status !== 'Active') continue;
    const number = instructionNumber(row.FileLeafRef || '');
    if (!number) continue;
    const id = `SECNAVINST ${number}`;
    const subject = plainText(row.Subject) || id;
    const day = calendarDay(row.Effective_x0020_Date);
    const sponsor = plainText(row.Sponsor);
    // The file's path on the site. A row without one still names an instruction,
    // so it is kept and points at the list.
    const fileRef = row.FileRef || '';
    directives.push({
      id,
      title: `${id} - ${subject}`,
      subject,
      link: fileRef ? new URL(fileRef, SOURCE_URL).href : SOURCE_URL,
      // A calendar day with no time zone, so every browser shows the same day.
      pubDate: `${day || '1970-01-01'}T00:00:00`,
      description: sponsor ? `Sponsor: ${sponsor}` : '',
      category: categoryOf(fileRef),
      effectiveDate: day
    });
  }
  return directives;
}

/**
 * Read every page of the list.
 * A page that cannot be fetched or read throws, so part of the list is never
 * taken for the whole.
 */
export async function fetchSecnavDirectives({ fetchPage = fetchSourcePage } = {}) {
  const byId = new Map();
  let url = SOURCE_URL;
  let pages = 0;

  while (url) {
    if (pages === MAX_PAGES) {
      throw new Error(`The list has more than ${MAX_PAGES} pages; stopping`);
    }
    pages += 1;
    console.log(`[SECNAV] Fetching page ${pages}: ${url}`);
    const data = readListData(await fetchPage(url));
    const directives = parseSecnav(data);
    console.log(`[SECNAV] Page ${pages}: ${data.Row.length} rows, ${directives.length} active SECNAV instructions`);
    for (const directive of directives) {
      if (!byId.has(directive.id)) byId.set(directive.id, directive);
    }
    url = data.NextHref ? new URL(data.NextHref, SOURCE_URL).href : null;
  }

  if (byId.size === 0) {
    throw new Error('Parsed zero directives');
  }

  // Newest first; same day in number order, so the order never depends on the page.
  return [...byId.values()].sort((a, b) =>
    b.pubDate.localeCompare(a.pubDate) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Generate JavaScript data file
 */
async function generateDataFile(directives) {
  const timestamp = new Date().toISOString();
  const categories = [...new Set(directives.map(directive => directive.category))];

  const fileContent = `/**
 * SECNAV Directives Data
 *
 * Active SECNAV instructions from DONI (Department of the Navy Issuances)
 * Source: ${SOURCE_URL}
 * Generated: ${timestamp}
 * Total Records: ${directives.length}
 *
 * This file is automatically generated by scripts/fetch-secnav.mjs
 * DO NOT EDIT MANUALLY
 */

// SECNAV directives data structure
const SECNAV_DIRECTIVES = ${JSON.stringify(directives, null, 2)};

// Metadata
const SECNAV_META = {
  sourceUrl: '${SOURCE_URL}',
  generatedAt: '${timestamp}',
  totalRecords: ${directives.length},
  categories: ${JSON.stringify(categories)},
  lastUpdate: '${timestamp}'
};

// Export for use in application
if (typeof window !== 'undefined') {
  window.SECNAV_DIRECTIVES = SECNAV_DIRECTIVES;
  window.SECNAV_META = SECNAV_META;
}

// Also support module exports for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SECNAV_DIRECTIVES,
    SECNAV_META
  };
}
`;

  await writeFile(OUTPUT_FILE, fileContent, 'utf-8');
  console.log(`[SECNAV] Data file written to: ${OUTPUT_FILE}`);
  console.log(`[SECNAV] Total records: ${directives.length}`);
}

/**
 * Main execution
 */
async function main() {
  console.log('[SECNAV] Starting fetch process...');

  try {
    const directives = await fetchSecnavDirectives();
    const previous = await existingRecordCount();
    if (previous > 0 && directives.length < previous * SHRINK_TOLERANCE) {
      throw new Error(`Parsed ${directives.length} against ${previous} committed; that drop looks like a partial scrape`);
    }
    await generateDataFile(directives);
    console.log('[SECNAV] ✓ Complete');
    process.exit(0);
  } catch (error) {
    console.error('[SECNAV] Fatal error:', error.message);
    console.error('[SECNAV] Existing data left untouched.');
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
