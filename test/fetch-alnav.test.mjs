import { test } from 'node:test';
import assert from 'node:assert/strict';

import { load } from '../scripts/html-query.mjs';
import { parseAlnav, fetchAlnavMessages } from '../scripts/fetch-alnav.mjs';

// The ALNAV tab is built from the yearly list pages on MyNavyHR. These tests
// pin how one of those pages is read. The markup below is cut down from the
// real page: a three-column table of message number, subject and date, where
// the subject is the link to the message file.

const YEAR_PAGE = 'https://www.mynavyhr.navy.mil/References/Messages/ALNAV-2026/';

const fileLink = (file, subject) =>
  `<a href="/Portals/55/Messages/ALNAV/ALN2026/${file}" target="_blank"><span style="font-size:12px;"><strong>${subject}</strong></span></a>`;

const row = (number, subjectCell, date) => `<tr>
  <td style="width:15.0%;height:76px;"><span style="font-size:12px;"><strong>${number}</strong></span></td>
  <td style="width:70.0%;height:76px;">${subjectCell}</td>
  <td style="width: 15%; height: 76px; text-align: center;"><span style="font-size:12px;"><strong>${date}</strong></span></td>
</tr>`;

const page = (...rows) => `<!doctype html><html><head><title>ALNAV 2026</title></head><body>
<ul class="nav">
  <li><a href="/References/Messages/ALNAV-2026/">ALNAV 2026</a></li>
  <li><a href="/References/Messages/ALNAV-2025/">ALNAV 2025</a></li>
</ul>
<table border="0" style="width:100.0%;">
  <thead><tr><th scope="col"><h5>Message</h5></th><th scope="col"><h5>Subject</h5></th><th scope="col"><h5>Date</h5></th></tr></thead>
  <tbody>${rows.join('\n')}</tbody>
</table>
</body></html>`;

const parse = (...rows) => parseAlnav(load(page(...rows)), YEAR_PAGE);

test('a message row gives the number, the real subject, the file link and the date', () => {
  const messages = parse(
    row('081/26', fileLink('ALN26081.pdf?ver=fl3BTe0RX-kDs30o-ytOig%3d%3d', '2027 DEPARTMENT OF WAR SPIRIT OF HOPE AWARD'), '12/21/2026')
  );

  assert.deepEqual(messages, [{
    id: 'ALNAV 081/26',
    title: 'ALNAV 081/26',
    subject: '2027 DEPARTMENT OF WAR SPIRIT OF HOPE AWARD',
    link: 'https://www.mynavyhr.navy.mil/Portals/55/Messages/ALNAV/ALN2026/ALN26081.pdf?ver=fl3BTe0RX-kDs30o-ytOig%3d%3d',
    pubDate: '2026-12-21T00:00:00',
    description: ''
  }]);
});

test('the date is a calendar day with no time zone, so it shows as the same day everywhere', () => {
  const [message] = parse(row('003/26', fileLink('ALN26003.txt', 'SUBJECT'), '1/5/2026'));

  // No trailing Z: a browser reads this as local midnight on 5 January. With
  // a Z it would be read as UTC and shown as 4 January across the Americas.
  assert.equal(message.pubDate, '2026-01-05T00:00:00');
});

test('the subject is tidied: entities decoded, line breaks and runs of spaces collapsed', () => {
  const [message] = parse(
    row('012/26', fileLink('ALN26012.txt', 'PAY &amp; ALLOWANCES\n      UPDATE&nbsp;FOR   2026'), '2/10/2026')
  );

  assert.equal(message.subject, 'PAY & ALLOWANCES UPDATE FOR 2026');
});

test('a message listed without a file is kept and points at the list page', () => {
  const messages = parse(
    row('050/26', '<span style="font-size:12px;"><strong>REMOVED FOR FURTHER REVIEW</strong></span>', '05/31/2026')
  );

  assert.deepEqual(messages, [{
    id: 'ALNAV 050/26',
    title: 'ALNAV 050/26',
    subject: 'REMOVED FOR FURTHER REVIEW',
    link: YEAR_PAGE,
    pubDate: '2026-05-31T00:00:00',
    description: ''
  }]);
});

test('a short message number is padded to three digits', () => {
  const [message] = parse(row('7/26', fileLink('ALN26007.txt', 'SUBJECT'), '1/20/2026'));

  assert.equal(message.id, 'ALNAV 007/26');
});

