import { test } from 'node:test';
import assert from 'node:assert/strict';

import { load } from '../scripts/html-query.mjs';
import { parseDodi } from '../scripts/fetch-dodi.mjs';
import { parseDdForms, dedupeAndSort } from '../scripts/fetch-dd-forms.mjs';

// The fetch scripts read government listing pages. These tests pin the
// behaviour those scripts rely on, so a parser or selector-engine upgrade that
// changes it fails here before it reaches the data files.

const LISTING = `<!doctype html><html><body>
<table class="grid" summary="SECNAV Manuals">
  <tr class="head"><th>Number</th><th>Title</th></tr>
  <tr class="item"><td><a href="/docs/A-1.pdf">A-1</a></td><td>First &amp; foremost</td></tr>
  <tr class="alt"><td><a href="https://example.mil/ALNAV/002.txt">ALNAV 002/26</a></td><td>Second&nbsp;row</td></tr>
  <tr class="item"><td>No link</td><td><table><tr><td>inner</td></tr></table>Third</td></tr>
</table>
<div role="row"><a>bare anchor</a></div>
</body></html>`;

test('a selector returns matches in document order', () => {
  const $ = load(LISTING);
  assert.equal($('tr').length, 5);
  assert.equal($('tr.item, tr.alt').length, 3);
  assert.deepEqual($('tr.alt, tr.item').map((_, tr) => tr.attribs.class).get(), ['item', 'alt', 'item']);
});

test('rows written without tbody are still found under tbody', () => {
  // Browsers insert the implied tbody, and so must the parser: the DD forms
  // and FA checklist scripts select "tbody tr" on pages that omit the tag.
  const $ = load('<table><tr><td>1</td></tr><tr><td>2</td></tr></table>');
  assert.equal($('table tbody tr').length, 2);
  assert.equal($('table > tr').length, 0);
});

test('attribute selectors match the way the scripts use them', () => {
  const $ = load(LISTING);
  assert.equal($('a[href]').length, 2);
  assert.equal($('a[href*=".pdf"]').attr('href'), '/docs/A-1.pdf');
  assert.equal($('a[href*="ALNAV"]').text(), 'ALNAV 002/26');
  assert.equal($('table[summary*="SECNAV"] tr').length, 5);
  assert.equal($('[role="row"]').length, 1);
  assert.equal($('table.missing tr').length, 0);
});

test('find searches inside the element only', () => {
  const $ = load(LISTING);
  const rows = $('table.grid > tbody > tr');
  assert.equal(rows.length, 4);
  assert.equal($(rows[1]).find('td').length, 2);
  assert.equal($(rows[1]).find('a[href]').first().text(), 'A-1');
  assert.equal($(rows[0]).find('th').length, 2);
  // Cells of a nested table are descendants, so find returns them too.
  assert.equal($(rows[3]).find('td').length, 3);
  // A compound selector must match wholly inside the element.
  assert.equal($(rows[3]).find('tbody tr').length, 1);
  assert.equal($('table.grid').find('tbody tr').length, 5);
});

test('children returns direct children only', () => {
  const $ = load(LISTING);
  const rows = $('table.grid > tbody > tr');
  assert.equal($(rows[3]).children('td').length, 2);
  assert.equal($(rows[0]).children('td').length, 0);
  assert.equal($(rows[0]).children().length, 2);
});

test('text joins descendant text and decodes entities', () => {
  const $ = load(LISTING);
  const rows = $('table.grid > tbody > tr');
  assert.equal($(rows[1]).children('td').eq(1).text(), 'First & foremost');
  assert.equal($(rows[2]).children('td').eq(1).text(), 'Second\u00a0row');
  assert.equal($(rows[3]).children('td').eq(1).text(), 'innerThird');
  assert.equal($(rows[0]).find('th').text(), 'NumberTitle');
  assert.equal($('p.missing').text(), '');
});

test('attr reads the first element and is undefined when absent', () => {
  const $ = load(LISTING);
  assert.equal($('a').attr('href'), '/docs/A-1.pdf');
  assert.equal($('div[role="row"] a').attr('href'), undefined);
  assert.equal($('a.missing').attr('href'), undefined);
});

test('first, eq and index access pick single elements', () => {
  const $ = load(LISTING);
  const cells = $('tr.alt').find('td');
  assert.equal(cells.first().text(), 'ALNAV 002/26');
  assert.equal(cells.eq(1).text(), 'Second\u00a0row');
  assert.equal(cells.eq(5).length, 0);
  assert.equal(cells.eq(5).text(), '');
  assert.equal($(cells[1]).text(), 'Second\u00a0row');
  assert.equal($('a.missing').first().length, 0);
});

