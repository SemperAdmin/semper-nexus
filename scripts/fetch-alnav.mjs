#!/usr/bin/env node

/**
 * Fetch ALNAV Messages from Navy Website
 *
 * This script reads the yearly ALNAV list pages on the MyNavyHR website
 * and generates a static JavaScript data file for use in the application.
 * Every record comes from a row on those pages. Nothing is estimated.
 *
 * Source: https://www.mynavyhr.navy.mil/References/Messages/ALNAV-{YEAR}/
 * Target: lib/alnav-data.js
 */

import { readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { load } from './html-query.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const OUTPUT_FILE = join(__dirname, '../lib/alnav-data.js');

// A scrape returning fewer than this share of the committed record count is
// treated as partial rather than as real deletions upstream.
const SHRINK_TOLERANCE = 0.5;

async function existingRecordCount() {
  try {
    const current = await readFile(OUTPUT_FILE, 'utf-8');
    const match = current.match(/totalRecords:\s*(\d+)/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

// Number of years to fetch (current + previous years)
const YEARS_TO_FETCH = 3;

/**
 * Get years to fetch (current year and previous N years)
 * Centralized calculation to follow DRY principle
 */
function getYearsToFetch() {
  const currentYear = new Date().getFullYear();
  const years = [];

  for (let i = 0; i < YEARS_TO_FETCH; i++) {
    years.push(currentYear - i);
  }

  return years;
}

const alnavUrl = year => `https://www.mynavyhr.navy.mil/References/Messages/ALNAV-${year}/`;

/**
 * Fetch a page directly from the source. No third-party relays are used.
 */
async function fetchSourcePage(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return await response.text();
}

const clean = text => (text || '').replace(/\s+/g, ' ').trim();

// The list page gives a calendar day as M/D/YYYY. It is written out with no
// time zone, so the app reads it as that day wherever the reader is. With a
// trailing Z it would be read as UTC and shown as the day before across the
// Americas. A date that cannot be read becomes 1 January 1970, which the app
// lists only under the "All" range. Left for the app to guess, it would
// become today's date.
function calendarDay(text) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) {
    const [month, day, year] = match.slice(1).map(Number);
    // Build the date and read it back. A day the month does not have, such
    // as 2/30, comes back as a different day and is turned away here; a
    // browser would quietly read it as 2 March.
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day) {
      return `${probe.toISOString().slice(0, 10)}T00:00:00`;
    }
  }
  return '1970-01-01T00:00:00';
}

/**
 * Read one yearly ALNAV list page. The page is one table with three columns:
 * the message number (081/26), the subject, which is the link to the message
 * file, and the date.
 */
export function parseAlnav($, pageUrl) {
  const messages = [];

  $('tr').each((index, element) => {
    const cells = $(element).children('td');
    if (cells.length < 3) return;

    const number = /^(\d{1,3})\/(\d{2})$/.exec(clean(cells.eq(0).text()));
    if (!number) return;

    const id = `ALNAV ${number[1].padStart(3, '0')}/${number[2]}`;
    const subjectCell = cells.eq(1);
    const href = subjectCell.find('a[href]').first().attr('href');

    messages.push({
      id,
      title: id,
      subject: clean(subjectCell.text()) || id,
      // A message can be listed with no file, for example one withdrawn for
      // review. It is still a message, so it stays and points at the list.
      link: href ? new URL(href, pageUrl).href : pageUrl,
      pubDate: calendarDay(clean(cells.eq(2).text())),
      description: ''
    });
  });

  return messages;
}

/**
 * Fetch all ALNAV messages
 */
export async function fetchAlnavMessages({ years = getYearsToFetch(), fetchPage = fetchSourcePage } = {}) {
  console.log('[ALNAV] Fetching data from Navy website...');
  console.log(`[ALNAV] Fetching from ${years.length} pages`);

  const allMessages = [];

  // A page that cannot be fetched throws and stops the run. Skipping it would
  // write a data file with a whole year missing.
  for (const [position, year] of years.entries()) {
    const url = alnavUrl(year);
    console.log(`[ALNAV] Fetching: ${url}`);
    const messages = parseAlnav(load(await fetchPage(url)), url);
    console.log(`[ALNAV] Found ${messages.length} messages from ${url}`);

    // The newest year is empty at the start of January. An earlier year never
    // is, so an empty one means the page no longer reads the way this expects.
    if (messages.length === 0 && position > 0) {
      throw new Error(`No ALNAV messages found on ${url}`);
    }

    allMessages.push(...messages);
  }

  // Remove duplicates based on ID
  const uniqueMessages = [];
  const seen = new Set();

  for (const msg of allMessages) {
    if (!seen.has(msg.id)) {
      seen.add(msg.id);
      uniqueMessages.push(msg);
    }
  }

  if (uniqueMessages.length === 0) {
    throw new Error('Parsed zero ALNAV messages (every page failed or the markup changed)');
  }

  // Newest first. On the same day the higher message number comes first.
  uniqueMessages.sort((a, b) => b.pubDate.localeCompare(a.pubDate) || b.id.localeCompare(a.id));

  console.log(`[ALNAV] Successfully fetched ${uniqueMessages.length} unique messages`);

  return uniqueMessages;
}

/**
 * Generate JavaScript data file
 */
async function generateDataFile(messages) {
  const timestamp = new Date().toISOString();
  const years = getYearsToFetch(); // Use centralized year calculation
  const yearRange = `${years[years.length - 1]}-${years[0]}`; // e.g., "2023-2025"

  const fileContent = `/**
 * ALNAV Messages Data
 *
 * Auto-generated from MyNavyHR Website
 * Source: https://www.mynavyhr.navy.mil/References/Messages/ALNAV-{YEAR}/
 * Years Fetched: ${yearRange} (${years.join(', ')})
 * Generated: ${timestamp}
 * Total Records: ${messages.length}
 *
 * This file is automatically generated by scripts/fetch-alnav.mjs
 * Fetches from current year and previous ${YEARS_TO_FETCH - 1} years dynamically
 * DO NOT EDIT MANUALLY
 */

// ALNAV messages data structure
const ALNAV_MESSAGES = ${JSON.stringify(messages, null, 2)};

// Metadata
const ALNAV_META = {
  sourceUrls: [${years.map(y => `'${alnavUrl(y)}'`).join(', ')}],
  yearsFetched: [${years.join(', ')}],
  yearRange: '${yearRange}',
  generatedAt: '${timestamp}',
  totalRecords: ${messages.length}
};

// Export for use in application
if (typeof window !== 'undefined') {
  window.ALNAV_MESSAGES = ALNAV_MESSAGES;
  window.ALNAV_META = ALNAV_META;
}

// Also support module exports for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ALNAV_MESSAGES,
    ALNAV_META
  };
}
`;

  await writeFile(OUTPUT_FILE, fileContent, 'utf-8');
  console.log(`[ALNAV] Data file written to: ${OUTPUT_FILE}`);
  console.log(`[ALNAV] Total records: ${messages.length}`);
}

/**
 * Main execution
 */
async function main() {
  console.log('[ALNAV] Starting fetch process...');

  try {
    const messages = await fetchAlnavMessages();
    const previous = await existingRecordCount();
    if (previous > 0 && messages.length < previous * SHRINK_TOLERANCE) {
      throw new Error(`Parsed ${messages.length} against ${previous} committed; that drop looks like a partial scrape`);
    }
    await generateDataFile(messages);
    console.log('[ALNAV] ✓ Complete');
    process.exit(0);
  } catch (error) {
    console.error('[ALNAV] Fatal error:', error.message);
    console.error('[ALNAV] Existing data left untouched.');
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
