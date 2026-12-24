import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SOURCE_URL, readListData, parseSecnav, fetchSecnavDirectives } from '../scripts/fetch-secnav.mjs';

// The SECNAV tab is built from the Navy's own list of instructions on the
// DONI site, filtered there to the SECNAV echelon. The page does not carry
// the list as a table. It carries it as data in a script block, 300 rows to a
// page, with a link to the next page. The pages below are cut down from the
// real one.

const FOLDER = '/doni/Directives/05000 General Management Security and Safety Services/05-700 General External and Internal Relations Services';

const listRow = ({ file, subject = 'SUBJECT', date = '8/28/2018', status = 'Active', echelon = 'SECNAV', sponsor = 'ASN (RD&amp;A) ', folder = FOLDER }) => ({
  ID: '5857',
  FSObjType: '0',
  ContentType: 'Document',
  Echelon: echelon,
  FileLeafRef: file,
  FileRef: `${folder}/${file}`,
  File_x0020_Type: 'pdf',
  Subject: subject,
  Effective_x0020_Date: date,
  'Effective_x0020_Date.': '2018-08-28T04:00:00Z',
  Status: status,
  Sponsor: sponsor,
  Notice: 'No'
});

const listPage = (rows, nextHref) => `<!doctype html><html><head><title>Directives - doniAllInstructions</title></head><body>
<script type="text/javascript">
function init_menu() { if (g_menu == null) g_menu = $create(SP.UI.AspMenu, null, null, null, $get('menu')); }
var WPQ1ListData = { "Row" :
${JSON.stringify(rows)},"FirstRow" : 1,
"FolderPermissions" : "0x1000031061"
,"LastRow" : ${rows.length},
"RowLimit" : 300
${nextHref ? `,"NextHref" : ${JSON.stringify(nextHref)}\n` : ''},"FilterLink" : "?FilterField1=Echelon&FilterValue1=SECNAV&"
,"FilterFields" : ";Echelon;"

};var WPQ1SchemaData = { "Field": [
{"Name": "Echelon",
"Choices" : ["OPNAV", "SECNAV"]}
]};
</script>
<table><tr><td>No list rows are written as table rows.</td></tr></table>
</body></html>`;

const parse = (...rows) => parseSecnav(readListData(listPage(rows)));

test('a list row gives the number, subject, file link, date and sponsor', () => {
  const directives = parse(listRow({
    file: '5710.23D.pdf',
    subject: 'IMPLEMENTATION OF, AND COMPLIANCE WITH, ARMS CONTROL AGREEMENTS',
    date: '8/28/2018'
  }));

  assert.deepEqual(directives, [{
    id: 'SECNAVINST 5710.23D',
    title: 'SECNAVINST 5710.23D - IMPLEMENTATION OF, AND COMPLIANCE WITH, ARMS CONTROL AGREEMENTS',
    subject: 'IMPLEMENTATION OF, AND COMPLIANCE WITH, ARMS CONTROL AGREEMENTS',
    link: 'https://www.secnav.navy.mil/doni/Directives/05000%20General%20Management%20Security%20and%20Safety%20Services/05-700%20General%20External%20and%20Internal%20Relations%20Services/5710.23D.pdf',
    pubDate: '2018-08-28T00:00:00',
    description: 'Sponsor: ASN (RD&A)',
    category: 'General Management Security and Safety Services',
    effectiveDate: '2018-08-28'
  }]);
});

test('entities and stray spaces in the subject are tidied', () => {
  const [directive] = parse(listRow({
    file: '4380.9B.pdf',
    subject: 'GOVERNANCE OF THE DEPARTMENT OF THE NAVY&#39;S OFFICE OF&nbsp;&nbsp; SMALL BUSINESS PROGRAMS &amp; POLICY '
  }));

  assert.equal(directive.subject, "GOVERNANCE OF THE DEPARTMENT OF THE NAVY'S OFFICE OF SMALL BUSINESS PROGRAMS & POLICY");
});

test('marks in the file name that are not part of the number are dropped from the number, not from the link', () => {
  const directives = parse(
    listRow({ file: '4380.9B .pdf' }),
    listRow({ file: '1420.3 (SECNAV).pdf' }),
    listRow({ file: '1300.15A_.pdf' }),
    listRow({ file: 'SECNAVINST 1754.5C.pdf' }),
    listRow({ file: '5720.44C CH 2.pdf' })
  );

  assert.deepEqual(directives.map(d => d.id).sort(), [
    'SECNAVINST 1300.15A',
    'SECNAVINST 1420.3',
    'SECNAVINST 1754.5C',
    'SECNAVINST 4380.9B',
    'SECNAVINST 5720.44C CH 2'
  ]);
  const link = id => directives.find(d => d.id === id).link.split('/').pop();
  assert.equal(link('SECNAVINST 4380.9B'), '4380.9B%20.pdf');
  assert.equal(link('SECNAVINST 1420.3'), '1420.3%20(SECNAV).pdf');
  assert.equal(link('SECNAVINST 1754.5C'), 'SECNAVINST%201754.5C.pdf');
});

test('a cancelled instruction is left out', () => {
  const directives = parse(
    listRow({ file: '1000.7G.pdf', status: 'Cancelled' }),
    listRow({ file: '1000.7H.pdf' })
  );

  assert.deepEqual(directives.map(d => d.id), ['SECNAVINST 1000.7H']);
});