test('a date that cannot be read becomes 1 January 1970, never today', () => {
  const messages = parse(
    row('004/26', fileLink('ALN26004.txt', 'SUBJECT'), 'TBD'),
    row('005/26', fileLink('ALN26005.txt', 'SUBJECT'), '13/45/2026'),
    // A day the month does not have. A browser would read it as 2 March.
    row('006/26', fileLink('ALN26006.txt', 'SUBJECT'), '2/30/2026')
  );

  // The app turns a date it cannot read into today's date, which would pin
  // the message to the top of the list.
  assert.deepEqual(messages.map(m => m.pubDate), ['1970-01-01T00:00:00', '1970-01-01T00:00:00', '1970-01-01T00:00:00']);
});

test('the header row, the year menu and rows that are not messages are left out', () => {
  const messages = parse(
    row('Note', fileLink('notice.pdf', 'READ ME FIRST'), '1/1/2026'),
    '<tr><td>002/26</td><td>Only two cells</td></tr>',
    row('001/26', fileLink('ALN26001.txt', 'FIRST MESSAGE OF THE YEAR'), '1/2/2026')
  );

  assert.deepEqual(messages.map(m => m.id), ['ALNAV 001/26']);
});

// --- Reading every year ---

const yearPage = (year, ...rows) => page(...rows).replaceAll('ALN2026', `ALN${year}`);
const pagesFor = pages => async url => {
  const year = /ALNAV-(\d{4})/.exec(url)[1];
  if (!(year in pages)) { throw new Error(`HTTP 403 for ${url}`); }
  return pages[year];
};

test('every year is read and the messages come back newest first', async () => {
  const messages = await fetchAlnavMessages({
    years: [2026, 2025],
    fetchPage: pagesFor({
      2026: yearPage(2026,
        row('002/26', fileLink('ALN26002.txt', 'SECOND'), '1/9/2026'),
        row('001/26', fileLink('ALN26001.txt', 'FIRST'), '1/9/2026'),
        row('003/26', fileLink('ALN26003.txt', 'THIRD'), '2/1/2026')),
      2025: yearPage(2025,
        row('095/25', fileLink('ALN25095.pdf', 'LAST OF 2025'), '12/30/2025'))
    })
  });

  // Same day: the higher number first, so the order never depends on the page.
  assert.deepEqual(messages.map(m => m.id), ['ALNAV 003/26', 'ALNAV 002/26', 'ALNAV 001/26', 'ALNAV 095/25']);
  assert.equal(messages[3].link, 'https://www.mynavyhr.navy.mil/Portals/55/Messages/ALNAV/ALN2025/ALN25095.pdf');
});

test('a message listed twice is kept once', async () => {
  const messages = await fetchAlnavMessages({
    years: [2026],
    fetchPage: pagesFor({
      2026: yearPage(2026,
        row('001/26', fileLink('ALN26001.txt', 'FIRST'), '1/9/2026'),
        row('001/26', fileLink('ALN26001.txt', 'FIRST'), '1/9/2026'))
    })
  });

  assert.equal(messages.length, 1);
});

test('a year page that cannot be fetched stops the run, so a year is never dropped quietly', async () => {
  await assert.rejects(
    fetchAlnavMessages({
      years: [2026, 2025],
      fetchPage: pagesFor({ 2026: yearPage(2026, row('001/26', fileLink('ALN26001.txt', 'FIRST'), '1/9/2026')) })
    }),
    /HTTP 403 .*ALNAV-2025/
  );
});

test('an earlier year with no messages stops the run: the page has changed', async () => {
  await assert.rejects(
    fetchAlnavMessages({
      years: [2026, 2025],
      fetchPage: pagesFor({
        2026: yearPage(2026, row('001/26', fileLink('ALN26001.txt', 'FIRST'), '1/9/2026')),
        2025: yearPage(2025)
      })
    }),
    /No ALNAV messages found on .*ALNAV-2025/
  );
});

test('the newest year may be empty, as it is at the start of January', async () => {
  const messages = await fetchAlnavMessages({
    years: [2027, 2026],
    fetchPage: pagesFor({
      2027: yearPage(2027),
      2026: yearPage(2026, row('081/26', fileLink('ALN26081.pdf', 'LAST OF 2026'), '12/21/2026'))
    })
  });

  assert.deepEqual(messages.map(m => m.id), ['ALNAV 081/26']);
});