test('each passes index then element and stops on false', () => {
  const $ = load(LISTING);
  const seen = [];
  $('tr').each((index, tr) => {
    seen.push(`${index}:${tr.name}`);
    return index < 1;
  });
  assert.deepEqual(seen, ['0:tr', '1:tr']);
});

test('map passes index then element and get returns a plain array', () => {
  const $ = load(LISTING);
  const texts = $('tr.alt').find('td').map((_, td) => $(td).text().trim()).get();
  assert.ok(Array.isArray(texts));
  assert.deepEqual(texts, ['ALNAV 002/26', 'Second\u00a0row']);
  // null and undefined are dropped, as jQuery does.
  assert.deepEqual($('tr').map((index) => (index % 2 ? null : index)).get(), [0, 2, 4]);
});

test('slice and filter keep the wrapped-collection contract', () => {
  const $ = load(LISTING);
  const cells = $('tr.alt').find('td');
  assert.equal(cells.slice(1).length, 1);
  assert.equal(cells.slice(1).text(), 'Second\u00a0row');
  assert.equal(cells.filter((index) => index === 0).text(), 'ALNAV 002/26');
});

test('wrapping accepts elements, lists and nothing, and rejects other types', () => {
  const $ = load(LISTING);
  const anchor = $('a')[0];
  assert.equal($(anchor).length, 1);
  assert.equal($([anchor, anchor]).length, 2);
  assert.equal($(undefined).length, 0);
  assert.equal($(0).length, 0);
  assert.throws(() => $(1), /Unexpected type of selector/);
});

test('parseDodi reads the issuance grid', () => {
  const html = `<table class="dnnGrid">
<tr class="dnnGridHeader"><th>Issuance #</th><th>Date</th><th>Subject</th><th>CH #</th><th>CH Date</th><th>Memo</th><th>OPR</th></tr>
<tr class="dnnGridItem"><td><a href="/Portals/54/Documents/DD/issuances/dodi/100001p.pdf?ver=1">DoDI&nbsp;1000.01</a></td><td>4/16/2012</td><td>ID Cards &amp; the
 Geneva   Conventions</td><td>CH 2</td><td>6/4/2018</td><td></td><td>USW(P&amp;R)</td></tr>
<tr class="dnnGridAltItem"><td>DoWI 1000.04</td><td>11/12/2019</td><td>Voting Assistance</td><td>&nbsp;</td><td></td><td><a href="memo.pdf">Memo</a></td><td>USW(P&R)</td></tr>
<tr class="dnnGridItem"><td>too short</td><td>x</td></tr>
</table>`;
  assert.deepEqual(parseDodi(load(html)), [
    {
      id: 'DoDI 1000.01',
      link: 'https://www.esd.whs.mil/Portals/54/Documents/DD/issuances/dodi/100001p.pdf?ver=1',
      issuanceDate: '4/16/2012',
      subject: 'ID Cards & the Geneva Conventions',
      chNumber: 'CH 2',
      chDate: '6/4/2018',
      relatedMemo: '',
      opr: 'USW(P&R)'
    },
    {
      id: 'DoWI 1000.04',
      link: '',
      issuanceDate: '11/12/2019',
      subject: 'Voting Assistance',
      chNumber: '',
      chDate: '',
      relatedMemo: 'Memo',
      opr: 'USW(P&R)'
    }
  ]);
});

test('parseDdForms reads a forms page that omits tbody', () => {
  const page = 'https://www.esd.whs.mil/Directives/forms/dd0001_0499/';
  const html = `<table><tr><th>Number</th><th>Title</th><th>Edition</th><th>Controlled</th><th>OPR</th></tr>
<tr><td>DD2</td><td>ID Card &quot;Reserve&quot;</td><td>1/1/1993</td><td>Yes</td><td>USW(P&amp;R)</td></tr>
<tr><td>DD1</td><td>Commission <a href="DD1/">open</a></td><td>1/1/2000</td><td>Yes</td><td>ARMY</td></tr>
<tr><td>DD1</td><td>duplicate</td><td>1/1/2001</td><td>No</td><td>ARMY</td></tr>
<tr><td></td><td>blank number</td><td></td><td></td><td></td></tr></table>`;
  const forms = parseDdForms(load(html), page);
  assert.equal(forms.length, 3);
  assert.deepEqual(forms[0], {
    id: 'DD2',
    title: 'ID Card "Reserve"',
    edition: '1/1/1993',
    controlled: 'Yes',
    opr: 'USW(P&R)',
    link: page,
    sourcePage: page
  });
  assert.equal(forms[1].link, `${page}DD1/`);
  assert.deepEqual(dedupeAndSort(forms).map((form) => `${form.id}:${form.title}`), [
    'DD1:Commission open',
    'DD2:ID Card "Reserve"'
  ]);
});