test('a row from another echelon is left out, so the result is right even if the site ignores the filter', () => {
  const directives = parse(
    listRow({ file: '1000.16L.pdf', echelon: 'OPNAV' }),
    listRow({ file: '1000.10B.pdf' })
  );

  assert.deepEqual(directives.map(d => d.id), ['SECNAVINST 1000.10B']);
});

test('the date is a calendar day with no time zone, and an unreadable one becomes 1 January 1970', () => {
  const directives = parse(
    listRow({ file: '1000.1.pdf', date: '1/5/2026' }),
    listRow({ file: '1000.2.pdf', date: '' }),
    listRow({ file: '1000.3.pdf', date: '2/30/2026' })
  );

  assert.deepEqual(
    directives.map(d => [d.id, d.pubDate, d.effectiveDate]),
    [
      ['SECNAVINST 1000.1', '2026-01-05T00:00:00', '2026-01-05'],
      ['SECNAVINST 1000.2', '1970-01-01T00:00:00', ''],
      ['SECNAVINST 1000.3', '1970-01-01T00:00:00', '']
    ]
  );
});

test('a row with no file path is kept and points at the list page', () => {
  const row = listRow({ file: '5000.1.pdf', subject: 'AN INSTRUCTION WITH NO FILE PATH' });
  delete row.FileRef;

  const directives = parse(row, listRow({ file: '1000.10B.pdf' }));

  assert.deepEqual(
    directives.map(d => [d.id, d.link === SOURCE_URL, d.category]),
    [
      ['SECNAVINST 5000.1', true, ''],
      ['SECNAVINST 1000.10B', false, 'General Management Security and Safety Services']
    ]
  );
});

test('a row with no sponsor has an empty description', () => {
  const [directive] = parse(listRow({ file: '1000.1.pdf', sponsor: ' ' }));

  assert.equal(directive.description, '');
});

test('the list data is read with its link to the next page', () => {
  const data = readListData(listPage([listRow({ file: '1000.1.pdf' })], '?Paged=TRUE&p_ID=4089&PageFirstRow=301'));

  assert.equal(data.Row.length, 1);
  assert.equal(data.NextHref, '?Paged=TRUE&p_ID=4089&PageFirstRow=301');
});

test('a brace or a quote inside a subject does not cut the list data short', () => {
  const data = readListData(listPage([
    listRow({ file: '1000.1.pdf', subject: 'USE OF "QUOTED} TERMS' }),
    listRow({ file: '1000.2.pdf' })
  ]));

  assert.equal(data.Row.length, 2);
});

test('a page with no list data is an error, not an empty list', () => {
  assert.throws(
    () => readListData('<html><body><h1>Request Rejected</h1></body></html>'),
    /no list data/
  );
});

// --- Reading every page ---

const SECOND = '?Paged=TRUE&p_FileLeafRef=7042%2e12F%2epdf&p_ID=4089&PageFirstRow=301&FilterField1=Echelon&FilterValue1=SECNAV&&View=dc4df1d6';

test('every page is followed until there is no next link, and the result is newest first', async () => {
  const asked = [];
  const directives = await fetchSecnavDirectives({
    fetchPage: async url => {
      asked.push(url);
      return url === SOURCE_URL
        ? listPage([
          listRow({ file: '1000.10B.pdf', date: '1/16/2019' }),
          listRow({ file: '5430.7W.pdf', date: '6/16/2026' })
        ], SECOND)
        : listPage([
          listRow({ file: '7042.7L.pdf', date: '6/30/2020' }),
          listRow({ file: '5430.8.pdf', date: '6/16/2026' })
        ]);
    }
  });

  assert.deepEqual(asked, [
    SOURCE_URL,
    `https://www.secnav.navy.mil/doni/Directives/Forms/doniAllInstructions.aspx${SECOND}`
  ]);
  // Same day: in number order, so the order never depends on the page.
  assert.deepEqual(directives.map(d => d.id), [
    'SECNAVINST 5430.7W',
    'SECNAVINST 5430.8',
    'SECNAVINST 7042.7L',
    'SECNAVINST 1000.10B'
  ]);
});

test('an instruction listed on two pages is kept once', async () => {
  const directives = await fetchSecnavDirectives({
    fetchPage: async url => (url === SOURCE_URL
      ? listPage([listRow({ file: '1000.10B.pdf' })], SECOND)
      : listPage([listRow({ file: '1000.10B.pdf' })]))
  });

  assert.equal(directives.length, 1);
});

test('a page that cannot be fetched stops the run, so part of the list is never written as the whole', async () => {
  await assert.rejects(
    fetchSecnavDirectives({
      fetchPage: async url => {
        if (url !== SOURCE_URL) { throw new Error(`HTTP 403 for ${url}`); }
        return listPage([listRow({ file: '1000.10B.pdf' })], SECOND);
      }
    }),
    /HTTP 403/
  );
});

test('a next link that never ends is stopped', async () => {
  let pages = 0;
  await assert.rejects(
    fetchSecnavDirectives({
      fetchPage: async () => {
        pages += 1;
        return listPage([listRow({ file: `1000.${pages}.pdf` })], SECOND);
      }
    }),
    /more than \d+ pages/
  );
  assert.ok(pages <= 25, `stopped after ${pages} pages`);
});

test('a list with no active SECNAV instruction is an error', async () => {
  await assert.rejects(
    fetchSecnavDirectives({
      fetchPage: async () => listPage([listRow({ file: '1000.16L.pdf', echelon: 'OPNAV' })])
    }),
    /Parsed zero directives/
  );
});
